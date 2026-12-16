/* 주례중 스마트 학사·부장회의 대시보드 v4 — 실시간 교무 공지판 (notices.js)
 * · 일반 교직원 URL: 읽기 · 검색 · 쿨메신저 복사 · A4 1장 포스터 인쇄만
 * · ?dept=부서명 : 그 부서 공지만 작성 · 수정 · 삭제 (부서 자동 고정)
 * · ?mode=leader : 전체 부서 작성 · 수정 · 삭제
 * · 구글 Apps Script 웹앱(JSON GET/POST)이 연결되면 전 직원 실시간 공유,
 *   연결 전·오프라인에서는 localStorage 캐시로 동작합니다.
 *   v4부터 설문·취합·명단·대결라인은 시트의 kv 탭으로 함께 동기화합니다.
 */
(function () {
  "use strict";

  const BOARD_URL = "https://pjk5411.github.io/jurye-board/";
  const SCHOOL_FB = "주례중학교";
  const WD = "일월화수목금토";
  const K = {
    cache: "jurye.notices.v1",
    sheet: "jurye.sheet.v1",
    pending: "jurye.noticePending.v1",
    kvPending: "jurye.kvPending.v1",
    settings: "jurye.settings.v1",
  };
  const PRESET = ["결재라인", "보결", "단축수업", "외부강사", "행사", "일반"];
  const PRESET_COLOR = {
    "결재라인": ["#EEF1FF", "#3B49C7"],
    "보결": ["#FFEEF1", "#C0243F"],
    "단축수업": ["#F3EEFF", "#6D28D9"],
    "외부강사": ["#E8F8F0", "#0B7A4B"],
    "행사": ["#FFF4E0", "#B45309"],
    "일반": ["#F2F4FB", "#4B5468"],
  };
  const POLL_MS = 60000;

  /* ── 유틸 ─────────────────────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d || 1); };
  const todayISO = () => iso(new Date());
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uniq = (a) => Array.from(new Set(a));
  const load = (k, fb) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? fb : v; } catch (e) { return fb; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const uid = () => "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const msgOf = (e) => {
    const s = String((e && e.message) || e || "알 수 없는 오류");
    if (/Failed to fetch|NetworkError|Load failed/i.test(s)) return "브라우저가 서버 응답을 받지 못했습니다(배포 액세스 '모든 사용자' 여부 확인).";
    if (/aborted|AbortError/i.test(s) || (e && e.name === "AbortError")) return "서버 응답이 없습니다(시간 초과). 네트워크·배포 URL을 확인해 주세요.";
    return s;
  };
  const hhmm = (ts) => { const d = new Date(ts); return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("is-on"), 2800);
  }

  /* ── 상태 ─────────────────────────────────────────── */
  function defaults() { return Array.isArray(window.JURYEE_NOTICES) ? window.JURYEE_NOTICES : []; }

  const state = {
    notices: [],
    open: new Set(),
    sheetUrl: "",
    sync: "local", // local | busy | ok | err
    syncErr: "",
    lastSync: 0,
    pending: [],
    kvPending: [],
    q: "",
    cat: "",
    period: "",
    from: "",
    to: "",
  };
  let editing = null;
  let pollTimer = null;

  function norm(n) {
    n = n || {};
    const created = String(n.createdAt || "") || new Date().toISOString();
    const cat = String(n.category == null ? "" : n.category).trim() || "일반";
    const author = String(n.author || "").slice(0, 40);
    let dept = String(n.dept || "").trim();
    if (!dept) {
      const hit = DEPT_NAMES.find((d) => author.indexOf(d) === 0 || author.indexOf(d) >= 0);
      dept = hit || "";
    }
    let form = n.form || null;
    if (typeof form === "string") { try { form = JSON.parse(form); } catch (e) { form = null; } }
    if (form && !form.kind) form = null;
    return {
      id: String(n.id || uid()),
      date: String(n.date || todayISO()).slice(0, 10),
      category: cat.slice(0, 20),
      title: String(n.title || "(제목 없음)").slice(0, 120),
      body: String(n.body || ""),
      urgent: n.urgent === true || n.urgent === "true" || n.urgent === 1 || n.urgent === "TRUE",
      dept: dept.slice(0, 20),
      author: author,
      form: form,
      createdAt: created,
      updatedAt: String(n.updatedAt || created),
    };
  }

  const DEPT_NAMES = (function () {
    try {
      const d = window.JURYEE_DATA;
      if (d && Array.isArray(d.depts)) return d.depts.map((x) => x.name).filter((x) => x !== "전교원");
    } catch (e) {}
    return ["교무기획부", "교육연구부", "생활지도부", "교육복지부", "학교문화부"];
  })();

  function byDateDesc(a, b) {
    const d = String(b.date).localeCompare(String(a.date));
    if (d) return d;
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    return tb - ta;
  }

  function findNotice(id) { return state.notices.find((n) => n.id === id) || null; }
  function schoolName() {
    try {
      const s = JSON.parse(localStorage.getItem(K.settings) || "{}");
      if (s && s.school) return String(s.school);
    } catch (e) {}
    return SCHOOL_FB;
  }
  function queryParam(k) {
    try { return new URLSearchParams(location.search).get(k) || ""; } catch (e) { return ""; }
  }
  function isLeader() {
    const r = window.JURYEE_ROLE;
    if (r) return r.canWrite();
    if (queryParam("mode") === "leader") return true;
    return !!queryParam("dept");
  }
  function roleKind() {
    const r = window.JURYEE_ROLE;
    return r ? r.info().kind : queryParam("mode") === "leader" ? "leader" : queryParam("dept") ? "dept" : "staff";
  }
  function myRoleDept() {
    const r = window.JURYEE_ROLE;
    return r ? r.myDept() : "";
  }
  function canManage(n) {
    const r = window.JURYEE_ROLE;
    if (r) return r.canManageNotice(n);
    return isLeader();
  }
  function myAuthor() {
    try {
      const s = JSON.parse(localStorage.getItem(K.settings) || "{}");
      const own = myRoleDept();
      if (own) return [own, s.myName].filter(Boolean).join(" ");
      return [s.myDept, s.myName].filter(Boolean).join(" ");
    } catch (e) { return myRoleDept(); }
  }

  /* ── 표시 도우미 ───────────────────────────────────── */
  function catStyle(c) {
    const p = PRESET_COLOR[c];
    if (p) return `--cs:${p[0]};--cc:${p[1]}`;
    let h = 0;
    for (const ch of String(c)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `--cs:hsl(${h} 80% 95%);--cc:hsl(${h} 55% 38%)`;
  }
  function dateLabel(ds) {
    const d = parseISO(ds);
    return `${d.getMonth() + 1}.${d.getDate()}(${WD[d.getDay()]})`;
  }
  function catList() {
    const used = uniq(state.notices.map((n) => n.category));
    return PRESET.concat(used.filter((c) => PRESET.indexOf(c) < 0).sort((a, b) => a.localeCompare(b, "ko")));
  }
  function recentDays(dateStr, days) {
    const t = parseISO(todayISO());
    const d = parseISO(dateStr);
    const diff = (t - d) / 86400000;
    return diff >= 0 && diff <= days;
  }

  /* 메인 공지판 = 오늘 공지 + 최근 10일 이내 긴급 핀 → 최대 4건.
   * 어제 이전 공지는 메인에 남기지 않고 '지난 공지'에서만 본다. */
  function boardList() {
    const today = todayISO();
    const all = state.notices.slice().sort(byDateDesc);
    const out = [];
    const seen = new Set();
    const push = (n) => { if (!seen.has(n.id)) { seen.add(n.id); out.push(n); } };
    all.filter((n) => n.urgent && recentDays(n.date, 10)).forEach(push);
    all.filter((n) => n.date === today).forEach(push);
    return out.slice(0, 4);
  }

  /* ── 쿨메신저 1줄 문구 ─────────────────────────────── */
  function coreText(n) {
    let t = String(n.body || "").replace(/\s+/g, " ").trim();
    if (t.length > 120) t = t.slice(0, 118).replace(/[\s,·.~-]*\S*$/, "") + "…";
    return t;
  }
  function oneLine(n) {
    const core = coreText(n);
    return `[${schoolName()} 교무공지] [${n.category}] ${n.title}${core ? " — " + core : ""} (상세: ${BOARD_URL})`;
  }
  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast(okMsg || "복사했습니다.");
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      toast(ok ? (okMsg || "복사했습니다.") : "복사가 막혔습니다. 문구를 직접 선택해 복사해 주세요.");
      return ok;
    } catch (e) {
      toast("복사가 막혔습니다. 문구를 직접 선택해 복사해 주세요.");
      return false;
    }
  }

  /* ── 공지판 렌더 (시안 A — 긴급은 펼친 카드, 나머지는 1줄 아코디언) ── */
  const isOpenNotice = (id) => state.open.has(id);

  function shortDate(ds) {
    const d = parseISO(ds);
    return `${d.getMonth() + 1}.${d.getDate()}`;
  }
  /* 공지에 붙은 서식의 기간(단축수업 등)이 있으면 12.16~18 처럼 보여 줍니다. */
  function rangeLabelShort(n) {
    const f = n.form && n.form.data;
    if (f && f.from && f.to && f.from !== f.to) {
      const a = parseISO(f.from), b = parseISO(f.to);
      const left = shortDate(f.from);
      return a.getMonth() === b.getMonth() ? `${left}~${b.getDate()}` : `${left}~${shortDate(f.to)}`;
    }
    return shortDate(n.date);
  }

  function rowActions(n) {
    const hasForm = !!(n.form && n.form.kind);
    const manage = canManage(n);
    /* 첨부 서식이 있으면 완성본 하나로, 없으면 일반 포스터 하나로 — 인쇄 버튼은 항상 1개 */
    const bits = [
      hasForm
        ? `<button type="button" class="mini-btn is-print is-form" data-poster-form title="첨부 서식까지 채운 A4 1장으로 인쇄">🖨️ A4 포스터 인쇄</button>`
        : `<button type="button" class="mini-btn is-print" data-poster title="교실 게시용 A4 1장으로 인쇄">🖨️ 1장 포스터 인쇄</button>`,
    ];
    if (isLeader()) bits.push(`<button type="button" class="mini-btn is-copy" data-copy>쿨메신저 1줄 복사</button>`);
    if (manage) bits.push(`<button type="button" class="mini-btn" data-edit>수정</button><button type="button" class="mini-btn is-del" data-del>삭제</button>`);
    return `<div class="nrow-acts">${bits.join("")}</div>`;
  }

  function urgentHTML(n) {
    const hasForm = !!(n.form && n.form.kind);
    const time = hhmm(n.createdAt);
    const manage = canManage(n);
    const who = n.dept || n.author || "";
    const bits = [hasForm
      ? `<button type="button" class="btn-print is-plain" data-poster-form><span class="ic">🖨️</span> A4 포스터 인쇄</button>`
      : `<button type="button" class="btn-print" data-poster><span class="ic">🖨️</span> 1장 포스터 인쇄</button>`];
    if (isLeader()) bits.push(`<button type="button" class="btn-print is-ghost" data-copy>쿨메신저 1줄 복사</button>`);
    if (manage) bits.push(`<button type="button" class="btn-print is-ghost" data-edit>수정</button><button type="button" class="btn-print is-ghost" data-del>삭제</button>`);
    return `<article class="urgent" data-nid="${esc(n.id)}">
      <div class="u-top">
        <span class="tag tag--urgent">긴급</span>
        <span class="tag tag--on-urgent">${esc(n.category)}</span>
        <span class="when">${esc(who)}${time ? " · " + esc(time) : ""}</span>
      </div>
      <h3>${esc(n.title)}</h3>
      <p>${esc(n.body)}</p>
      ${hasForm ? `<div class="nrow-formtag" style="margin-top:10px">🖨️ 첨부 서식 · ${esc(formLabel(n.form.kind))}</div>` : ""}
      <div class="u-foot">${bits.join("")}</div>
    </article>`;
  }

  function rowHTML(n) {
    const open = isOpenNotice(n.id);
    const hasForm = !!(n.form && n.form.kind);
    return `<div class="nrow ${open ? "is-open" : ""}" data-nid="${esc(n.id)}">
      <button class="nrow-btn" type="button" data-toggle aria-expanded="${open ? "true" : "false"}">
        <span class="tag">${esc(n.category)}</span>
        <span class="rt">${esc(n.title)}</span>
        <span class="rd">${esc(rangeLabelShort(n))}</span>
        <span class="chev">›</span>
      </button>
      ${open
        ? `<div class="nrow-body">
            <p>${esc(n.body)}</p>
            ${hasForm ? `<div class="nrow-formtag">🖨️ 첨부 서식 · ${esc(formLabel(n.form.kind))}</div>` : ""}
            ${rowActions(n)}
          </div>`
        : ""}
    </div>`;
  }

  function cardHTML(n) {
    return n.urgent ? urgentHTML(n) : rowHTML(n);
  }

  function deptBadge(n) {
    if (!n.dept) return "";
    if (String(n.author || "").indexOf(n.dept) === 0) return "";
    return `<span class="nb-dept">${esc(n.dept)}</span>`;
  }

  function formLabel(kind) {
    return ({ shortday: "단축수업 시정표", exam: "정기고사 일정·과목표", event: "행사 당일 운영표" })[kind] || "서식";
  }

  function renderBoard() {
    const list = boardList();
    const today = todayISO();
    const todayCnt = state.notices.filter((n) => n.date === today).length;
    const cntEl = $("#nbTodayCnt");
    if (cntEl) cntEl.textContent = todayCnt ? `오늘 ${todayCnt}건` : list.length ? `긴급 ${list.length}건` : "오늘 0건";
    const allCnt = $("#nbAllCnt");
    if (allCnt) allCnt.textContent = state.notices.length ? `(전체 ${state.notices.length}건)` : "";
    const add = $("#nbAddBtn");
    if (add) add.hidden = !isLeader();
    const box = $("#nbList");
    if (!box) return;
    box.innerHTML = list.length
      ? list.map(cardHTML).join("")
      : `<div class="nb-empty"><b>오늘 올라온 공지가 없습니다.</b><span>지난 공지는 상단 <b>지난 공지</b>에서 확인할 수 있습니다.</span>${isLeader() ? `<span class="nb-empty-act"><button type="button" class="btn btn-soft btn-sm" data-nb-new>＋ 공지 올리기</button></span>` : ""}</div>`;
  }

  /* ── 지난 공지 검색 ────────────────────────────────── */
  function renderPeriodOptions() {
    const sel = $("#nbPeriod");
    if (!sel) return;
    const months = uniq(state.notices.map((n) => n.date.slice(0, 7))).sort().reverse();
    const opts = ['<option value="">전체 기간</option>']
      .concat(months.map((m) => `<option value="m:${m}">${m.slice(0, 4)}년 ${Number(m.slice(5, 7))}월</option>`))
      .concat(['<option value="r3">최근 3개월</option>', '<option value="custom">직접 기간 선택</option>']);
    const keep = state.period;
    sel.innerHTML = opts.join("");
    if (keep && $$("option", sel).some((o) => o.value === keep)) sel.value = keep;
    else sel.value = "";
  }

  function periodRange() {
    const v = state.period;
    if (!v) return [null, null];
    if (v.indexOf("m:") === 0) {
      const m = v.slice(2);
      return [m + "-01", m + "-31"];
    }
    if (v === "r3") {
      const d = new Date();
      d.setMonth(d.getMonth() - 3);
      return [iso(d), null];
    }
    if (v === "custom") return [state.from || null, state.to || null];
    return [null, null];
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    const [from, to] = periodRange();
    return state.notices
      .filter((n) => {
        if (state.cat && n.category !== state.cat) return false;
        if (from && n.date < from) return false;
        if (to && n.date > to) return false;
        if (!q) return true;
        return [n.title, n.body, n.category, n.author].join(" ").toLowerCase().indexOf(q) >= 0;
      })
      .sort(byDateDesc);
  }

  function renderArchiveChips() {
    const box = $("#nbCatChips");
    if (!box) return;
    const counts = {};
    state.notices.forEach((n) => { counts[n.category] = (counts[n.category] || 0) + 1; });
    const cats = catList().filter((c) => counts[c]);
    const chip = (val, label, n) =>
      `<button type="button" class="nb-chip ${state.cat === val ? "is-on" : ""}" data-cat="${esc(val)}" style="${val ? catStyle(val) : ""}">${esc(label)}<span class="n">${n}</span></button>`;
    box.innerHTML = chip("", "전체", state.notices.length) + cats.map((c) => chip(c, c, counts[c])).join("");
  }

  function archHTML(n) {
    const longBody = n.body.length > 150;
    const manage = canManage(n);
    const hasForm = !!(n.form && n.form.kind);
    return `<div class="na-item ${n.urgent ? "is-urgent" : ""}" data-nid="${esc(n.id)}">
      <div class="na-top">
        <span class="nb-cat" style="${catStyle(n.category)}">${esc(n.category)}</span>
        ${n.urgent ? '<span class="nb-urgent">긴급</span>' : ""}
        ${deptBadge(n)}
        <span class="nb-date">${esc(n.date)}(${WD[parseISO(n.date).getDay()]})</span>
        ${n.author ? `<span class="nb-author">${esc(n.author)}</span>` : ""}
      </div>
      <div class="na-t">${esc(n.title)}</div>
      <p class="na-body">${esc(n.body)}</p>
      <div class="na-acts">
        <button type="button" class="nb-btn is-copy" data-copy>쿨메신저 1줄 복사</button>
        ${hasForm
          ? '<button type="button" class="nb-btn is-print is-form" data-poster-form>🖨️ A4 포스터 인쇄</button>'
          : '<button type="button" class="nb-btn is-print" data-poster>🖨️ 1장 포스터 인쇄</button>'}
        ${longBody ? '<button type="button" class="nb-btn is-more" data-more>더 보기</button>' : ""}
        ${manage ? '<button type="button" class="nb-btn" data-edit>수정</button><button type="button" class="nb-btn is-del" data-del>삭제</button>' : ""}
      </div>
    </div>`;
  }

  function renderArchiveList() {
    const box = $("#nbArchiveList");
    if (!box) return;
    const list = filtered();
    const cnt = $("#nbResultCnt");
    if (cnt) {
      let txt = `${list.length}건`;
      if (state.notices.length !== list.length) txt += ` / 전체 ${state.notices.length}건`;
      if (state.q.trim()) txt += ` · ‘${state.q.trim()}’ 검색`;
      cnt.textContent = txt;
    }
    box.innerHTML = list.length
      ? list.map(archHTML).join("")
      : `<div class="nb-arch-empty">조건에 맞는 지난 공지가 없습니다.<br>검색어를 줄이거나 기간·카테고리를 ‘전체’로 바꿔 보세요.</div>`;
    renderArchiveChips();
  }

  function renderAllNotices() {
    renderBoard();
    renderStatus();
    if ($("#modalArchive") && !$("#modalArchive").hidden) renderArchiveList();
  }

  /* ── 연결 상태 표시 ────────────────────────────────── */
  function renderStatus() {
    const chip = $("#nbSync");
    if (chip) {
      chip.className = "nb-sync";
      let txt = "이 기기에만 저장";
      let title = "구글 시트가 연결되지 않았습니다. 설정 > 실시간 공지 연동에서 URL을 넣으면 전 직원이 같은 공지를 봅니다.";
      if (state.sheetUrl) {
        if (state.sync === "busy") { txt = "시트 불러오는 중…"; chip.classList.add("is-busy"); }
        else if (state.sync === "ok") { txt = `시트 연동 · ${hhmm(state.lastSync)} 동기화`; chip.classList.add("is-ok"); title = "구글 시트와 연결되어 전 직원이 같은 공지를 봅니다."; }
        else if (state.sync === "err") { txt = "시트 연결 실패 · 기기 저장본"; chip.classList.add("is-err"); title = state.syncErr || "구글 시트에 연결하지 못했습니다."; }
        else { txt = "시트 연동"; }
      }
      chip.textContent = txt;
      chip.title = title;
    }
    const st = $("#sheetStatus");
    if (st) {
      st.textContent = state.sheetUrl
        ? `연동됨${state.sync === "err" ? "(지금 연결 실패)" : ""} · ${state.lastSync ? `마지막 동기화 ${hhmm(state.lastSync)}` : "아직 동기화 전"}${state.pending.length ? ` · 미전송 ${state.pending.length}건` : ""}`
        : "미연동 — 이 브라우저(localStorage)에만 저장 중";
    }
    const inp = $("#sheetUrl");
    if (inp && document.activeElement !== inp) inp.value = state.sheetUrl || "";
  }

  /* ── 구글 시트(Apps Script) 연동 ───────────────────── */
  function withAction(u, action) { return u + (u.indexOf("?") >= 0 ? "&" : "?") + "action=" + action + "&_t=" + Date.now(); }

  // 연결이 끊겼을 때 화면이 '불러오는 중…'에 멈춰 있지 않도록 시간 제한을 둡니다.
  async function fetchTimed(url, opts, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || 12000);
    try {
      return await fetch(url, Object.assign({}, opts, { signal: ctl.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function getSheet() {
    const res = await fetchTimed(withAction(state.sheetUrl, "list"), { cache: "no-store", redirect: "follow" });
    const txt = await res.text();
    try { return JSON.parse(txt); } catch (e) { throw new Error("JSON 응답이 아닙니다. 배포 액세스가 '모든 사용자'인지 확인해 주세요."); }
  }
  async function postSheet(payload) {
    const res = await fetchTimed(state.sheetUrl, {
      method: "POST",
      // text/plain 으로 보내면 브라우저 사전 요청(preflight)이 없어 Apps Script에서 그대로 받습니다.
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });
    const txt = await res.text();
    try { return JSON.parse(txt); } catch (e) { throw new Error("JSON 응답이 아닙니다. 웹 앱 배포 설정을 확인해 주세요."); }
  }

  async function flushPending() {
    if (!state.sheetUrl) return;
    if (state.kvPending && state.kvPending.length) {
      const kvq = state.kvPending.slice();
      for (const op of kvq) {
        try {
          const j = await postSheet({ action: "kvSet", key: op.key, value: op.value });
          if (!j || j.ok !== true) break;
          state.kvPending = state.kvPending.filter((x) => x !== op);
          save(K.kvPending, state.kvPending);
        } catch (e) { break; }
      }
    }
    if (!state.pending.length) return;
    const queue = state.pending.slice();
    for (const op of queue) {
      try {
        const j = await postSheet({ action: op.action, notice: op.notice });
        if (!j || j.ok !== true) break;
        state.pending = state.pending.filter((x) => x !== op);
        save(K.pending, state.pending);
      } catch (e) { break; }
    }
  }

  function emitRemote(kv) {
    if (!kv || typeof kv !== "object") return;
    try { document.dispatchEvent(new CustomEvent("jurye:remote", { detail: { kv } })); } catch (e) {}
  }

  /* 설문·취합·명단·대결라인 같은 kv 문서를 서버에 올립니다. */
  async function pushKV(key, value) {
    if (!state.sheetUrl) return { ok: false, local: true };
    try {
      const j = await postSheet({ action: "kvSet", key: key, value: value });
      if (!j || j.ok !== true) throw new Error((j && j.error) || "응답 오류");
      state.sync = "ok";
      state.lastSync = Date.now();
      renderStatus();
      emitRemote(j.kv);
      return { ok: true, kv: j.kv };
    } catch (err) {
      state.kvPending = state.kvPending || [];
      state.kvPending.push({ key: key, value: value, at: new Date().toISOString() });
      save(K.kvPending, state.kvPending);
      state.sync = "err";
      state.syncErr = msgOf(err);
      renderStatus();
      return { ok: false, error: msgOf(err) };
    }
  }

  async function sync(opts) {
    opts = opts || {};
    if (!state.sheetUrl) { state.sync = "local"; renderStatus(); return false; }
    if (state.sync === "busy") return false;
    state.sync = "busy";
    renderStatus();
    try {
      await flushPending();
      const j = await getSheet();
      if (!j || j.ok !== true) throw new Error((j && j.error) || "응답을 이해하지 못했습니다.");
      const list = (Array.isArray(j.notices) ? j.notices : []).map(norm).filter((n) => n.id);
      if (state.pending.length) {
        const map = new Map(list.map((n) => [n.id, n]));
        state.pending.forEach((op) => {
          if (op.action === "delete") map.delete(op.notice.id);
          else map.set(op.notice.id, norm(op.notice));
        });
        state.notices = Array.from(map.values());
      } else {
        state.notices = list;
      }
      state.sync = "ok";
      state.syncErr = "";
      state.lastSync = Date.now();
      save(K.cache, state.notices);
      emitRemote(j.kv);
      renderAllNotices();
      if (!opts.quiet) toast(`공지 ${state.notices.length}건을 구글 시트에서 불러왔습니다.`);
      return true;
    } catch (err) {
      state.sync = "err";
      state.syncErr = msgOf(err);
      renderStatus();
      if (!opts.quiet) toast("구글 시트에 연결하지 못했습니다. 이 기기 저장본으로 보여 줍니다.");
      return false;
    }
  }

  function readSheetInput() {
    const inp = $("#sheetUrl");
    const url = inp ? inp.value.trim() : "";
    if (!url) return "";
    // https 대시보드에서는 https 웹 앱만 연결됩니다(로컬 테스트용 127.0.0.1 제외).
    const isHttps = /^https:\/\//i.test(url);
    const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
    if (!isHttps && !isLocal) return null;
    return url;
  }

  async function testSheet() {
    const url = readSheetInput();
    const out = $("#sheetTestMsg");
    if (!url) {
      if (out) out.textContent = "웹 앱 URL을 먼저 붙여넣어 주세요.";
      return;
    }
    if (url === null) {
      if (out) out.textContent = "https://script.google.com/macros/s/…/exec 형식(https)의 웹 앱 URL을 넣어 주세요.";
      return;
    }
    if (out) out.textContent = "확인 중…";
    const before = state.sheetUrl;
    state.sheetUrl = url;
    try {
      const j = await getSheet();
      if (!j || j.ok !== true) throw new Error((j && j.error) || "응답 형식이 다릅니다.");
      const n = Array.isArray(j.notices) ? j.notices.length : 0;
      if (out) out.textContent = `✅ 연결 성공 — 시트에서 공지 ${n}건을 읽었습니다. [연결 저장]을 누르면 적용됩니다.`;
      toast("연결 테스트에 성공했습니다.");
    } catch (err) {
      if (out) out.textContent = `⚠️ 연결 실패 — ${msgOf(err)} 배포 액세스가 '모든 사용자', URL이 …/exec 로 끝나는지 확인해 주세요.`;
    } finally {
      state.sheetUrl = before;
      renderStatus();
    }
  }

  function saveSheet() {
    const url = readSheetInput();
    const out = $("#sheetTestMsg");
    if (url === null) {
      if (out) out.textContent = "https://script.google.com/macros/s/…/exec 형식(https)의 웹 앱 URL을 넣어 주세요.";
      return;
    }
    state.sheetUrl = url || "";
    save(K.sheet, { url: state.sheetUrl, savedAt: new Date().toISOString() });
    state.pending = (load(K.pending, []) || []).filter(Boolean);
    renderStatus();
    if (!state.sheetUrl) {
      renderBoard();
      toast("연결을 해제했습니다. 공지는 이 기기에만 저장됩니다.");
      return;
    }
    sync({ quiet: true }).then((ok) => {
      toast(ok ? "구글 시트에 연결했습니다 — 이제 전 직원이 같은 공지를 봅니다." : "URL은 저장했지만 지금 연결은 실패했습니다. 주소·배포 설정을 확인해 주세요.");
    });
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(() => {
      if (!state.sheetUrl || document.hidden) return;
      if ($("#modalNotice") && !$("#modalNotice").hidden) return;
      sync({ quiet: true });
    }, POLL_MS);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.sheetUrl && Date.now() - state.lastSync > 20000) sync({ quiet: true });
    });
  }

  /* ── 쓰기 (부장 모드) ──────────────────────────────── */
  function applyLocal(action, n) {
    const i = state.notices.findIndex((x) => x.id === n.id);
    if (action === "delete") {
      if (i >= 0) state.notices.splice(i, 1);
      return;
    }
    if (i >= 0) state.notices[i] = n;
    else state.notices.push(n);
  }

  async function commit(action, n, okMsg) {
    applyLocal(action, n);
    save(K.cache, state.notices);
    renderAllNotices();
    if (!state.sheetUrl) {
      toast(`${okMsg} · 이 기기에 저장했습니다.`);
      return;
    }
    try {
      const j = await postSheet({ action, notice: n });
      if (!j || j.ok !== true) throw new Error((j && j.error) || "응답 오류");
      if (Array.isArray(j.notices)) {
        const remote = j.notices.map(norm).filter((x) => x.id);
        if (state.pending.length) {
          const map = new Map(remote.map((x) => [x.id, x]));
          state.pending.forEach((op) => {
            if (op.action === "delete") map.delete(op.notice.id);
            else map.set(op.notice.id, norm(op.notice));
          });
          state.notices = Array.from(map.values());
        } else {
          state.notices = remote;
        }
        save(K.cache, state.notices);
      }
      state.sync = "ok";
      state.lastSync = Date.now();
      renderAllNotices();
      toast(`${okMsg} · 전 교직원 시트에 반영했습니다.`);
    } catch (err) {
      state.pending.push({ action, notice: n, at: new Date().toISOString() });
      save(K.pending, state.pending);
      state.sync = "err";
      state.syncErr = msgOf(err);
      renderAllNotices();
      toast(`${okMsg} · 서버 저장 실패 — 이 기기에 저장했고, 연결되면 다시 보냅니다.`);
    }
  }

  function guardLeader() {
    if (isLeader()) return true;
    toast("공지 작성·수정·삭제는 부서장 이상만 됩니다. 주소에 ?mode=leader(교무부장) 또는 ?dept=부서명(부서장)을 붙여 열어 주세요.");
    return false;
  }

  function renderDeptPicker(n, presetDept) {
    const sel = $("#nfDept");
    if (!sel) return;
    const own = myRoleDept();
    const names = DEPT_NAMES.slice();
    const cur = n && n.dept ? n.dept : own || presetDept || "";
    sel.innerHTML = names
      .map((d) => `<option value="${esc(d)}" ${cur === d ? "selected" : ""}>${esc(d)}</option>`)
      .join("");
    if (cur && names.indexOf(cur) < 0) {
      sel.innerHTML = `<option value="${esc(cur)}" selected>${esc(cur)}</option>` + sel.innerHTML;
    }
    if (own) {
      sel.value = own;
      sel.disabled = true;
    } else {
      sel.disabled = false;
      if (!cur) sel.value = names[0];
    }
    const hint = $("#nfDeptHint");
    if (hint) {
      hint.textContent = own
        ? "(부서장 모드 — 본인 부서로 고정됩니다)"
        : "(교무부장 모드 — 어느 부서 공지든 작성·수정할 수 있습니다)";
    }
  }

  function renderFormFields() {
    const typeEl = $("#nfFormType");
    const box = $("#nfFormFields");
    if (!typeEl || !box) return;
    const type = typeEl.value;
    const data = editing && editing.form && editing.form.kind === type ? editing.form : null;
    box.innerHTML = type && window.JURYEE_V4_API ? window.JURYEE_V4_API.formFieldsHTML(type, data) : "";
    box.hidden = !type;
  }

  function openForm(n, presetForm) {
    if (!guardLeader()) return;
    if (n && !canManage(n)) {
      toast("이 공지는 " + (n.dept || "다른 부서") + " 공지라 본인 부서 범위를 넘습니다.");
      return;
    }
    editing = n || null;
    const t = $("#noticeModalTitle");
    if (t) t.textContent = n ? "공지 수정" : "공지 올리기";
    $("#nfDate").value = n ? n.date : todayISO();
    $("#nfAuthor").value = n ? n.author : myAuthor();
    $("#nfTitle").value = n ? n.title : "";
    $("#nfBody").value = n ? n.body : "";
    $("#nfUrgent").checked = !!(n && n.urgent);
    $("#nfCatNew").value = "";
    renderCatPicker(n ? n.category : "일반");
    renderDeptPicker(n, myRoleDept());
    const sel = $("#nfFormType");
    if (sel) {
      sel.value = n && n.form && n.form.kind ? n.form.kind : presetForm || "";
      sel.disabled = false;
    }
    renderFormFields();
    const msg = $("#nfMsg");
    if (msg) msg.textContent = n && state.sheetUrl ? "저장하면 구글 시트에 바로 반영됩니다." : "";
    const del = $("#nfDelete");
    if (del) del.hidden = !n;
    $("#modalNotice").hidden = false;
    setTimeout(() => { try { $("#nfTitle").focus(); } catch (e) {} }, 40);
  }

  function renderCatPicker(selected) {
    const box = $("#nfCats");
    if (!box) return;
    const cats = catList();
    const sel = selected || "";
    box.innerHTML = cats
      .map((c) => {
        const on = sel === c;
        const p = PRESET_COLOR[c];
        const style = on && p ? ` style="background:${p[0]};border-color:${p[1]};color:${p[1]}"` : "";
        return `<label${style}><input type="radio" name="nfCat" value="${esc(c)}" ${on ? "checked" : ""} data-cat>${esc(c)}</label>`;
      })
      .join("");
    const inp = $("#nfCatNew");
    if (inp && sel && cats.indexOf(sel) < 0) inp.value = sel;
  }

  function closeNoticeModals() {
    const a = $("#modalNotice");
    const b = $("#modalArchive");
    if (a) a.hidden = true;
    if (b) b.hidden = true;
    editing = null;
  }

  function submitForm(e) {
    e.preventDefault();
    if (!guardLeader()) return;
    if (editing && !canManage(editing)) {
      toast("본인 부서 공지만 수정할 수 있습니다.");
      return;
    }
    const title = $("#nfTitle").value.trim();
    const body = $("#nfBody").value.trim();
    const date = $("#nfDate").value || todayISO();
    const msg = $("#nfMsg");
    if (!title) { if (msg) msg.textContent = "제목을 적어 주세요."; return; }
    if (!body) { if (msg) msg.textContent = "핵심 내용을 적어 주세요."; return; }
    let cat = ($("#nfCatNew").value || "").trim();
    if (!cat) {
      const r = $("#nfCats input[type=radio]:checked");
      cat = r ? r.value : "일반";
    }
    const own = myRoleDept();
    const deptSel = $("#nfDept");
    const dept = own || (deptSel ? deptSel.value : "") || "";
    const typeEl = $("#nfFormType");
    const formType = typeEl ? typeEl.value : "";
    let form = null;
    if (formType) {
      if (!window.JURYEE_V4_API) { if (msg) msg.textContent = "서식 모듈을 불러오지 못했습니다. 새로고침해 주세요."; return; }
      form = window.JURYEE_V4_API.readFormData(formType);
      if (form && form.error) { if (msg) msg.textContent = form.error; return; }
    }
    const now = new Date().toISOString();
    const data = norm({
      id: editing ? editing.id : uid(),
      date,
      category: cat,
      title,
      body,
      urgent: $("#nfUrgent").checked,
      dept,
      author: $("#nfAuthor").value.trim() || myAuthor(),
      form,
      createdAt: editing ? editing.createdAt : now,
      updatedAt: now,
    });
    const wasEdit = !!editing;
    $("#modalNotice").hidden = true;
    editing = null;
    commit(wasEdit ? "update" : "create", data, wasEdit ? "공지를 고쳤습니다." : "공지를 올렸습니다.");
  }

  function delNotice(n) {
    if (!guardLeader()) return;
    if (!canManage(n)) { toast("본인 부서 공지만 삭제할 수 있습니다."); return; }
    if (!confirm(`「${n.title}」 공지를 지울까요?`)) return;
    commit("delete", n, "공지를 지웠습니다.");
  }

  /* ── 아카이브 열기 ─────────────────────────────────── */
  function openArchive() {
    const modal = $("#modalArchive");
    if (!modal) return;
    state.cat = "";
    renderPeriodOptions();
    const custom = $("#nbPeriodCustom");
    if (custom) custom.hidden = state.period !== "custom";
    const inp = $("#nbSearch");
    if (inp) inp.value = state.q;
    const from = $("#nbFrom");
    const to = $("#nbTo");
    if (from) from.value = state.from;
    if (to) to.value = state.to;
    modal.hidden = false;
    renderArchiveList();
    setTimeout(() => { try { inp.focus(); } catch (e) {} }, 40);
  }

  function copyAll() {
    const list = boardList();
    if (!list.length) { toast("복사할 공지가 없습니다."); return; }
    copyText(list.map(oneLine).join("\n"), `공지 ${list.length}건을 1줄 형식으로 복사했습니다.`);
  }

  /* ── 이벤트 연결 ───────────────────────────────────── */
  function bind() {
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;

      if (t.closest("[data-nclose]")) { closeNoticeModals(); return; }
      if (t.closest("#nbArchiveBtn") || t.closest("#nbMore")) { openArchive(); return; }
      if (t.closest("#nbSync")) {
        // 연동 상태를 누르면 설정 > 실시간 공지 연동 탭으로 바로 이동
        const gear = $("#btnSettings");
        if (gear) gear.click();
        setTimeout(() => {
          const tab = $("#settingsTabs .tab-mini[data-stab=\"notice\"]");
          if (tab) tab.click();
        }, 90);
        return;
      }
      if (t.closest("#nbAddBtn")) { openForm(null); return; }
      if (t.closest("[data-nb-new]")) { openForm(null); return; }
      if (t.closest("#nbCopyAll")) { copyAll(); return; }

      const tog = t.closest("[data-toggle]");
      if (tog) {
        const host = tog.closest("[data-nid]");
        if (host) {
          const id = host.dataset.nid;
          if (state.open.has(id)) state.open.delete(id); else state.open.add(id);
          renderBoard();
        }
        return;
      }
      if (t.closest("#btnCopyGas")) {
        copyText(window.JURYEE_APPS_SCRIPT || "", "Apps Script 코드를 복사했습니다. 시트 > 확장 프로그램 > Apps Script에 붙여넣으세요.");
        return;
      }
      if (t.closest("#btnShowGas")) {
        const pre = $("#gasCode");
        const btn = $("#btnShowGas");
        if (!pre) return;
        pre.hidden = !pre.hidden;
        if (btn) { btn.textContent = pre.hidden ? "코드 보기" : "코드 접기"; btn.setAttribute("aria-expanded", String(!pre.hidden)); }
        return;
      }
      if (t.closest("#btnSheetSave")) { saveSheet(); return; }
      if (t.closest("#btnSheetTest")) { testSheet(); return; }
      if (t.closest("#btnSheetSync")) {
        if (!state.sheetUrl) { toast("먼저 웹 앱 URL을 저장해 주세요."); return; }
        sync();
        return;
      }
      if (t.closest("#btnSheetClear")) {
        const inp = $("#sheetUrl");
        if (inp) inp.value = "";
        const out = $("#sheetTestMsg");
        if (out) out.textContent = "";
        saveSheet();
        return;
      }
      if (t.closest("#nfDelete")) {
        if (editing) { const n = editing; $("#modalNotice").hidden = true; editing = null; delNotice(n); }
        return;
      }

      const chip = t.closest(".nb-chip");
      if (chip) {
        state.cat = chip.dataset.cat || "";
        renderArchiveList();
        return;
      }

      const act = t.closest("[data-copy],[data-edit],[data-del],[data-more],[data-poster],[data-poster-form]");
      if (act) {
        const host = act.closest("[data-nid]");
        const n = host ? findNotice(host.dataset.nid) : null;
        if (act.hasAttribute("data-copy")) {
          if (n) copyText(oneLine(n), "쿨메신저 문구를 복사했습니다.");
          return;
        }
        if (act.hasAttribute("data-poster")) {
          if (n && window.JURYEE_V4_API) window.JURYEE_V4_API.openNoticePoster(n, "poster");
          return;
        }
        if (act.hasAttribute("data-poster-form")) {
          if (n && window.JURYEE_V4_API) window.JURYEE_V4_API.openNoticePoster(n, "form");
          return;
        }
        if (act.hasAttribute("data-more")) {
          const b = host.querySelector(".nb-body, .na-body");
          if (b) {
            b.classList.toggle("is-open");
            act.textContent = b.classList.contains("is-open") ? "접기" : "더 보기";
          }
          return;
        }
        if (act.hasAttribute("data-edit")) { if (n) openForm(n); return; }
        if (act.hasAttribute("data-del")) { if (n) delNotice(n); return; }
      }
    });

    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.id === "nbSearch") { state.q = t.value; renderArchiveList(); return; }
      if (t.id === "nfCatNew" && t.value) {
        $$("#nfCats input[type=radio]").forEach((r) => { r.checked = false; });
      }
      if (t.id === "nfCatNew" && t.value) {
        $$("#nfCats label").forEach((l) => l.removeAttribute("style"));
      }
    });

    document.addEventListener("change", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.id === "nbPeriod") {
        state.period = t.value;
        const custom = $("#nbPeriodCustom");
        if (custom) custom.hidden = t.value !== "custom";
        renderArchiveList();
        return;
      }
      if (t.id === "nbFrom") { state.from = t.value; renderArchiveList(); return; }
      if (t.id === "nbTo") { state.to = t.value; renderArchiveList(); return; }
      if (t.id === "nfCatNew") {
        if (t.value.trim()) {
          $$("#nfCats input[type=radio]").forEach((r) => { r.checked = false; });
          $$("#nfCats label").forEach((l) => l.removeAttribute("style"));
        }
      }
      if (t.id === "nfFormType") { renderFormFields(); }
      if (t.id === "nfDept" && isLeader()) {
        const hint = $("#nfDeptHint");
        if (hint) hint.textContent = "(교무부장 모드 — 어느 부서 공지든 작성·수정할 수 있습니다)";
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const a = $("#modalNotice");
      const b = $("#modalArchive");
      if ((a && !a.hidden) || (b && !b.hidden)) closeNoticeModals();
    });

    const form = $("#noticeForm");
    if (form) form.addEventListener("submit", submitForm);

    const search = $("#nbSearch");
    if (search) {
      search.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
    }

    // 부장 모드 · 설정이 바뀌면 다시 그립니다 (app.js가 알려 줌)
    document.addEventListener("jurye:leader", () => { editing = null; renderAllNotices(); });
    document.addEventListener("jurye:settings", () => renderAllNotices());
  }

  /* ── 시작 ─────────────────────────────────────────── */
  function init() {
    if (!$("#noticeBand")) return;
    const cached = load(K.cache, null);
    state.notices = (Array.isArray(cached) ? cached : defaults()).map(norm);
    state.pending = (load(K.pending, []) || []).filter((x) => x && x.notice);
    state.kvPending = (load(K.kvPending, []) || []).filter((x) => x && x.key);

    const savedSheet = load(K.sheet, {}) || {};
    const fromUrl = (queryParam("sheet") || "").trim();
    if (fromUrl && /^https?:\/\//i.test(fromUrl)) {
      state.sheetUrl = fromUrl;
      if (savedSheet.url !== fromUrl) save(K.sheet, { url: fromUrl, savedAt: new Date().toISOString() });
    } else {
      state.sheetUrl = savedSheet.url || "";
    }

    const gas = $("#gasCode");
    if (gas) gas.textContent = window.JURYEE_APPS_SCRIPT || "";

    bind();
    renderPeriodOptions();
    renderAllNotices();
    startPolling();
    if (state.sheetUrl) sync({ quiet: true });
    exposeApi();
  }

  /* v4.js(서식·설문·취합)가 쓰는 작은 연결 통로 */
  function exposeApi() {
    window.JURYEE_NOTICES_API = {
      state: state,
      notices: () => state.notices,
      find: findNotice,
      norm: norm,
      schoolName: schoolName,
      toast: toast,
      copyText: copyText,
      oneLine: oneLine,
      sync: sync,
      pushKV: pushKV,
      hasSheet: () => !!state.sheetUrl,
      render: renderAllNotices,
      renderFormFields: renderFormFields,
      openForm: openForm,
      BOARD_URL: BOARD_URL,
    };
  }

  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    try { init(); } catch (e) { console.error("[notices]", e); }
  }
  document.addEventListener("DOMContentLoaded", boot);
  if (document.readyState !== "loading") boot();
})();
