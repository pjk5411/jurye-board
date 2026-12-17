/* 주례중 스마트 학사 대시보드 v4 — 서식함(포스터 A4 인쇄) · 설문/취합 · 대결 라인 (v4.js)
 * · 권한은 주소로만: ?mode=leader(교무부장) / ?dept=부서명(부서장) / 없음(일반 교직원 읽기)
 * · 공지에 붙인 서식은 공지 카드의 [🖨️ 완성본 A4 인쇄]로 교실 게시용 포스터가 됩니다.
 * · 공지판(notices.js)과 같은 구글 시트(Apps Script) kv 탭으로 설문·취합·명단·대결라인을 동기화합니다.
 */
(function () {
  "use strict";

  const DATA = window.JURYEE_DATA || { depts: [], dayTable: {} };
  const SEED = window.JURYEE_V4 || {};
  const WD = "일월화수목금토";
  const DEPT_NAMES = (DATA.depts || []).map((d) => d.name).filter((n) => n !== "전교원");
  const DEPT_COLOR = {};
  (DATA.depts || []).forEach((d) => { DEPT_COLOR[d.name] = d.color; });
  /* 취합 대상: 5개 부서 + 1~3학년부 */
  const COLLECT_DEPTS = DEPT_NAMES.concat(["1학년부", "2학년부", "3학년부"]);
  const FORM_KINDS = {
    shortday: { icon: "⏰", name: "단축수업 시정표", desc: "정상 / 5분단축 / 10분단축 / 커스텀 시정을 골라 게시용 시정표를 만듭니다." },
    exam: { icon: "📝", name: "정기고사 일정·과목표", desc: "1~3일차 교시별 과목과 시정을 한 장에 담습니다." },
    event: { icon: "🎪", name: "교내 행사 당일 운영표", desc: "변경 시정과 역할·동선을 함께 정리합니다." },
  };
  const K = {
    surveys: "jurye.surveys.v1",
    collect: "jurye.collect.v1",
    roster: "jurye.roster.v1",
    acting: "jurye.acting.v1",
    slots: "jurye.formslots.v1",
  };

  /* ── 유틸 ───────────────────────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => { const [y, m, d] = String(s || "").split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const todayISO = () => iso(new Date());
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uniq = (a) => Array.from(new Set(a));
  const load = (k, fb) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? fb : v; } catch (e) { return fb; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const uid = (p) => (p || "v") + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const md = (ds) => { const d = parseISO(ds); return isNaN(d) ? "" : `${d.getMonth() + 1}.${d.getDate()}`; };
  const mdw = (ds) => { const d = parseISO(ds); return isNaN(d) ? "" : `${d.getMonth() + 1}.${d.getDate()}(${WD[d.getDay()]})`; };
  const parseLine = (t) => String(t || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);

  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("is-on"), 2600);
  }
  function copyText(text, okMsg) {
    const api = window.JURYEE_NOTICES_API;
    if (api && api.copyText) return api.copyText(text, okMsg);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(okMsg || "복사했습니다.")).catch(() => toast("복사가 막혔습니다."));
    }
  }

  /* ── 권한 ───────────────────────────────────────────── */
  const role = () => (window.JURYEE_ROLE ? window.JURYEE_ROLE.info() : { kind: "staff", dept: "" });
  const isLeader = () => role().kind === "leader";
  const isDept = () => role().kind === "dept";
  const canWrite = () => role().kind !== "staff";
  const myDept = () => role().dept || "";
  const myName = () => {
    try { return (JSON.parse(localStorage.getItem("jurye.settings.v1") || "{}").myName || "").trim(); } catch (e) { return ""; }
  };

  /* ── 상태 ───────────────────────────────────────────── */
  const state = {
    surveys: load(K.surveys, null) || JSON.parse(JSON.stringify(SEED.surveys || [])),
    collects: load(K.collect, null) || JSON.parse(JSON.stringify(SEED.collect || [])),
    roster: load(K.roster, null) || (SEED.roster || []).slice(),
    acting: load(K.acting, null) || JSON.parse(JSON.stringify(SEED.acting || {})),
    slots: load(K.slots, null) || JSON.parse(JSON.stringify(SEED.slots || { ext: {}, links: {} })),
    picked: "",       // 설문 응답용 이름
    editingSurvey: null,
    editingCollect: null,
    posterHTML: "",
    posterSrc: "",
    posterBuild: null,          // 포스터를 다시 그리는 함수(스타일 전환 시 재사용)
    posterStyle: "classic",     // 기본 = 1안 공문 클래식
    posterOpts: null,
  };
  if (!state.slots.ext) state.slots.ext = {};
  if (!state.slots.links) state.slots.links = {};
  if (!state.acting || typeof state.acting !== "object") state.acting = {};
  if (!Array.isArray(state.acting.schedules)) state.acting.schedules = [];

  const persist = (key, value) => {
    save(K[key], value);
    const api = window.JURYEE_NOTICES_API;
    if (api && api.hasSheet && api.hasSheet()) {
      const map = { surveys: state.surveys, collect: state.collects, roster: { list: state.roster }, acting: state.acting, slots: state.slots };
      api.pushKV(key, map[key]).then((r) => { if (r && r.ok === false && r.error) toast("시트 저장 실패 — 이 기기에 저장했습니다. (" + r.error + ")"); });
    }
  };
  const pushSurveys = () => persist("surveys", state.surveys);
  const pushCollect = () => persist("collect", state.collects);
  const pushRoster = () => persist("roster", { list: state.roster });
  const pushActing = () => persist("acting", state.acting);
  const pushSlots = () => persist("slots", state.slots);

  /* ── 시정 계산 ──────────────────────────────────────── */
  function addMin(hhmm, m) {
    const [h, mi] = String(hhmm || "09:00").split(":").map(Number);
    const total = (h || 0) * 60 + (mi || 0) + Number(m || 0);
    const hh = Math.floor(total / 60) % 24;
    return pad(hh) + ":" + pad(((total % 60) + 60) % 60);
  }
  const PRESETS = [
    ["normal", "정상 시정 (45분 수업)"],
    ["r5", "5분 단축 (40분 수업)"],
    ["r10", "10분 단축 (35분 수업)"],
    ["custom", "커스텀 (직접 입력)"],
    ["none", "시정 없음 (안내만)"],
  ];
  function presetLabel(k) { const f = PRESETS.find((p) => p[0] === k); return f ? f[1] : "정상 시정"; }

  /* ── 행 단위 타임테이블 (exam · event · shortday 공통 커스텀 편집) ─────────
   * 행 하나 = { k: 구분, name: 이름, time: 시각, note: 비고 }
   *   k: exam(시험 교시) · lesson(수업 교시) · ready(입실·OMR·안내) · break(휴식·점심) · prog(행사·프로그램) · etc(기타)
   * 예전에 저장된 서식(data.tt 없음)은 preset으로 자동 계산해 그대로 이어 받습니다(호환). */
  const TT_KIND = {
    exam: { label: "시험 교시", cls: "k-exam" },
    lesson: { label: "수업 교시", cls: "k-exam" },
    ready: { label: "입실·OMR·안내", cls: "k-ready" },
    break: { label: "휴식·점심", cls: "k-break" },
    prog: { label: "행사·프로그램", cls: "k-prog" },
    etc: { label: "기타", cls: "k-etc" },
  };
  const TT_KINDS = {
    exam: ["exam", "ready", "break"],
    event: ["prog", "ready", "break", "etc"],
    shortday: ["lesson", "ready", "break", "etc"],
  };
  const TT_ADDS = {
    exam: [["ready", "＋ 입실·OMR"], ["exam", "＋ 시험 교시"], ["break", "＋ 휴식"]],
    event: [["prog", "＋ 프로그램"], ["ready", "＋ 입장·안내"], ["break", "＋ 휴식·점심"], ["etc", "＋ 기타"]],
    shortday: [["lesson", "＋ 수업 교시"], ["ready", "＋ 조례·안내"], ["break", "＋ 점심"]],
  };
  const TT_TEMPLATE = {
    exam: [
      { k: "ready", name: "입실", time: "08:45까지", note: "08:45까지 착석" },
      { k: "ready", name: "OMR 배부·사전안내", time: "08:50~09:00", note: "" },
      { k: "exam", name: "1교시", time: "09:00~09:45", note: "" },
      { k: "break", name: "휴식", time: "09:45~10:00", note: "" },
      { k: "exam", name: "2교시", time: "10:00~10:45", note: "" },
      { k: "break", name: "휴식", time: "10:45~11:00", note: "" },
      { k: "exam", name: "3교시", time: "11:00~11:45", note: "" },
    ],
    event: [
      { k: "ready", name: "등교·입장", time: "08:50~09:10", note: "학년별 대기" },
      { k: "prog", name: "개회식", time: "09:10~09:40", note: "강당" },
      { k: "prog", name: "1부 체험마당", time: "09:40~11:20", note: "학년별 순환" },
      { k: "break", name: "점심", time: "11:20~12:10", note: "" },
      { k: "prog", name: "2부 공연", time: "12:10~14:00", note: "강당" },
      { k: "etc", name: "정리·하교", time: "14:00~14:30", note: "" },
    ],
  };
  const isExamLike = (k) => k === "exam" || k === "lesson";
  const cloneRows = (rows) => (rows || []).map((r) => ({ k: r.k || "etc", name: r.name || "", time: r.time || "", note: r.note || "" }));

  /** "08:45까지" · "09:00~09:45" 에서 첫 시각 / 마지막 시각만 뽑는다 */
  function hmAll(s) { return String(s || "").match(/\d{1,2}:\d{2}/g) || []; }
  function hmPad(v) { const [h, m] = String(v).split(":"); return pad(Number(h)) + ":" + String(m || "00").padStart(2, "0"); }
  function timeStart(s) { const a = hmAll(s); return a.length ? hmPad(a[0]) : ""; }
  function timeEnd(s) { const a = hmAll(s); return a.length ? hmPad(a[a.length - 1]) : ""; }

  /** preset(정상/5분/10분)으로 계산한 시정을 행 배열로 */
  function ttRowsFromCalc(type, preset, calc) {
    if (preset === "none") return [];
    const opt = timetableOptions(preset === "custom" ? "custom" : preset, calc || {});
    if (type === "exam" && !(calc && calc.count)) opt.count = 3;
    const tt = buildTimetable(opt);
    return tt.rows.map((r) => {
      let k = "exam";
      if (/조례|입실|등교/.test(r.name)) k = "ready";
      else if (r.lunch) k = "break";
      else if (type === "event") k = "prog";
      else if (type === "shortday") k = "lesson";
      return { k: k, name: r.name, time: r.time, note: r.lunch ? "점심시간" : "" };
    });
  }

  /** 저장된 서식 → 행 배열 (data.tt 우선, 없으면 preset 계산 · 커스텀이면 기본 템플릿) */
  function ttRowsFor(type, data) {
    const d = data || {};
    if (Array.isArray(d.tt) && d.tt.length) return cloneRows(d.tt);
    const preset = d.preset || (type === "shortday" ? "r5" : "custom");
    if (preset === "custom") {
      if (type === "shortday") return cloneRows(ttRowsFromCalc("shortday", "r5", d));
      if (TT_TEMPLATE[type]) return cloneRows(TT_TEMPLATE[type]);
      return cloneRows(ttRowsFromCalc(type, "r5", d));
    }
    return cloneRows(ttRowsFromCalc(type, preset, d));
  }

  function ttRowHTML(type, r, i, editable) {
    const kinds = TT_KINDS[type] || ["etc"];
    const k = kinds.indexOf(r.k) < 0 ? kinds[0] : r.k;
    const dis = editable ? "" : " disabled";
    const cls = (TT_KIND[k] || {}).cls || "";
    return `<div class="tt-row ${cls}" data-ttrow>
      <span class="tt-idx">${i + 1}</span>
      <label class="tt-c tt-c-k"><span class="tt-lbl">구분</span><select data-ttf="k"${dis}>${kinds.map((kk) => `<option value="${kk}"${k === kk ? " selected" : ""}>${esc(TT_KIND[kk].label)}</option>`).join("")}</select></label>
      <label class="tt-c tt-c-n"><span class="tt-lbl">이름</span><input type="text" data-ttf="name" maxlength="16" value="${esc(r.name)}" placeholder="예) 1교시"${dis}></label>
      <label class="tt-c tt-c-t"><span class="tt-lbl">시각</span><input type="text" data-ttf="time" maxlength="20" value="${esc(r.time)}" placeholder="09:00~09:45"${dis}></label>
      <label class="tt-c tt-c-m"><span class="tt-lbl">비고</span><input type="text" data-ttf="note" maxlength="28" value="${esc(r.note || "")}" placeholder="선택"${dis}></label>
      <div class="tt-ops"${editable ? "" : " hidden"}>
        <button type="button" class="tt-op" data-tt-act="up" title="위로" aria-label="위로 올리기">↑</button>
        <button type="button" class="tt-op" data-tt-act="down" title="아래로" aria-label="아래로 내리기">↓</button>
        <button type="button" class="tt-op is-del" data-tt-act="del" title="삭제" aria-label="이 행 지우기">×</button>
      </div>
    </div>`;
  }

  function ttEditorHTML(type, rows, editable) {
    const adds = TT_ADDS[type] || [];
    return `<div class="tt-editor" data-tteditor data-tt-type="${type}" data-tt-mode="${editable ? "custom" : "auto"}">
      <div class="tt-ehead">
        <b>당일 일정표</b>
        <span class="hint">${editable
          ? "행을 고치고 <b>＋ 버튼</b>으로 5·10분 일정을 넣으세요 · ↑↓ 순서 · × 삭제"
          : "자동 계산된 시정입니다 · <b>✎ 직접 편집</b>을 누르면 행을 고칠 수 있습니다"}</span>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-xs" data-tt-act="edit"${editable ? " hidden" : ""}>✎ 직접 편집</button>
        <button type="button" class="btn btn-soft btn-xs" data-tt-act="preview">👁 A4 미리보기</button>
      </div>
      <div class="tt-rows" data-ttrows>${rows.map((r, i) => ttRowHTML(type, r, i, editable)).join("")}</div>
      <div class="tt-efoot">
        <div class="tt-adds"${editable ? "" : " hidden"}>${adds.map(([k, l]) => `<button type="button" class="btn btn-soft btn-xs" data-tt-act="add" data-k="${k}">${l}</button>`).join("")}</div>
        <span class="spacer"></span>
        <button type="button" class="btn btn-ghost btn-xs" data-tt-act="fill"${editable ? "" : " hidden"}>⏱ 시각 자동 채우기</button>
        <button type="button" class="btn btn-ghost btn-xs" data-tt-act="reset"${editable ? "" : " hidden"}>↺ 기본 템플릿</button>
      </div>
      <div class="tt-fit" data-ff-fit>${fitInfo(rows, type).html}</div>
    </div>`;
  }

  function fitInfo(rows, type) {
    const n = rows.length;
    const examN = rows.filter((r) => isExamLike(r.k)).length;
    const lvl = n > 11 ? "long" : n > 8 ? "tight" : "ok";
    const msg = lvl === "ok" ? "여백을 넉넉히 남기고 A4 1장에 맞춰 인쇄합니다."
      : lvl === "tight" ? "행이 많아 행 높이를 조금 줄여 A4 1장에 맞춥니다."
        : "행이 많아 글자를 작게 해 A4 1장에 맞춥니다 — 글자가 작아 보이면 행을 줄여 주세요.";
    return {
      html: `행 <b>${n}</b>개${type === "exam" ? ` · 시험 교시 <b>${examN}</b>교시` : ""} · ${esc(msg)}<br><span class="hint">스타일은 미리보기 창에서 <b>1안 공문 클래식 / 2안 모던 네이비</b>로 고를 수 있습니다.</span>`,
      cls: "tt-fit" + (lvl === "long" ? " is-warn" : lvl === "tight" ? " is-tight" : ""),
    };
  }

  function readTT(root) {
    const host = root && root.nodeType === 1 ? root : $("#nfFormFields [data-tteditor]");
    if (!host) return null;
    return $$("[data-ttrow]", host).map((row) => ({
      k: (($("[data-ttf=\"k\"]", row) || {}).value) || "etc",
      name: String((($("[data-ttf=\"name\"]", row) || {}).value) || "").trim(),
      time: String((($("[data-ttf=\"time\"]", row) || {}).value) || "").trim(),
      note: String((($("[data-ttf=\"note\"]", row) || {}).value) || "").trim(),
    }));
  }

  function paintTT(type, rows, editable) {
    const cur = $("#nfFormFields [data-tteditor]");
    if (!cur) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = ttEditorHTML(type, rows, editable);
    cur.replaceWith(wrap.firstElementChild);
    if (type === "exam") syncExamDays();
    renderFormPreview();
  }

  /* ── 정기고사 1~3일차 과목칸 — 시험 교시 수에 자동 연동 ── */
  function examDayLabels() {
    const rows = (readTT() || []).filter((r) => r.k === "exam");
    return rows.map((r, i) => r.name || (i + 1) + "교시");
  }
  function daysHint(n) {
    return `과목 칸은 위 일정표의 <b>시험 교시 ${n}개</b>에 맞춰 자동으로 늘고 줄어듭니다. 시험을 안 보는 날은 날짜를 비워 두면 인쇄에서 빠집니다.`;
  }
  function readDays() {
    return [1, 2, 3].map((i) => {
      const el = $('#nfFormFields [data-day="' + i + '"]');
      if (!el) return { date: "", subjects: [] };
      const dt = $('[data-ff="date' + i + '"]', el);
      return { date: dt ? dt.value : "", subjects: $$("[data-subj]", el).map((inp) => String(inp.value || "").trim()) };
    });
  }
  function daysHTML(days, labels) {
    return [0, 1, 2].map((i) => {
      const day = days[i] || { date: "", subjects: [] };
      return `<fieldset class="ff-day" data-day="${i + 1}">
        <legend>${i + 1}일차</legend>
        <label>날짜 <input type="date" data-ff="date${i + 1}" value="${day.date || ""}"></label>
        <div class="ff-subjs">${labels.map((lb, j) => `<label class="ff-subj"><span>${esc(lb || (j + 1) + "교시")}</span><input type="text" data-subj maxlength="12" value="${esc((day.subjects || [])[j] || "")}" placeholder="과목"></label>`).join("")}</div>
      </fieldset>`;
    }).join("");
  }
  function syncExamDays() {
    const box = $("#nfFormFields .ff-days");
    if (!box) return;
    const labels = examDayLabels();
    const n = Math.max(1, labels.length);
    const hint = $("#nfFormFields [data-ff-dayshint]");
    if (hint) hint.innerHTML = daysHint(n);
    const curN = $$('[data-day="1"] [data-subj]').length;
    if (curN === n) {
      $$("[data-day]", box).forEach((dayEl) => {
        $$("[data-subj]", dayEl).forEach((inp, j) => {
          const sp = inp.parentNode ? inp.parentNode.querySelector("span") : null;
          if (sp) sp.textContent = labels[j] || (j + 1) + "교시";
        });
      });
      return;
    }
    box.innerHTML = daysHTML(readDays(), labels);
  }

  function readCalc(count) {
    return {
      start: ffVal("start", "09:00"),
      lesson: Number(ffVal("lesson", 45)) || 45,
      brk: Number(ffVal("brk", 10)),
      lunch: Number(ffVal("lunch", 50)) || 50,
      lunchAfter: Number(ffVal("lunchAfter", 4)) || 4,
      count: Number(ffVal("count", count || 3)) || (count || 3),
    };
  }
  function ttLessonMin(type) {
    if (type === "shortday") return Number(ffVal("lesson", 40)) || 40;
    const preset = ffVal("preset", "custom");
    if (preset === "r5") return 40;
    if (preset === "r10") return 35;
    return 45;
  }
  function fillTimes(type, rows) {
    const dur = ttLessonMin(type);
    let t = "";
    rows.forEach((r, i) => {
      const end = timeEnd(r.time);
      if (end) { t = end; return; }
      const st = timeStart(r.time) || t || (i === 0 ? "09:00" : "");
      if (!st) return;
      const len = isExamLike(r.k) ? dur : /점심/.test(r.name) ? 50 : 10;
      r.time = st + "~" + addMin(st, len);
      t = addMin(st, len);
    });
  }

  /** 시정 select 를 바꾸면 행을 다시 만든다 (커스텀 = 자유 편집) */
  function setPreset(type, val, opts) {
    const sel = $('#nfFormFields [data-ff="preset"]');
    if (sel) sel.value = val;
    const cbox = $("#nfFormFields .ff-custom");
    if (cbox) cbox.hidden = val !== "custom";
    const cur = readTT() || [];
    const cnt = cur.filter((r) => isExamLike(r.k)).length || 3;
    const keep = !!(opts && opts.keepRows);
    let rows;
    if (keep && val === "custom") rows = cur;
    else if (type === "shortday") rows = ttRowsFromCalc("shortday", val === "custom" ? "custom" : val, readCalc(cnt));
    else if (val === "custom") rows = cloneRows(TT_TEMPLATE[type] || []);
    else rows = ttRowsFromCalc(type, val, readCalc(cnt));
    paintTT(type, rows, val === "custom");
  }

  function ttAction(btn) {
    const root = btn.closest("[data-tteditor]");
    if (!root) return;
    const type = root.dataset.ttType;
    const editable = root.dataset.ttMode === "custom";
    const act = btn.dataset.ttAct;

    if (act === "preview") {
      const form = readFormData(type, true);
      if (!form || form.error) { toast((form && form.error) || "미리 볼 내용이 없습니다."); return; }
      openPoster(() => formPoster(form, deptFoot()), {
        title: "🖨️ " + (FORM_KINDS[type] ? FORM_KINDS[type].name : "서식") + " A4 미리보기",
        hint: "지금 입력한 값 그대로 A4 1장에 맞춰 봅니다. [인쇄 / PDF 저장]으로 바로 인쇄할 수 있습니다.",
      });
      return;
    }
    if (act === "edit") { setPreset(type, "custom", { keepRows: true }); return; }
    if (!editable) return;

    let rows = readTT(root) || [];
    const rowEl = btn.closest("[data-ttrow]");
    const idx = rowEl ? $$("[data-ttrow]", root).indexOf(rowEl) : -1;

    if (act === "add") {
      const k = btn.dataset.k || "etc";
      const same = rows.map((r, i) => (r.k === k ? i : -1)).filter((i) => i >= 0);
      const at = same.length ? same[same.length - 1] + 1 : rows.length;
      const nEx = rows.filter((r) => isExamLike(r.k)).length;
      const name = isExamLike(k) ? (nEx + 1) + "교시"
        : k === "ready" ? "안내" : k === "break" ? "휴식" : k === "prog" ? "프로그램" : "일정";
      const prev = rows[at - 1];
      const st = prev ? timeEnd(prev.time) : "";
      const len = isExamLike(k) ? ttLessonMin(type) : k === "break" ? 10 : 10;
      rows.splice(at, 0, { k: k, name: name, time: st ? st + "~" + addMin(st, len) : "", note: "" });
      paintTT(type, rows, true);
      setTimeout(() => {
        const el = $$("#nfFormFields [data-ttrow]")[at];
        const inp = el ? $('[data-ttf="name"]', el) : null;
        if (inp) { inp.focus(); inp.select(); }
      }, 30);
      return;
    }
    if (act === "del") {
      if (idx < 0) return;
      rows.splice(idx, 1);
      paintTT(type, rows, true);
      return;
    }
    if (act === "up" || act === "down") {
      if (idx < 0) return;
      const to = act === "up" ? idx - 1 : idx + 1;
      if (to < 0 || to >= rows.length) return;
      const tmp = rows[idx]; rows[idx] = rows[to]; rows[to] = tmp;
      paintTT(type, rows, true);
      return;
    }
    if (act === "fill") {
      fillTimes(type, rows);
      paintTT(type, rows, true);
      toast("시각을 순서대로 채웠습니다 — 필요하면 직접 고치세요.");
      return;
    }
    if (act === "reset") {
      const fresh = type === "shortday"
        ? ttRowsFromCalc("shortday", "custom", readCalc())
        : cloneRows(TT_TEMPLATE[type] || []);
      paintTT(type, fresh, true);
      toast("기본 템플릿으로 되돌렸습니다.");
      return;
    }
  }

  function deptFoot() {
    const sel = $("#nfDept");
    return (sel && sel.value) || myDept() || "교무기획부";
  }

  function buildTimetable(o) {
    const opt = Object.assign({ start: "09:00", lesson: 45, brk: 10, lunch: 60, count: 7, lunchAfter: 4 }, o || {});
    const rows = [{ name: "조례", time: `${addMin(opt.start, -10)}~${opt.start}` }];
    let t = opt.start;
    for (let i = 1; i <= opt.count; i++) {
      const end = addMin(t, opt.lesson);
      rows.push({ name: i + "교시", time: `${t}~${end}` });
      t = end;
      if (i === opt.lunchAfter && opt.lunch > 0) {
        const le = addMin(t, opt.lunch);
        rows.push({ name: "점심", time: `${t}~${le}`, lunch: true });
        t = le;
      } else if (i < opt.count) {
        t = addMin(t, opt.brk);
      }
    }
    return { rows, end: t };
  }
  function timetableOptions(preset, data) {
    const d = data || {};
    if (preset === "r5") return { lesson: 40, brk: 10, lunch: 50, count: Number(d.count) || 4, lunchAfter: 4, start: "09:00" };
    if (preset === "r10") return { lesson: 35, brk: 10, lunch: 45, count: Number(d.count) || 4, lunchAfter: 4, start: "09:00" };
    if (preset === "custom") return {
      lesson: Number(d.lesson) || 40,
      brk: d.brk == null || d.brk === "" ? 10 : Number(d.brk),
      lunch: Number(d.lunch) || 50,
      count: Number(d.count) || 6,
      lunchAfter: Number(d.lunchAfter) || 4,
      start: d.start || "09:00",
    };
    return { lesson: 45, brk: 10, lunch: 60, count: Number(d.count) || 7, lunchAfter: 4, start: "09:00" };
  }
  function timetableFor(preset, data) {
    if (preset === "none") return { rows: [], end: "" };
    return buildTimetable(timetableOptions(preset, data));
  }

  /* ── 공지 첨부 서식: 입력 폼 ────────────────────────── */
  const FF = (name) => {
    const el = document.querySelector('#nfFormFields [data-ff="' + name + '"]');
    return el ? String(el.value || "").trim() : "";
  };
  const ffVal = (name, fallback) => { const v = FF(name); return v === "" ? (fallback == null ? "" : fallback) : v; };

  function presetSelect(id, cur) {
    return `<select data-ff="${id}">` + PRESETS.map(([v, l]) => `<option value="${v}" ${cur === v ? "selected" : ""}>${l}</option>`).join("") + `</select>`;
  }

  function formFieldsHTML(type, form) {
    const d = (form && form.data) || {};
    if (type === "shortday") {
      const preset = d.preset || "r5";
      const rows = ttRowsFor("shortday", d);
      return `
      <div class="grid2">
        <label>시정 <select data-ff="preset">${PRESETS.map(([v, l]) => `<option value="${v}" ${preset === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label>수업 교시 수 <input type="number" data-ff="count" min="2" max="8" value="${d.count || 4}"></label>
      </div>
      <div class="grid2">
        <label>첫날 <input type="date" data-ff="from" value="${d.from || todayISO()}"></label>
        <label>마지막 날 <input type="date" data-ff="to" value="${d.to || ""}"></label>
      </div>
      <label>사유·행사명 <input type="text" data-ff="reason" maxlength="40" value="${esc(d.reason || "")}" placeholder="예) 2학기 기말고사"></label>
      <div class="ff-custom" ${preset === "custom" ? "" : "hidden"}>
        <div class="grid3">
          <label>시작 시각 <input type="time" data-ff="start" value="${d.start || "09:00"}"></label>
          <label>1교시(분) <input type="number" data-ff="lesson" min="20" max="60" value="${d.lesson || 40}"></label>
          <label>쉬는 시간(분) <input type="number" data-ff="brk" min="0" max="30" value="${d.brk == null ? 10 : d.brk}"></label>
        </div>
        <div class="grid2">
          <label>점심(분) <input type="number" data-ff="lunch" min="0" max="90" value="${d.lunch || 50}"></label>
          <label>점심 위치 <select data-ff="lunchAfter">${[2, 3, 4, 5].map((n) => `<option value="${n}" ${Number(d.lunchAfter || 4) === n ? "selected" : ""}>${n}교시 후</option>`).join("")}</select></label>
        </div>
      </div>
      ${ttEditorHTML("shortday", rows, preset === "custom")}
      <label>안내 문구 <input type="text" data-ff="note" maxlength="90" value="${esc(d.note || "")}" placeholder="예) 급식 12:00부터, 방과후 13:30 시작"></label>`;
    }
    if (type === "exam") {
      const preset = d.preset || "custom";
      const rows = ttRowsFor("exam", d);
      const labels = rows.filter((r) => r.k === "exam").map((r, i) => r.name || (i + 1) + "교시");
      const days = [0, 1, 2].map((i) => {
        const day = (d.days || [])[i] || {};
        return { date: day.date || "", subjects: (day.subjects || []).slice() };
      });
      return `
      <div class="grid2">
        <label>시험명 <input type="text" data-ff="name" maxlength="40" value="${esc(d.name || "2학기 기말고사")}" placeholder="예) 2학기 기말고사"></label>
        <label>시정 <select data-ff="preset">${PRESETS.filter((p) => p[0] !== "none").map(([v, l]) => `<option value="${v}" ${preset === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      </div>
      ${ttEditorHTML("exam", rows, preset === "custom")}
      <div class="ff-days-wrap">
        <div class="ff-days" data-ff-days>${daysHTML(days, labels)}</div>
        <p class="hint" data-ff-dayshint>${daysHint(Math.max(1, labels.length))}</p>
      </div>
      <label>유의사항 <input type="text" data-ff="note" maxlength="90" value="${esc(d.note || "")}" placeholder="예) 시험 시작 10분 전 입실, 전자기기 소지 금지"></label>`;
    }
    if (type === "event") {
      const preset = d.preset || "custom";
      const rows = ttRowsFor("event", d);
      const roles = (d.roles || []).map((r) => [r.role, r.who, r.where].filter(Boolean).join(", ")).join("\n");
      return `
      <div class="grid2">
        <label>행사명 <input type="text" data-ff="name" maxlength="40" value="${esc(d.name || "")}" placeholder="예) 주례 축제"></label>
        <label>날짜 <input type="date" data-ff="date" value="${d.date || todayISO()}"></label>
      </div>
      <div class="grid2">
        <label>장소 <input type="text" data-ff="place" maxlength="30" value="${esc(d.place || "")}" placeholder="예) 강당 · 운동장"></label>
        <label>대상 <input type="text" data-ff="target" maxlength="24" value="${esc(d.target || "전교생")}" placeholder="예) 전교생"></label>
      </div>
      <label>시정 <select data-ff="preset">${PRESETS.map(([v, l]) => `<option value="${v}" ${preset === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      ${ttEditorHTML("event", rows, preset === "custom")}
      <label>역할 · 동선 <span class="hint">(한 줄에 “역할, 담당, 위치” — 예: 무대·음향, 학교문화부, 강당 무대)</span>
        <textarea data-ff="roles" rows="4" maxlength="400" placeholder="총괄, 교무기획부장, 중앙 통제실(방송실)&#10;안전·질서, 생활지도부, 운동장 입구 · 계단">${esc(roles)}</textarea>
      </label>
      <label>안내 문구 <input type="text" data-ff="note" maxlength="90" value="${esc(d.note || "")}" placeholder="예) 우천 시 강당 프로그램만 운영"></label>`;
    }
    return "";
  }

  /* 행·행사 일정의 "A4 1장에 들어가는지" 안내 — 실제 인쇄 결과는 PDF로 검증 */
  function renderFormPreview() {
    const box = $("#nfFormFields [data-ff-fit]");
    if (!box) return;
    const root = $("#nfFormFields [data-tteditor]");
    const rows = readTT(root);
    if (!rows) { box.innerHTML = ""; return; }
    const info = fitInfo(rows, root ? root.dataset.ttType : "");
    box.innerHTML = info.html;
    box.className = info.cls;
  }

  function readFormData(type, loose) {
    if (!type) return null;
    if (type === "shortday") {
      const preset = ffVal("preset", "r5");
      const data = {
        preset: preset,
        count: Number(ffVal("count", 4)) || 4,
        from: FF("from") || todayISO(),
        to: FF("to") || FF("from") || todayISO(),
        reason: FF("reason"),
        note: FF("note"),
        start: ffVal("start", "09:00"),
        lesson: Number(ffVal("lesson", 40)) || 40,
        brk: Number(ffVal("brk", 10)),
        lunch: Number(ffVal("lunch", 50)) || 50,
        lunchAfter: Number(ffVal("lunchAfter", 4)) || 4,
      };
      const rows = readTT();
      if (rows && rows.length) data.tt = rows;
      if (!loose && !data.from) return { error: "단축수업 첫날을 골라 주세요." };
      if (data.to && data.to < data.from) return { error: "마지막 날이 첫날보다 빠릅니다." };
      return { kind: "shortday", data: data };
    }
    if (type === "exam") {
      const rows = readTT() || ttRowsFor("exam", null);
      const days = readDays();
      const kept = days.filter((dd) => dd.date && dd.subjects.some(Boolean));
      const data = {
        name: ffVal("name", "정기고사"),
        preset: ffVal("preset", "custom"),
        tt: rows,
        days: kept.length ? kept : days,
        note: FF("note"),
      };
      if (!loose && !kept.length) return { error: "1일차 날짜와 과목을 먼저 넣어 주세요." };
      return { kind: "exam", data: data };
    }
    if (type === "event") {
      const roles = parseLine(FF("roles")).map((line) => {
        const parts = line.split(/[,|\t]/).map((s) => s.trim());
        return { role: parts[0] || "", who: parts[1] || "", where: parts[2] || "" };
      }).filter((r) => r.role);
      const data = {
        name: ffVal("name", "교내 행사"),
        date: FF("date") || todayISO(),
        place: FF("place"),
        target: FF("target"),
        preset: ffVal("preset", "custom"),
        roles: roles,
        note: FF("note"),
      };
      const rows = readTT();
      if (rows && rows.length) data.tt = rows;
      if (!loose && !FF("name")) return { error: "행사명을 적어 주세요." };
      return { kind: "event", data: data };
    }
    return null;
  }

  /* ── A4 포스터 렌더 ─────────────────────────────────── */
  const SCHOOL = () => (window.JURYEE_NOTICES_API ? window.JURYEE_NOTICES_API.schoolName() : "주례중학교");
  const yearLabel = () => {
    try { return (JSON.parse(localStorage.getItem("jurye.settings.v1") || "{}").year || 2026) + "학년도"; } catch (e) { return "2026학년도"; }
  };

  function page(inner, footDept, opts) {
    const o = opts || {};
    const cls = "pg " + (posterStyle() === "modern" ? "v-md" : "v-cl") + (o.fill ? " is-fill" : "");
    /* 표는 둥근 테두리 박스(.pg-tblbox)로 감싼다 — 2안 모던 네이비의 카드형 표, 1안은 그대로 괘선 표 */
    const body = String(inner).replace(/<table class="pg-table([^"]*)">([\s\S]*?)<\/table>/g,
      (m, c, rest) => `<div class="pg-tblbox"><table class="pg-table${c}">${rest}</table></div>`);
    return `<div class="${cls}">
      <div class="pg-head">
        <div class="pg-school">${esc(SCHOOL())}</div>
        <div class="pg-year">${esc(yearLabel())}</div>
      </div>
      <div class="pg-bodywrap">${body}</div>
      <div class="pg-foot">
        <span>${esc(footDept || "교무기획부")}</span>
        <span>출력 ${esc(todayISO())}</span>
      </div>
    </div>`;
  }

  /* A4 1장(190×277mm) 맞춤 — 바깥 여백은 스타일별로 mm 고정하고,
   * 표 행 여백(--tp) → 섹션 간격(--gp) 순서로만 늘려 리듬을 맞춥니다.
   * 그래도 남는 세로는 아래(꼬리말 위)에 그대로 두어 여백이 사라지지 않습니다.
   * 넘칠 때는 --tp → 글자 배율(--tfs) 순서로 줄여 '꼭 1장'을 보장합니다. */
  const PG_MM = 96 / 25.4;            /* 1mm = 3.7795px */
  const PG_H_MM = 277;                /* 인쇄 여백 10mm 안쪽 높이 */
  const PG_GAP_MM = 15;               /* 하단 안내 ↔ 꼬리말 목표 여백 */

  function fitHost() {
    let host = document.getElementById("pgFitHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "pgFitHost";
      host.setAttribute("aria-hidden", "true");
      host.style.cssText = "position:fixed;left:-6000px;top:0;width:190mm;pointer-events:none;opacity:0;z-index:-1";
      document.body.appendChild(host);
    }
    return host;
  }

  /** 포스터 HTML을 A4 1장에 맞춘 HTML로 돌려준다 (--tp · --gp · --tfs만 조정) */
  function fitPoster(html) {
    if (!html) return html;
    const host = fitHost();
    host.innerHTML = html;
    const pg = host.querySelector(".pg");
    if (!pg) { host.innerHTML = ""; return html; }
    const modern = pg.classList.contains("v-md");
    const baseTp = modern ? 3.4 : 3.9;     /* 표 행 여백 기본(mm) */
    const capTp = modern ? 6.1 : 6.6;      /* 행이 홀로 늘어나 보이지 않는 상한 */
    const rows = Math.max(1, pg.querySelectorAll("tbody tr").length);
    const target = PG_H_MM - PG_GAP_MM;    /* 꼬리말 위 15mm는 비워 둔다 */
    let tp = baseTp, gp = 0, tfs = 1;
    const scale = () => Math.max(0.92, Math.min(1.18, 1 + (tp - baseTp) * 0.085));
    const apply = () => {
      pg.style.setProperty("--tp", tp.toFixed(2) + "mm");
      pg.style.setProperty("--gp", gp.toFixed(2) + "mm");
      pg.style.setProperty("--tfs", String(Math.round(tfs * 1000) / 1000));
    };
    const hmm = () => pg.getBoundingClientRect().height / PG_MM;
    /* ① 행 여백 70% + 섹션 간격 30%로 목표 높이에 맞춘다 */
    for (let i = 0; i < 5; i++) {
      tfs = scale();
      apply();
      const diff = target - hmm();
      if (Math.abs(diff) < 1) break;
      const tpNew = Math.min(capTp, Math.max(2.4, tp + (diff * 0.7) / (2 * rows)));
      const rest = diff - (tpNew - tp) * 2 * rows;
      tp = tpNew;
      gp = Math.max(0, Math.min(5.5, gp + rest / 4));
    }
    tfs = scale();
    apply();
    /* ② 행이 아주 많은 서식 — 넘치면 행 여백 → 글자 순서로 줄여 1장을 보장 */
    for (let k = 0; k < 30 && hmm() > PG_H_MM - 2; k++) {
      if (tp > 2.2) tp = Math.max(2.2, tp - 0.15);
      else if (tfs > 0.72) tfs = Math.max(0.72, tfs - 0.02);
      else { gp = 0; }
      apply();
      if (tp <= 2.2 && tfs <= 0.72) break;
    }
    const out = pg.outerHTML;
    host.innerHTML = "";
    return out;
  }

  /* ── 스타일 전환 (1안 공문 클래식 / 2안 모던 네이비) ── */
  function posterStyle() { return state.posterStyle === "modern" ? "modern" : "classic"; }

  function paintPosterStyle() {
    $$("[data-pstyle]").forEach((b) => {
      const on = b.dataset.pstyle === posterStyle();
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const hint = $("#posterStyleHint");
    if (hint) hint.textContent = posterStyle() === "modern"
      ? "2안 모던 네이비 — 네이비 바 · 둥근 카드 · 지브라 표"
      : "1안 공문 클래식 — 제목 굵게 · 괘선 중심 · 여백 넉넉";
  }

  function setPosterStyle(st) {
    if (st !== "modern" && st !== "classic") return;
    if (posterStyle() === st) return;
    state.posterStyle = st;
    paintPoster();
  }

  function ttStrip(parts) {
    const list = parts.filter((p) => p && p[1]);
    if (!list.length) return "";
    return `<div class="pg-strip">${list.map((p) => `<span><i>${esc(p[0])}</i><b>${esc(p[1])}</b></span>`).join("")}</div>`;
  }

  function rangeLabel(from, to) {
    if (!from) return "";
    const f = parseISO(from);
    const t = parseISO(to || from);
    if (iso(f) === iso(t)) return `${f.getFullYear()}.${pad(f.getMonth() + 1)}.${pad(f.getDate())}(${WD[f.getDay()]})`;
    if (f.getMonth() === t.getMonth()) return `${f.getFullYear()}.${pad(f.getMonth() + 1)}.${pad(f.getDate())}(${WD[f.getDay()]}) ~ ${pad(t.getDate())}(${WD[t.getDay()]})`;
    return `${f.getFullYear()}.${pad(f.getMonth() + 1)}.${pad(f.getDate())}(${WD[f.getDay()]}) ~ ${pad(t.getMonth() + 1)}.${pad(t.getDate())}(${WD[t.getDay()]})`;
  }

  /* ① 단축수업 시정표 — 행 단위 타임테이블 (교시 | 시각 | 비고) */
  function posterShortday(form, footDept) {
    const d = form.data;
    const rows = ttRowsFor("shortday", d);
    const lessons = rows.filter((r) => isExamLike(r.k));
    const lunch = rows.filter((r) => r.k === "break" && /점심/.test(r.name)).pop();
    const last = rows[rows.length - 1] || {};
    const hasNote = rows.some((r) => r.note && r.note !== "점심시간");
    const bodyRows = rows.map((r) => {
      const cls = (TT_KIND[r.k] || {}).cls || "";
      const note = r.note || (/점심/.test(r.name) ? "점심시간" : isExamLike(r.k) && r === lessons[lessons.length - 1] ? "수업 종료" : "");
      return `<tr class="${cls}">
          <td class="tt-n">${esc(r.name)}</td>
          <td class="tt-t">${esc(r.time)}</td>
          ${hasNote ? `<td class="rspan note">${esc(note)}</td>` : ""}
        </tr>`;
    }).join("");
    const inner = `
      <div class="pg-kicker">시정 변경 안내</div>
      <h1 class="pg-title">단축수업 시정표</h1>
      <div class="pg-sub">${esc(rangeLabel(d.from, d.to))}${d.reason ? " · " + esc(d.reason) : ""}</div>
      ${rows.length ? ttStrip([
        ["수업 시정", presetLabel(d.preset).replace(/\s*\(.*\)/, "")],
        ["수업 교시", lessons.length ? lessons.length + "교시" : ""],
        ["점심", lunch ? lunch.time : ""],
        ["하교", rows.length ? timeEnd(last.time) : ""],
      ]) : ""}
      ${rows.length ? `<div class="pg-main">
        <table class="pg-table pg-tt tt-short${hasNote ? " has-note" : ""}">
          <thead><tr><th class="w-tt">교시</th><th class="w-time">시각</th>${hasNote ? "<th class=\"w-note\">비고</th>" : ""}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>` : `<div class="pg-main"><div class="pg-emph">시정 없이 안내 문구만 인쇄합니다.</div></div>`}
      ${d.note ? `<div class="pg-note"><b>안내</b><span class="nt">${esc(d.note)}</span></div>` : ""}`;
    return page(inner, footDept, { fill: !!rows.length });
  }

  /* ② 정기고사 일정·과목표 — 행 단위 타임테이블 + 1~3일차 과목 */
  function posterExam(form, footDept) {
    const d = form.data;
    const rows = ttRowsFor("exam", d);
    const days = (d.days && d.days.length ? d.days : [{ date: "", subjects: [] }]).slice(0, 3);
    const examRows = rows.filter((r) => r.k === "exam");
    const realDays = days.filter((x) => x.date);
    const head = `<tr><th class="w-tt">구분</th><th class="w-time">시각</th>${days.map((day, i) => `<th>${esc(day.date ? mdw(day.date) : (i + 1) + "일차")}</th>`).join("")}</tr>`;
    let ei = -1;
    const bodyRows = rows.map((r) => {
      const isEx = r.k === "exam";
      if (isEx) ei++;
      const cls = (TT_KIND[r.k] || {}).cls || "";
      const cells = isEx
        ? days.map((day) => `<td class="subj">${esc((day.subjects || [])[ei] || "")}</td>`).join("")
        : `<td class="rspan" colspan="${days.length}">${esc(r.note || "")}</td>`;
      return `<tr class="${cls}"><td class="tt-n">${esc(r.name)}</td><td class="tt-t">${esc(r.time)}</td>${cells}</tr>`;
    }).join("");
    const first = rows[0] || {};
    const last = rows[rows.length - 1] || {};
    const inner = `
      <div class="pg-kicker">학사 일정 안내</div>
      <h1 class="pg-title">${esc(d.name || "정기고사")} 일정·과목표</h1>
      <div class="pg-sub">${realDays.length ? realDays.map((day) => esc(mdw(day.date))).join(" · ") : "시험 일정"}${d.preset && d.preset !== "custom" ? " · " + esc(presetLabel(d.preset)) : ""}</div>
      ${ttStrip([
        ["시험일", (realDays.length || days.length) + "일"],
        ["시험 교시", examRows.length ? examRows.length + "교시" : ""],
        ["입실", timeStart(first.time)],
        ["종료", timeEnd(last.time)],
      ])}
      <div class="pg-main">
        <table class="pg-table pg-tt tt-exam">
          <thead>${head}</thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      <div class="pg-note"><b>유의</b><span class="nt">${esc(d.note || "시험 시작 10분 전까지 입실하고, 교과서·전자기기는 가방에 넣어 둡니다.")}</span></div>`;
    return page(inner, footDept, { fill: true });
  }

  /* ③ 교내 행사 당일 운영표 — 행 단위 타임테이블 + 역할·동선 */
  function posterEvent(form, footDept) {
    const d = form.data;
    const rows = ttRowsFor("event", d);
    const first = rows[0] || {};
    const last = rows[rows.length - 1] || {};
    const ttBody = rows.map((r) => `<tr class="${(TT_KIND[r.k] || {}).cls || ""}">
        <td class="tt-n">${esc(r.name)}</td>
        <td class="tt-t">${esc(r.time)}</td>
        <td class="rspan">${esc(r.note || "")}</td>
      </tr>`).join("");
    const roleRows = (d.roles || []).map((r) => `<tr><td class="tt-n">${esc(r.role)}</td><td class="rspan">${esc(r.who)}</td><td class="rspan">${esc(r.where)}</td></tr>`).join("");
    const inner = `
      <div class="pg-kicker">행사 운영 안내</div>
      <h1 class="pg-title">${esc(d.name || "교내 행사")} 당일 운영표</h1>
      <div class="pg-sub">${esc(rangeLabel(d.date, d.date))}${d.place ? " · " + esc(d.place) : ""}${d.target ? " · " + esc(d.target) : ""}</div>
      ${ttStrip([
        ["시작", timeStart(first.time)],
        ["종료", timeEnd(last.time)],
        ["프로그램", String(rows.filter((r) => r.k === "prog").length || "")],
        ["역할", String((d.roles || []).length || "")],
      ])}
      <div class="pg-main">
        ${rows.length ? `<table class="pg-table pg-tt tt-event">
          <thead><tr><th class="w-tt">구분</th><th class="w-time">시각</th><th>내용 · 비고</th></tr></thead>
          <tbody>${ttBody}</tbody>
        </table>` : ""}
        ${roleRows ? `<table class="pg-table pg-roles">
          <thead><tr><th class="w-role">역할</th><th class="w-who">담당</th><th>위치 · 동선</th></tr></thead>
          <tbody>${roleRows}</tbody>
        </table>` : ""}
      </div>
      ${d.note ? `<div class="pg-note"><b>안내</b><span class="nt">${esc(d.note)}</span></div>` : ""}`;
    return page(inner, footDept, { fill: true });
  }

  /* ④ 일반 공지 1장 포스터 */
  function posterNotice(n, footDept) {
    const paras = String(n.body || "").split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
    const inner = `
      <div class="pg-kicker">${esc(n.category || "공지")}${n.urgent ? " · 긴급" : ""}</div>
      <div class="pg-cat">${esc(n.category || "공지")}${n.urgent ? " · 긴급" : ""}</div>
      <h1 class="pg-title">${esc(n.title)}</h1>
      <div class="pg-sub">${esc(mdw(n.date))}${n.dept && String(n.author || "").indexOf(n.dept) < 0 ? " · " + esc(n.dept) : ""}${n.author ? " · " + esc(n.author) : ""}</div>
      <div class="pg-body">${paras}</div>
      <div class="pg-note is-line"><b>문의</b><span class="nt">자세한 내용은 교무실(${esc(n.dept || "교무기획부")})로 문의해 주세요.</span></div>`;
    return page(inner, footDept || n.dept || "교무기획부");
  }

  function formPoster(form, footDept) {
    if (!form || !form.kind) return "";
    if (form.kind === "shortday") return posterShortday(form, footDept);
    if (form.kind === "exam") return posterExam(form, footDept);
    if (form.kind === "event") return posterEvent(form, footDept);
    return "";
  }

  function openNoticePoster(n, mode) {
    const hasForm = !!(n.form && n.form.kind);
    const build = () => (mode === "form" && hasForm ? formPoster(n.form, n.dept) : posterNotice(n, n.dept));
    openPoster(build, {
      title: mode === "form" && hasForm ? "🖨️ 완성본 A4 인쇄 미리보기" : "🖨️ 1장 포스터 인쇄 미리보기",
      hint: mode === "form" && hasForm
        ? "공지 + 첨부 서식까지 채운 완성본입니다. 웹 UI 없이 이 한 장만 인쇄/PDF 저장됩니다."
        : "공지 내용을 교실 게시용 A4 한 장으로 정리했습니다. [인쇄 / PDF 저장]을 누르세요.",
    });
  }

  /** 포스터 모달 열기 — build는 '지금 스타일로 다시 그리는 함수' (스타일 전환에 그대로 재사용) */
  function openPoster(build, opts) {
    const fn = typeof build === "function" ? build : function () { return build; };
    if (!fn()) { toast("인쇄할 내용이 없습니다."); return; }
    state.posterBuild = fn;
    state.posterStyle = "classic";      /* 열 때마다 기본 = 1안 공문 클래식 */
    $("#posterTitle").textContent = (opts && opts.title) || "🖨️ A4 1장 인쇄 미리보기";
    $("#posterHint").textContent = (opts && opts.hint) || "웹 UI 없이 A4 한 장으로만 인쇄됩니다.";
    $("#modalPoster").hidden = false;
    paintPosterStyle();
    paintPoster();
  }

  /** 지금 스타일로 포스터를 다시 그려 미리보기에 바로 반영한다 */
  function paintPoster() {
    const prev = $("#posterPreview");
    if (!prev || !state.posterBuild) return;
    paintPosterStyle();
    const html = state.posterBuild();
    state.posterSrc = html;
    state.posterHTML = fitPoster(html);
    prev.innerHTML = state.posterHTML;
    fitPreview();
    /* 웹폰트가 준비된 뒤 높이가 조금 달라지므로 한 번 더 A4 1장에 맞춘다 */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (state.posterSrc !== html) return;
        const fitted = fitPoster(html);
        if (fitted === state.posterHTML) return;
        state.posterHTML = fitted;
        prev.innerHTML = fitted;
        fitPreview();
      }).catch(() => {});
    }
  }

  function fitPreview() {
    const scroll = $(".poster-scroll");
    const prev = $("#posterPreview");
    const scaler = $("#posterScaler");
    if (!scroll || !prev || !scaler) return;
    const availW = Math.max(220, scroll.clientWidth - 20);
    const availH = Math.max(260, (scroll.clientHeight || Math.round(window.innerHeight * 0.6)) - 20);
    const s = Math.min(1, availW / 718, availH / 1047);
    prev.style.transform = `scale(${s})`;
    scaler.style.height = Math.round(1047 * s) + "px";
    scaler.style.width = Math.round(718 * s) + "px";
    scaler.style.margin = "0 auto";
  }

  function printPoster() {
    const area = $("#printArea");
    if (!area || !state.posterBuild) return;
    area.className = "print-area poster";
    area.innerHTML = fitPoster(state.posterBuild());
    document.body.classList.add("poster-mode");
    const clear = () => document.body.classList.remove("poster-mode");
    window.removeEventListener("afterprint", clear);
    window.addEventListener("afterprint", clear);
    setTimeout(() => {
      window.print();
      setTimeout(clear, 1500);
    }, 60);
  }

  /* ── 상시 서식 2종 ──────────────────────────────────── */
  /* 2025. 3. 19. 교감 교원복무 연수자료 기준 — 복무별 결재라인 */
  const LEAVE_ROWS = [
    ["외출 · 조퇴 · 지각", "교무 → 교감", "“병원 진료로 6교시 후 조퇴합니다.”", "사유 발생 <b>전</b> 상신 → 결재 완료 확인 후 실시 · 정시 출근이 어려우면 교무 또는 교감에게 사전 연락(출근하면 지각, 미출근은 결근)"],
    ["근무지내 출장", "교무 → 교감", "“○○교육청 회의 참석(관내)”", "사유 발생 전 상신 · 출장명령에 적힌 사유를 그대로 기재"],
    ["관외출장", "교무 → 행정실장(협조) → 교감 → 교장", "“○○ 연수 참석(관외)”", "여비 지급 유무와 무관하게 같은 결재선 · 복귀 후 <b>출장 복명서</b> 필수 — K에듀파인 → 메모관리 → 메모작성 → 출장보고서(①목적 ②내용 순, 결재 교무·행정실장·교감·교장)"],
    ["연가 · 공가", "교무 → 교감 → 교장", "“개인 사유로 연가를 신청합니다.” / “예비군 훈련 참석으로 공가를 신청합니다.”", "연가 잔여일수 확인 · 수업 결손은 보강·보결 정리 / 공가는 훈련·소집 등 법정 증빙 첨부"],
    ["병가", "교무 → 교감 → 교장", "“질병(독감 등)으로 병가를 신청합니다.”", "<b>연속 7일 이상</b>이거나 <b>연간 누계 6일</b>을 넘으면 의료법상 <b>진단서</b> 제출(의사 소견서 불가)"],
    ["특별휴가 · 41조 연수<br>자녀돌봄휴가 · 육아시간", "교무 → 교감 → 교장", "“경조사(자녀 결혼)로 특별휴가를 신청합니다.”", "경조사는 발생일을 포함해 전후 연속(토요일·공휴일 미산입) · 육아시간·41조 연수는 증빙과 자체기준 확인"],
  ];

  function posterLeaveGuide(footDept) {
    const inner = `
      <div class="pg-kicker">상시 서식 · 복무</div>
      <h1 class="pg-title">나이스 복무 상신 1장 가이드</h1>
      <div class="pg-sub">연가 · 병가 · 공가 · 특별휴가 · 조퇴 · 외출 · 출장 — 결재라인과 사유 예시</div>
      <table class="pg-table pg-leave">
        <thead><tr><th class="w-role">복무</th><th class="w-line">결재라인</th><th class="w-say">사유(예시)</th><th>유의사항</th></tr></thead>
        <tbody>${LEAVE_ROWS.map((r) => `<tr><td class="tt-n${r[0].length > 20 ? " is-long" : ""}">${r[0]}</td><td class="small tt-line">${r[1]}</td><td class="small">${esc(r[2])}</td><td class="small">${r[3]}</td></tr>`).join("")}</tbody>
      </table>
      <div class="pg-note tight"><b>그 외 결재라인</b><span class="nt">개인초과근무 <b>교감 → 교장</b>(반드시 사전 상신) · 원격업무(EVPN) <b>교장</b> 결재만(교무·실장·교감 제외) · 온라인 자료집계 <b>담당부장 → 교감</b></span></div>
      <div class="pg-note tight"><b>공통</b><span class="nt">사유 발생 <b>전</b> 상신 → 결재 완료 후 실시 · 사유는 “무엇 때문에”가 보이게 · 결재 후 <b>승인 상태</b> 확인</span></div>
      <div class="pg-note warn tight"><b>참고</b><span class="nt">※ 학교별 전결규정에 따라 일부 달라질 수 있으니 부임 후 최종 확인하세요.</span></div>
      <div class="pg-line">교무기획부 · 내선( ____ )</div>`;
    return page(inner, footDept);
  }

  const EXT_ROWS = [
    ["교무실 (교무기획부)", "본관 2층", "교무·일과·복무·보결"],
    ["행정실", "본관 1층", "예산·시설·물품·연금"],
    ["교장실", "본관 2층", "의전·문서 접수"],
    ["교감실", "본관 2층", "학사·결재"],
    ["보건실", "본관 2층", "보건·건강·응급"],
    ["상담실 (Wee)", "본관 2층", "진로·상담"],
    ["방송실", "본관 3층", "방송·音향"],
    ["도서관", "본관 3층", "도서·독서교육"],
    ["급식실", "급식동 1층", "급식·식생활"],
    ["체육관 · 강당", "별관 1층", "체육·행사"],
    ["당직실", "본관 1층", "야간·휴일 당직"],
  ];

  function posterMapGuide(footDept) {
    const ext = state.slots.ext || {};
    const inner = `
      <div class="pg-kicker">상시 서식 · 안내</div>
      <h1 class="pg-title">학교 배치도 · 공용 내선번호표</h1>
      <div class="pg-sub">공용 번호만 표기합니다 · 개인 휴대폰 번호·학생 명렬표는 넣지 않습니다</div>
      <table class="pg-table">
        <thead><tr><th class="w-role">장소</th><th class="w-who">위치</th><th>용도</th><th class="w-ext">내선</th></tr></thead>
        <tbody>${EXT_ROWS.map((r) => {
          const v = String(ext[r[0]] || "").trim();
          return `<tr><td class="tt-n">${esc(r[0])}</td><td class="small">${esc(r[1])}</td><td class="small">${esc(r[2])}</td><td class="tt-t">${v ? esc(v) : "—"}</td></tr>`;
        }).join("")}</tbody>
      </table>
      <div class="pg-note"><b>배치도 원본</b><span class="nt">내부 구글 드라이브 링크로만 공유합니다. ${state.slots.links && state.slots.links.drawing ? "대시보드 [서식함]에서 열 수 있습니다." : "(링크는 교무부장이 서식함에서 등록)"}</span></div>
      <div class="pg-line">교무기획부 · 내선( ____ )</div>`;
    return page(inner, footDept);
  }

  /* 서식함 미리보기용 예시 */
  const SAMPLES = {
    shortday: {
      kind: "shortday",
      data: { preset: "r5", count: 4, from: "2026-12-16", to: "2026-12-18", reason: "2학기 기말고사", note: "급식은 12:00부터 정상 운영하고, 방과후학교는 13:30에 시작합니다." },
    },
    exam: {
      kind: "exam",
      data: {
        name: "2학기 기말고사", preset: "custom", tt: [{ k: "ready", name: "입실", time: "08:45까지", note: "08:45까지 착석" }, { k: "ready", name: "OMR 배부·사전안내", time: "08:50~09:00", note: "" }, { k: "exam", name: "1교시", time: "09:00~09:45", note: "" }, { k: "break", name: "휴식", time: "09:45~10:00", note: "" }, { k: "exam", name: "2교시", time: "10:00~10:45", note: "" }, { k: "break", name: "휴식", time: "10:45~11:00", note: "" }, { k: "exam", name: "3교시", time: "11:00~11:45", note: "" }],
        days: [
          { date: "2026-12-16", subjects: ["국어", "수학", "영어"] },
          { date: "2026-12-17", subjects: ["과학", "사회", "역사"] },
          { date: "2026-12-18", subjects: ["도덕", "기술·가정", "체육"] },
        ],
        note: "시험 시작 10분 전 입실, 전자기기는 가방에 넣어 둡니다.",
      },
    },
    event: {
      kind: "event",
      data: {
        name: "주례 축제", date: "2026-12-22", place: "강당 · 운동장", target: "전교생", preset: "custom",
        tt: [
          { k: "ready", name: "등교·입장", time: "08:50~09:10", note: "학년별 대기" },
          { k: "prog", name: "개회식", time: "09:10~09:40", note: "강당" },
          { k: "prog", name: "1부 체험마당", time: "09:40~11:20", note: "학년별 순환" },
          { k: "break", name: "점심", time: "11:20~12:10", note: "" },
          { k: "prog", name: "2부 공연", time: "12:10~14:00", note: "강당" },
          { k: "etc", name: "정리·하교", time: "14:00~14:30", note: "" },
        ],
        roles: [
          { role: "총괄", who: "교무기획부장", where: "중앙 통제실(방송실)" },
          { role: "무대·음향", who: "학교문화부", where: "강당 무대" },
          { role: "안전·질서", who: "생활지도부", where: "운동장 입구 · 계단" },
          { role: "의료·응급", who: "보건교사", where: "보건실 · 강당 뒤 대기" },
        ],
        note: "우천 시 강당 프로그램만 운영하고, 학년별 관람 시간을 지켜 주세요.",
      },
    },
  };

  /* ── 서식함 뷰 ──────────────────────────────────────── */
  function renderForms() {
    const host = $("#formsView");
    if (!host) return;
    const w = canWrite();
    const ext = state.slots.ext || {};
    const links = state.slots.links || {};
    host.innerHTML = `
      <div class="fm-hero">
        <div>
          <div class="fm-kicker">교무기획부 스마트 서식함</div>
          <h2>🖨️ 공지에 서식을 붙이면, 카드에서 바로 <b>완성본 A4</b>로 인쇄됩니다</h2>
          <p>웹 화면 없이 교실 게시용 한 장만 나옵니다. 인쇄 창에서 <b>PDF로 저장</b>을 고르면 파일로도 남습니다.${w ? "" : " (지금은 읽기 전용 — 미리보기·인쇄만 됩니다)"}</p>
        </div>
        <div class="fm-hero-acts">
          <button class="btn btn-soft" id="fmPrintLeave">🖨️ 복무 가이드 인쇄</button>
          <button class="btn btn-soft" id="fmPrintMap">🖨️ 내선번호표 인쇄</button>
        </div>
      </div>

      <section class="fm-sec">
        <h3>① 공지 연동 서식 3종 <span class="cnt">공지 작성 → 첨부 서식 선택</span></h3>
        <div class="fm-grid">
          ${Object.keys(FORM_KINDS).map((kind) => `
            <article class="fm-card">
              <div class="fm-ic">${FORM_KINDS[kind].icon}</div>
              <h4>${esc(FORM_KINDS[kind].name)}</h4>
              <p>${esc(FORM_KINDS[kind].desc)}</p>
              <div class="fm-acts">
                <button class="btn btn-ghost btn-xs" data-fm-sample="${kind}">👁 예시 미리보기</button>
                ${w ? `<button class="btn btn-primary btn-xs" data-fm-new="${kind}">＋ 이 서식으로 공지</button>` : ""}
              </div>
            </article>`).join("")}
        </div>
      </section>

      <section class="fm-sec">
        <h3>② 상시 서식 2종 <span class="cnt">언제든 A4 1장 인쇄</span></h3>
        <div class="fm-grid two">
          <article class="fm-card">
            <div class="fm-ic">🧾</div>
            <h4>나이스 복무 상신 1장 가이드</h4>
            <p>연가·병가·공가·조퇴·외출·출장별 결재라인과 사유 예시, 유의사항을 한 장에.</p>
            <div class="fm-acts">
              <button class="btn btn-ghost btn-xs" data-fm-guide="leave">👁 미리보기</button>
              <button class="btn btn-primary btn-xs" data-fm-print="leave">🖨️ A4 1장 인쇄</button>
            </div>
          </article>
          <article class="fm-card">
            <div class="fm-ic">🗺️</div>
            <h4>학교 배치도 · 공용 내선번호표</h4>
            <p>교무실·행정실·보건실 등 <b>공용</b> 번호만. 개인 휴대폰·학생 명렬표는 넣지 않고, 배치도는 내부 드라이브 링크로 연결합니다.</p>
            <div class="fm-acts">
              <button class="btn btn-ghost btn-xs" data-fm-guide="map">👁 미리보기</button>
              <button class="btn btn-primary btn-xs" data-fm-print="map">🖨️ A4 1장 인쇄</button>
            </div>
            <div class="fm-links">
              <div class="fm-link-row">
                <span>🖼 배치도 원본</span>
                ${links.drawing ? `<a class="btn btn-soft btn-xs" href="${esc(links.drawing)}" target="_blank" rel="noopener">📁 드라이브 열기</a>` : `<span class="hint">링크 미등록</span>`}
                ${isLeader() ? `<button class="btn btn-ghost btn-xs" data-fm-link="drawing">${links.drawing ? "링크 변경" : "링크 등록"}</button>` : ""}
              </div>
              <div class="fm-link-row">
                <span>📞 내선번호표 원본</span>
                ${links.extension ? `<a class="btn btn-soft btn-xs" href="${esc(links.extension)}" target="_blank" rel="noopener">📁 드라이브 열기</a>` : `<span class="hint">링크 미등록</span>`}
                ${isLeader() ? `<button class="btn btn-ghost btn-xs" data-fm-link="extension">${links.extension ? "링크 변경" : "링크 등록"}</button>` : ""}
              </div>
            </div>
          </article>
        </div>
      </section>

      <section class="fm-sec">
        <h3>③ 공용 내선번호 <span class="cnt">교무부장이 채우면 포스터에 그대로 인쇄</span></h3>
        <div class="ext-grid">
          ${EXT_ROWS.map((r) => `
            <label class="ext-row">
              <span class="ext-place"><b>${esc(r[0])}</b><span>${esc(r[1])} · ${esc(r[2])}</span></span>
              ${isLeader()
                ? `<input type="text" inputmode="numeric" maxlength="8" data-ext="${esc(r[0])}" value="${esc(ext[r[0]] || "")}" placeholder="내선">`
                : `<span class="ext-val">${esc(ext[r[0]] || "—")}</span>`}
            </label>`).join("")}
        </div>
        ${isLeader() ? `<div class="row-btns"><button class="btn btn-primary btn-sm" id="btnExtSave">내선번호 저장</button><span class="hint" id="extMsg"></span></div>` : `<p class="hint">내선번호 입력·수정은 교무부장(?mode=leader)만 할 수 있습니다.</p>`}
      </section>`;
  }

  /* ── 설문 / 취합 뷰 ─────────────────────────────────── */
  function dueBadge(due) {
    if (!due) return `<span class="due-badge">마감 없음</span>`;
    const diff = Math.round((parseISO(due) - parseISO(todayISO())) / 86400000);
    if (diff < 0) return `<span class="due-badge is-over">마감 지남 (${md(due)})</span>`;
    if (diff === 0) return `<span class="due-badge is-today">오늘 마감 (${md(due)})</span>`;
    return `<span class="due-badge ${diff <= 2 ? "is-soon" : ""}">마감 ${mdw(due)} · D-${diff}</span>`;
  }

  function timeLabel(at) {
    const d = at ? new Date(at) : null;
    if (!d || isNaN(d)) return "";
    return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function surveyStats(s) {
    const roster = state.roster.slice();
    const resp = s.responses || {};
    const done = roster.filter((n) => resp[n] && resp[n].opt);
    const missing = roster.filter((n) => !(resp[n] && resp[n].opt));
    const extra = Object.keys(resp).filter((n) => roster.indexOf(n) < 0);
    const counts = {};
    (s.options || []).forEach((o) => { counts[o] = 0; });
    Object.keys(resp).forEach((n) => { const o = resp[n].opt; if (o) counts[o] = (counts[o] || 0) + 1; });
    const total = Math.max(1, done.length + extra.length);
    return { roster, resp, done, missing, extra, counts, total };
  }

  function surveyCard(s) {
    const st = surveyStats(s);
    const mine = st.resp[state.picked] || null;
    const pct = (o) => Math.round(((st.counts[o] || 0) / st.total) * 100);
    return `<article class="sv-card" data-sid="${esc(s.id)}">
      <div class="sv-top">
        <div class="sv-title-wrap">
          <b class="sv-title">${esc(s.title)}</b>
          <div class="sv-meta">${esc(s.author || "")}${s.note ? " · " + esc(s.note) : ""}</div>
        </div>
        <div class="sv-badges">
          ${dueBadge(s.due)}
          ${isLeader() ? `<button class="btn btn-ghost btn-xs" data-sv-edit="${esc(s.id)}">수정</button>` : ""}
        </div>
      </div>

      <div class="sv-respond">
        <div class="sv-name">
          <span class="sv-label">내 이름</span>
          <select data-sv-name="${esc(s.id)}">
            <option value="">이름 선택</option>
            ${uniq(state.roster.concat(Object.keys(st.resp))).map((n) => `<option value="${esc(n)}" ${state.picked === n ? "selected" : ""}>${esc(n)}</option>`).join("")}
          </select>
        </div>
        <div class="sv-opts">
          ${(s.options || []).map((o) => `<button class="sv-opt ${mine && mine.opt === o ? "is-on" : ""}" data-sv-opt="${esc(o)}" data-sv-id="${esc(s.id)}">${esc(o)}</button>`).join("")}
        </div>
        <div class="sv-mine">${mine ? `내 응답 · <b>${esc(mine.opt)}</b> (${esc(timeLabel(mine.at))}) — 다른 선택지를 누르면 바뀝니다` : "이름을 고르고 선택지를 한 번 누르면 응답이 끝납니다"}</div>
      </div>

      ${isLeader() ? `
      <div class="sv-stats">
        ${(s.options || []).map((o) => `<div class="sv-bar"><span class="sv-bar-l">${esc(o)}</span><span class="sv-bar-track"><i style="width:${pct(o)}%"></i></span><b>${st.counts[o] || 0}명</b></div>`).join("")}
        <div class="sv-sum">
          <span class="ok">완료 <b>${st.done.length + st.extra.length}명</b></span>
          <span class="no">미제출 <b>${st.missing.length}명</b></span>
          ${st.extra.length ? `<span class="hint">명단 밖 응답 ${st.extra.length}명</span>` : ""}
        </div>
        ${st.missing.length ? `<div class="sv-missing"><b>미제출</b> ${st.missing.map((n) => `<span class="mname">${esc(n)}</span>`).join("")}</div>` : `<div class="sv-missing all-done">🎉 전원 제출 완료</div>`}
        <div class="row-btns">
          <button class="btn btn-soft btn-xs" data-sv-copy="${esc(s.id)}">📋 미제출자 재촉 1줄 복사</button>
        </div>
      </div>` : `
      <div class="sv-stats is-staff">
        <div class="sv-sum"><span class="ok">완료 <b>${st.done.length + st.extra.length}명</b></span><span class="hint">전체 ${state.roster.length}명 · 응답은 교무부장 화면에서 집계됩니다</span></div>
      </div>`}
    </article>`;
  }

  function collectCard(c) {
    const depts = c.depts || {};
    const rows = COLLECT_DEPTS.map((d) => {
      const st = depts[d] || { status: "pending" };
      const done = st.status === "done";
      const mineRow = isDept() && myDept() === d;
      const editable = isLeader() || mineRow;
      return `<div class="cl-dept ${done ? "is-done" : ""} ${mineRow ? "is-mine" : ""}" data-cl-dept="${esc(d)}">
        <span class="cl-dname"><i style="background:${DEPT_COLOR[d] || "#94A3B8"}"></i>${esc(d)}</span>
        <span class="cl-dstat">${done ? "✅ 제출 완료" : "⏳ 미제출"}</span>
        ${editable
          ? `<input class="cl-memo" data-cl-memo="${esc(d)}" data-cid="${esc(c.id)}" value="${esc(st.memo || "")}" placeholder="제출 형식·메모 (예: .hwpx 파일명)">
             <button class="btn btn-ghost btn-xs" data-cl-toggle="${esc(d)}" data-cid="${esc(c.id)}" data-next="${done ? "pending" : "done"}">${done ? "미제출로" : "✅ 제출 완료"}</button>`
          : `<span class="cl-memo-ro">${esc(st.memo || "—")}</span>`}
      </div>`;
    }).join("");
    const doneN = COLLECT_DEPTS.filter((d) => (depts[d] || {}).status === "done").length;
    const missing = COLLECT_DEPTS.filter((d) => (depts[d] || {}).status !== "done");
    const canNudge = isLeader() || (isDept() && (depts[myDept()] || {}).status !== "done");
    return `<article class="cl-card" data-cid="${esc(c.id)}">
      <div class="cl-top">
        <div class="cl-title-wrap">
          <b class="cl-title">${esc(c.title)}</b>
          <div class="cl-meta">${esc(c.author || "")}${c.fmt ? " · 제출 형식 " + esc(c.fmt) : ""}</div>
        </div>
        <div class="sv-badges">
          ${dueBadge(c.due)}
          ${isLeader() ? `<button class="btn btn-ghost btn-xs" data-cl-edit="${esc(c.id)}">수정</button>` : ""}
        </div>
      </div>
      ${c.note ? `<div class="cl-note">${esc(c.note)}</div>` : ""}
      <div class="cl-links">
        ${c.driveUrl
          ? `<a class="btn btn-soft btn-xs" href="${esc(c.driveUrl)}" target="_blank" rel="noopener">📁 구글 드라이브 공유 폴더 열기</a>`
          : `<span class="hint">드라이브 폴더 링크가 아직 없습니다${isLeader() ? " — 수정에서 넣을 수 있습니다" : ""}</span>`}
      </div>
      <div class="cl-depts">${rows}</div>
      <div class="cl-foot">
        <span class="cl-sum">제출 <b>${doneN}</b> / ${COLLECT_DEPTS.length}${missing.length ? ` · 미제출 ${missing.map((d) => `<span class="mname">${esc(d)}</span>`).join(" ")}` : " · 🎉 전 부서 제출 완료"}</span>
        ${canNudge ? `<button class="btn btn-soft btn-xs" data-cl-copy="${esc(c.id)}">📋 미제출 부서 재촉 복사</button>` : ""}
      </div>
    </article>`;
  }

  function renderSurveyView() {
    const host = $("#surveyView");
    if (!host) return;
    if (state.picked === "" ) state.picked = myName();
    const surveys = state.surveys.slice().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const collects = state.collects.slice().sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")));
    host.innerHTML = `
      <div class="sv-hero">
        <div>
          <div class="fm-kicker">실시간 교직원 설문 · 부서 자료 취합</div>
          <h2>📊 설문은 <b>이름 고르고 1클릭</b>, 취합은 <b>부서별 ✅/⏳</b>로 한눈에</h2>
          <p>${isLeader()
            ? "교무부장 화면입니다 — 완료·미제출자가 이름까지 집계되고, 재촉 문구를 1줄로 복사할 수 있습니다."
            : isDept()
              ? esc(myDept()) + " 부서장 화면입니다 — 부장회의 뷰 열람, 본인 부서 공지·취합 상태 변경이 됩니다."
              : "일반 교직원 화면입니다 — 설문 응답만 가능하고, 작성·집계 화면은 보이지 않습니다."}</p>
        </div>
        <div class="fm-hero-acts">
          ${isLeader() ? `<button class="btn btn-primary btn-sm" id="btnSurveyNew">＋ 설문 올리기</button>` : ""}
          ${isLeader() ? `<button class="btn btn-soft btn-sm" id="btnCollectNew">＋ 취합 건 만들기</button>` : ""}
        </div>
      </div>

      <section class="sv-section">
        <h3>📊 교직원 설문 <span class="cnt">${surveys.length}건${isLeader() ? " · 미제출자 체크" : ""}</span></h3>
        ${surveys.length ? surveys.map(surveyCard).join("") : `<div class="b-card sv-empty">아직 올라온 설문이 없습니다.${isLeader() ? " [＋ 설문 올리기]로 첫 설문을 만들어 보세요." : ""}</div>`}
      </section>

      <section class="sv-section">
        <h3>📥 부서 자료 취합함 <span class="cnt">${collects.length}건 · 5개 부서 + 1~3학년부</span></h3>
        ${collects.length ? collects.map(collectCard).join("") : `<div class="b-card sv-empty">진행 중인 취합이 없습니다.${isLeader() ? " [＋ 취합 건 만들기]로 추가하세요." : ""}</div>`}
      </section>`;
  }

  /* ── 설문 응답·집계 동작 ───────────────────────────── */
  function respond(sid, opt) {
    const s = state.surveys.find((x) => x.id === sid);
    if (!s) return;
    if (!state.picked) {
      toast("먼저 내 이름을 골라 주세요.");
      const sel = document.querySelector('[data-sv-name="' + sid + '"]');
      if (sel) sel.focus();
      return;
    }
    s.responses = s.responses || {};
    const name = state.picked;
    const prev = s.responses[name];
    s.responses[name] = { opt: opt, at: new Date().toISOString() };
    pushSurveys();
    renderSurveyView();
    const st = surveyStats(s);
    const rest = st.missing.length;
    toast(prev ? `${name} · ${opt}로 바꿨습니다.` : `${name} · ${opt} 응답 완료${isLeader() ? ` (미제출 ${rest}명)` : ""}`);
  }

  function copyMissing(sid) {
    const s = state.surveys.find((x) => x.id === sid);
    if (!s) return;
    const st = surveyStats(s);
    if (!st.missing.length) { toast("미제출자가 없습니다."); return; }
    const url = window.JURYEE_NOTICES_API ? window.JURYEE_NOTICES_API.BOARD_URL : "https://pjk5411.github.io/jurye-board/";
    const txt = `[${SCHOOL()} 교무공지] [설문] ${s.title} — 아직 응답하지 않은 선생님께 안내드립니다.`
      + `${s.due ? ` 마감 ${mdw(s.due)}.` : ""}`
      + ` 미제출 ${st.missing.length}명: ${st.missing.join(", ")}.`
      + ` (대시보드 > 📊 설문/취합: ${url})`;
    copyText(txt, `미제출 ${st.missing.length}명 재촉 문구를 복사했습니다.`);
  }

  function copyCollectMissing(cid) {
    const c = state.collects.find((x) => x.id === cid);
    if (!c) return;
    const depts = c.depts || {};
    const missing = COLLECT_DEPTS.filter((d) => (depts[d] || {}).status !== "done");
    if (!missing.length) { toast("미제출 부서가 없습니다."); return; }
    const url = window.JURYEE_NOTICES_API ? window.JURYEE_NOTICES_API.BOARD_URL : "https://pjk5411.github.io/jurye-board/";
    const txt = `[${SCHOOL()} 교무공지] [취합] ${c.title} — 제출 부탁드립니다.`
      + `${c.fmt ? ` 형식 ${c.fmt}.` : ""}${c.due ? ` 마감 ${mdw(c.due)}.` : ""}`
      + ` 미제출: ${missing.join(", ")}.`
      + (c.driveUrl ? ` 제출 폴더: ${c.driveUrl}` : "")
      + ` (대시보드 > 📊 설문/취합: ${url})`;
    copyText(txt, `미제출 ${missing.length}개 부서 재촉 문구를 복사했습니다.`);
  }

  function toggleCollect(cid, dept, next) {
    const c = state.collects.find((x) => x.id === cid);
    if (!c) return;
    if (!(isLeader() || (isDept() && myDept() === dept))) { toast("본인 부서 상태만 바꿀 수 있습니다."); return; }
    c.depts = c.depts || {};
    c.depts[dept] = Object.assign({ status: "pending", memo: "", at: "" }, c.depts[dept] || {});
    c.depts[dept].status = next === "done" ? "done" : "pending";
    c.depts[dept].at = next === "done" ? new Date().toISOString() : "";
    const memoEl = document.querySelector('[data-cl-memo="' + dept + '"][data-cid="' + cid + '"]');
    if (memoEl) c.depts[dept].memo = memoEl.value.trim();
    pushCollect();
    renderSurveyView();
    toast(`${dept} · ${next === "done" ? "제출 완료로 표시했습니다." : "미제출로 되돌렸습니다."}`);
  }

  function setCollectMemo(cid, dept, value) {
    const c = state.collects.find((x) => x.id === cid);
    if (!c) return;
    if (!(isLeader() || (isDept() && myDept() === dept))) return;
    c.depts = c.depts || {};
    c.depts[dept] = Object.assign({ status: "pending", memo: "" }, c.depts[dept] || {});
    c.depts[dept].memo = value;
    pushCollect();
  }

  /* ── 설문/취합 만들기 모달 ─────────────────────────── */
  function openSurveyModal(s) {
    if (!isLeader()) { toast("설문 작성은 교무부장(?mode=leader)만 됩니다."); return; }
    state.editingSurvey = s || null;
    $("#surveyModalTitle").textContent = s ? "설문 수정" : "설문 올리기";
    $("#svTitle").value = s ? s.title : "";
    $("#svOptions").value = s ? (s.options || []).join("\n") : "참석\n불참\n조퇴";
    $("#svDue").value = s ? s.due || "" : "";
    $("#svNote").value = s ? s.note || "" : "";
    $("#svMsg").textContent = "";
    $("#svDelete").hidden = !s;
    $("#modalSurvey").hidden = false;
    setTimeout(() => { try { $("#svTitle").focus(); } catch (e) {} }, 40);
  }

  function submitSurvey(e) {
    e.preventDefault();
    if (!isLeader()) return;
    const title = $("#svTitle").value.trim();
    const options = parseLine($("#svOptions").value);
    if (!title) { $("#svMsg").textContent = "설문 제목을 적어 주세요."; return; }
    if (options.length < 2) { $("#svMsg").textContent = "선택지를 두 개 이상 넣어 주세요."; return; }
    const prev = state.editingSurvey;
    const item = {
      id: prev ? prev.id : uid("sv"),
      title: title,
      options: options,
      due: $("#svDue").value || "",
      note: $("#svNote").value.trim(),
      author: prev ? prev.author : (myDept() || "교무기획부"),
      createdAt: prev ? prev.createdAt : new Date().toISOString(),
      responses: prev ? prev.responses || {} : {},
    };
    if (prev) {
      const i = state.surveys.findIndex((x) => x.id === prev.id);
      if (i >= 0) state.surveys[i] = item;
    } else {
      state.surveys.unshift(item);
    }
    pushSurveys();
    $("#modalSurvey").hidden = true;
    state.editingSurvey = null;
    renderSurveyView();
    toast(prev ? "설문을 고쳤습니다." : "설문을 올렸습니다 — 교직원은 이름 고르고 1클릭으로 응답합니다.");
  }

  function deleteSurvey() {
    const s = state.editingSurvey;
    if (!s) return;
    if (!confirm(`「${s.title}」 설문을 지울까요? 응답 ${Object.keys(s.responses || {}).length}건도 함께 사라집니다.`)) return;
    state.surveys = state.surveys.filter((x) => x.id !== s.id);
    pushSurveys();
    $("#modalSurvey").hidden = true;
    state.editingSurvey = null;
    renderSurveyView();
    toast("설문을 지웠습니다.");
  }

  function openCollectModal(c) {
    if (!isLeader()) { toast("취합 건 만들기는 교무부장(?mode=leader)만 됩니다."); return; }
    state.editingCollect = c || null;
    $("#collectModalTitle").textContent = c ? "취합 건 수정" : "취합 건 만들기";
    $("#clTitle").value = c ? c.title : "";
    $("#clFmt").value = c ? c.fmt || "" : "";
    $("#clDue").value = c ? c.due || "" : "";
    $("#clDrive").value = c ? c.driveUrl || "" : "";
    $("#clNote").value = c ? c.note || "" : "";
    $("#clMsg").textContent = "";
    $("#clDelete").hidden = !c;
    $("#modalCollect").hidden = false;
  }

  function submitCollect(e) {
    e.preventDefault();
    if (!isLeader()) return;
    const title = $("#clTitle").value.trim();
    if (!title) { $("#clMsg").textContent = "취합 제목을 적어 주세요."; return; }
    const prev = state.editingCollect;
    const depts = prev ? Object.assign({}, prev.depts || {}) : {};
    COLLECT_DEPTS.forEach((d) => { if (!depts[d]) depts[d] = { status: "pending", memo: "", at: "" }; });
    const item = {
      id: prev ? prev.id : uid("cl"),
      title: title,
      fmt: $("#clFmt").value.trim(),
      due: $("#clDue").value || "",
      driveUrl: $("#clDrive").value.trim(),
      note: $("#clNote").value.trim(),
      author: prev ? prev.author : (myDept() || "교무기획부"),
      createdAt: prev ? prev.createdAt : new Date().toISOString(),
      depts: depts,
    };
    if (prev) {
      const i = state.collects.findIndex((x) => x.id === prev.id);
      if (i >= 0) state.collects[i] = item;
    } else {
      state.collects.unshift(item);
    }
    pushCollect();
    $("#modalCollect").hidden = true;
    state.editingCollect = null;
    renderSurveyView();
    toast(prev ? "취합 건을 고쳤습니다." : "취합 건을 만들었습니다 — 부서별 ✅/⏳로 확인하세요.");
  }

  function deleteCollect() {
    const c = state.editingCollect;
    if (!c) return;
    if (!confirm(`「${c.title}」 취합 건을 지울까요?`)) return;
    state.collects = state.collects.filter((x) => x.id !== c.id);
    pushCollect();
    $("#modalCollect").hidden = true;
    state.editingCollect = null;
    renderSurveyView();
    toast("취합 건을 지웠습니다.");
  }

  /* ── 대결·결재라인 배너 ────────────────────────────── */
  /** 기간 예약: {id, start, end, role, state, delegate, note} */
  function acSchedules() {
    const a = state.acting || {};
    if (!Array.isArray(a.schedules)) a.schedules = [];
    return a.schedules;
  }
  function scheduleActiveToday() {
    const t = todayISO();
    return acSchedules().filter((s) => s && s.start && s.end && s.start <= t && t <= s.end && s.role);
  }
  /** 오늘 화면에 실제로 띄울 라인 — 수동 배너(on)와 오늘 예약을 합치고, 같은 부재자는 예약이 이깁니다. */
  function effectiveActing() {
    const a = state.acting || {};
    const manualLines = (a.lines || []).filter((l) => l && l.role);
    const manualOn = !!a.on && manualLines.length > 0;
    const today = scheduleActiveToday();
    const map = new Map();
    if (manualOn) manualLines.forEach((l) => map.set(l.role, { role: l.role, state: l.state || "", delegate: l.delegate || "", src: "manual" }));
    today.forEach((s) => map.set(s.role, { role: s.role, state: s.state || "", delegate: s.delegate || "", src: "schedule" }));
    const notes = [];
    if (manualOn && a.note) notes.push(a.note);
    today.forEach((s) => { if (s.note && notes.indexOf(s.note) < 0) notes.push(s.note); });
    return {
      show: map.size > 0,
      manualOn: manualOn,
      scheduled: today.length > 0,
      lines: Array.from(map.values()),
      note: notes.join(" · "),
      date: today.length ? todayISO() : a.date,
    };
  }
  function actingIsOn() {
    return effectiveActing().show;
  }

  /** 배너가 꺼져 있어도 편집 창에 들어갈 수 있도록 두 자리에 진입 버튼을 둔다:
   *  실시간 교무 공지 헤더의 [📌 결재 배너] · 설정 → 기본의 [✎ 오늘의 결재·대결 라인 설정] */
  function renderActingControls() {
    const on = actingIsOn();
    const nb = $("#nbActingBtn");
    if (nb) {
      nb.hidden = !isLeader();
      nb.classList.toggle("is-on", on);
      nb.title = on
        ? "오늘의 결재 배너가 켜져 있습니다 — 눌러서 대결 라인 편집"
        : "오늘의 결재 배너가 꺼져 있습니다 — 눌러서 켜기 (교무부장)";
    }
    const entry = $("#actingEntry");
    if (entry) entry.hidden = !isLeader();
    const stateEl = $("#actingEntryState");
    if (stateEl) {
      const eff = effectiveActing();
      const lines = (eff.lines || []).filter((l) => l.role);
      stateEl.textContent = eff.show
        ? (eff.scheduled ? "예약 적용 중 · " : "지금 켜짐 · ") + lines.map((l) => `${l.role}${l.delegate ? " → " + l.delegate + " 대결" : " " + (l.state || "부재")}`).join(" · ")
        : "지금 꺼짐 — 전 교직원 화면에 배너가 보이지 않습니다.";
    }
  }

  function renderActing() {
    renderActingControls();
    const box = $("#actingBanner");
    if (!box) return;
    const eff = effectiveActing();
    const show = eff.show;
    box.hidden = !show;
    document.body.classList.toggle("has-acting", show);
    if (!show) { box.innerHTML = ""; return; }
    const d = eff.date ? parseISO(eff.date) : null;
    const lines = eff.lines.filter((l) => l.role);
    box.innerHTML = `<div class="ab-inner">
      <span class="ab-tag">📌 오늘의 결재</span>
      ${eff.scheduled ? `<span class="ab-sched">🗓 예약</span>` : ""}
      ${d && !isNaN(d) ? `<span class="ab-date">${d.getMonth() + 1}.${d.getDate()}(${WD[d.getDay()]})</span>` : ""}
      ${lines.map((l) => `<span class="ab-line"><b>${esc(l.role)}</b> ${esc(l.state || "부재")}${l.delegate ? ` <span class="ab-arrow">→</span> <b class="ab-del">${esc(l.delegate)}</b> 대결` : ""}</span>`).join('<span class="ab-sep">·</span>')}
      ${eff.note ? `<span class="ab-note">${esc(eff.note)}</span>` : ""}
      ${canWrite() ? `<button class="btn btn-ghost btn-xs" id="abEdit">✎ ${isLeader() ? "대결 라인 편집" : "보기"}</button>` : ""}
    </div>`;
  }

  function openActingEditor() {
    if (!isLeader()) { toast("대결·결재라인 편집은 교무부장(?mode=leader)만 됩니다."); return; }
    const a = state.acting || { lines: [] };
    $("#acOn").checked = !!a.on;
    $("#acDate").value = a.date || todayISO();
    $("#acNote").value = a.note || "";
    const rows = (a.lines && a.lines.length ? a.lines : [{ role: "교감", state: "", delegate: "" }]).map((l) => actingRow(l)).join("");
    $("#acRows").innerHTML = rows;
    renderSchedRows();
    $("#modalActing").hidden = false;
  }

  /* ── 기간 예약 편집 ───────────────────────────────── */
  function renderSchedRows() {
    const box = $("#acScheds");
    if (!box) return;
    const list = acSchedules().slice().sort((x, y) => String(x.start || "").localeCompare(String(y.start || "")));
    box.innerHTML = list.map(schedRow).join("");
    markTodaySched();
  }
  function schedRow(s) {
    const today = todayISO();
    const live = s.start && s.end && s.start <= today && today <= s.end;
    return `<div class="ac-sched" data-sid="${esc(s.id || "")}">
      <label class="ac-cell ac-s-start"><span class="ac-lbl">시작일</span><input type="date" data-sc="start" value="${esc(s.start || "")}"></label>
      <span class="ac-s-tilde">~</span>
      <label class="ac-cell ac-s-end"><span class="ac-lbl">종료일</span><input type="date" data-sc="end" value="${esc(s.end || "")}"></label>
      <button type="button" class="ac-s-x" data-sc-del aria-label="이 예약 지우기">✕</button>
      <label class="ac-cell ac-s-role"><span class="ac-lbl">부재자</span><input type="text" data-sc="role" maxlength="12" value="${esc(s.role || "")}" placeholder="교감"></label>
      <label class="ac-cell ac-s-state"><span class="ac-lbl">사유</span><input type="text" data-sc="state" maxlength="20" value="${esc(s.state || "")}" placeholder="관내 출장 / 연가"></label>
      <label class="ac-cell ac-s-del"><span class="ac-lbl">대결자</span><input type="text" data-sc="delegate" maxlength="16" value="${esc(s.delegate || "")}" placeholder="교무기획부장"></label>
      <label class="ac-cell ac-s-note"><span class="ac-lbl">안내 문구</span><input type="text" data-sc="note" maxlength="90" value="${esc(s.note || "")}" placeholder="급한 문서는 교무기획부장 확인 후"></label>
      <span class="ac-s-now"${live ? "" : " hidden"}>오늘 적용 중</span>
    </div>`;
  }
  function markTodaySched() {
    const today = todayISO();
    $$("#acScheds .ac-sched").forEach((row) => {
      const st = $('[data-sc="start"]', row).value;
      const en = $('[data-sc="end"]', row).value;
      const tag = $(".ac-s-now", row);
      if (tag) tag.hidden = !(st && en && st <= today && today <= en);
    });
  }
  function addSchedRow() {
    const box = $("#acScheds");
    if (!box) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = schedRow({ id: uid("sc"), start: todayISO(), end: todayISO() });
    box.appendChild(wrap.firstElementChild);
    markTodaySched();
    const inputs = $$('input[type="date"]', box.lastElementChild);
    if (inputs[1]) inputs[1].focus();
  }
  function actingRow(l) {
    return `<div class="ac-row">
      <label class="ac-cell ac-role"><span class="ac-lbl">부재자</span><input type="text" data-ac="role" maxlength="12" value="${esc(l.role || "")}" placeholder="교감"></label>
      <label class="ac-cell ac-state"><span class="ac-lbl">사유</span><input type="text" data-ac="state" maxlength="20" value="${esc(l.state || "")}" placeholder="관내 출장 / 연가"></label>
      <label class="ac-cell ac-delegate"><span class="ac-lbl">대결자</span><input type="text" data-ac="delegate" maxlength="16" value="${esc(l.delegate || "")}" placeholder="대결자 (교무기획부장)"></label>
      <button type="button" class="btn btn-ghost btn-xs" data-ac-del aria-label="이 줄 지우기">✕</button>
    </div>`;
  }
  function submitActing(e) {
    e.preventDefault();
    const lines = $$("#acRows .ac-row").map((row) => ({
      role: $('[data-ac="role"]', row).value.trim(),
      state: $('[data-ac="state"]', row).value.trim(),
      delegate: $('[data-ac="delegate"]', row).value.trim(),
    })).filter((l) => l.role);
    const schedules = $$("#acScheds .ac-sched").map((row) => ({
      id: row.dataset.sid || uid("sc"),
      start: $('[data-sc="start"]', row).value || "",
      end: $('[data-sc="end"]', row).value || "",
      role: $('[data-sc="role"]', row).value.trim(),
      state: $('[data-sc="state"]', row).value.trim(),
      delegate: $('[data-sc="delegate"]', row).value.trim(),
      note: $('[data-sc="note"]', row).value.trim(),
    })).filter((s) => s.start || s.role || s.note);
    const bad = schedules.find((s) => !s.start || !s.end || !s.role);
    if (bad) { toast("예약은 시작일·종료일·부재자를 모두 채워 주세요."); return; }
    const rev = schedules.find((s) => s.start > s.end);
    if (rev) { toast("예약의 종료일이 시작일보다 빠릅니다."); return; }
    state.acting = {
      on: $("#acOn").checked,
      date: $("#acDate").value || todayISO(),
      note: $("#acNote").value.trim(),
      lines: lines,
      schedules: schedules,
    };
    pushActing();
    $("#modalActing").hidden = true;
    renderActing();
    const live = scheduleActiveToday().length > 0;
    toast(live ? "저장했습니다 — 오늘 예약이 적용되어 배너가 켜졌습니다." : "대결 라인과 예약을 저장했습니다.");
  }

  /* ── 설정: 교원 명단 ───────────────────────────────── */
  function renderRosterEditor() {
    const ta = $("#rosterArea");
    if (!ta) return;
    ta.value = state.roster.join("\n");
    ta.disabled = !isLeader();
    const msg = $("#rosterMsg");
    if (msg) msg.textContent = isLeader() ? "" : "읽기 전용 — 명단 편집은 교무부장(?mode=leader)만 됩니다.";
    const btn = $("#btnRosterSave");
    if (btn) btn.hidden = !isLeader();
    const rb = $("#btnRosterReset");
    if (rb) rb.hidden = !isLeader();
  }
  function saveRoster() {
    if (!isLeader()) { toast("교원 명단 편집은 교무부장만 됩니다."); return; }
    const list = parseLine($("#rosterArea").value);
    if (list.length < 2) { $("#rosterMsg").textContent = "두 명 이상 넣어 주세요."; return; }
    state.roster = uniq(list);
    pushRoster();
    renderRosterEditor();
    renderSurveyView();
    $("#rosterMsg").textContent = `${state.roster.length}명 명단을 저장했습니다.`;
    toast(`교원 명단 ${state.roster.length}명 저장`);
  }

  /* ── 시트 kv 병합 ───────────────────────────────────── */
  function mergeSurveys(local, remote) {
    const map = new Map();
    (remote || []).forEach((s) => map.set(s.id, JSON.parse(JSON.stringify(s))));
    (local || []).forEach((s) => {
      if (!map.has(s.id)) { map.set(s.id, s); return; }
      const r = map.get(s.id);
      r.responses = r.responses || {};
      const lr = s.responses || {};
      Object.keys(lr).forEach((n) => {
        const a = lr[n] || {};
        const b = r.responses[n] || {};
        if (!b.at || String(a.at || "") > String(b.at || "")) r.responses[n] = a;
      });
      if (!r.title && s.title) r.title = s.title;
    });
    return Array.from(map.values());
  }

  function applyRemote(kv) {
    if (!kv || typeof kv !== "object") return;
    let changed = false;
    if (Array.isArray(kv.surveys)) { state.surveys = mergeSurveys(state.surveys, kv.surveys); save(K.surveys, state.surveys); changed = true; }
    if (Array.isArray(kv.collect)) { state.collects = kv.collect; save(K.collect, state.collects); changed = true; }
    if (kv.roster && Array.isArray(kv.roster.list)) { state.roster = kv.roster.list; save(K.roster, state.roster); changed = true; }
    if (kv.acting && typeof kv.acting === "object") {
      state.acting = kv.acting;
      if (!Array.isArray(state.acting.schedules)) state.acting.schedules = [];
      save(K.acting, state.acting);
      changed = true;
    }
    if (kv.slots && typeof kv.slots === "object") { state.slots = kv.slots; save(K.slots, state.slots); changed = true; }
    if (changed) renderAllV4();
  }

  /* ── 렌더/이벤트 ───────────────────────────────────── */
  function renderAllV4() {
    renderActing();
    renderForms();
    renderSurveyView();
    renderRosterEditor();
    const mode = document.body.dataset.v4mode || "";
    if (mode && state.posterHTML) { /* 미리보기 유지 */ }
  }

  function renderCurrentView() {
    const active = $(".mode-tab.is-active");
    const mode = active ? active.dataset.mode : "";
    if (mode === "forms") renderForms();
    if (mode === "survey") renderSurveyView();
  }

  function bind() {
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;

      /* 포스터 */
      if (t.closest("[data-pclose]")) { $("#modalPoster").hidden = true; return; }
      if (t.closest("#btnPosterPrint")) { printPoster(); return; }
      const pst = t.closest("[data-pstyle]");
      if (pst) { setPosterStyle(pst.dataset.pstyle); return; }

      /* 행 단위 타임테이블 편집기 (공지 작성 모달 안) */
      const ttBtn = t.closest("[data-tt-act]");
      if (ttBtn && ttBtn.closest("#nfFormFields")) { ttAction(ttBtn); return; }

      /* 서식함 */
      const newFm = t.closest("[data-fm-new]");
      if (newFm) {
        const kind = newFm.dataset.fmNew;
        const api = window.JURYEE_NOTICES_API;
        if (!api) return;
        api.openForm(null, kind);
        const ttl = { shortday: "단축수업 시정 안내", exam: "정기고사 일정·과목표 안내", event: "교내 행사 당일 운영 안내" }[kind] || "안내";
        const tEl = $("#nfTitle");
        if (tEl && !tEl.value) tEl.value = ttl;
        const sel = $("#nfFormType");
        if (sel) sel.value = kind;
        api.renderFormFields();
        return;
      }
      const sample = t.closest("[data-fm-sample]");
      if (sample) {
        const kind = sample.dataset.fmSample;
        openPoster(() => formPoster(SAMPLES[kind], "교무기획부"), {
          title: "🖨️ " + FORM_KINDS[kind].name + " 예시",
          hint: "예시 값으로 만든 포스터입니다. 실제 공지에 붙이면 입력한 값으로 인쇄됩니다.",
        });
        return;
      }
      const guide = t.closest("[data-fm-guide]");
      if (guide) {
        const kind = guide.dataset.fmGuide;
        openPoster(() => (kind === "leave" ? posterLeaveGuide("교무기획부") : posterMapGuide("교무기획부")), {
          title: kind === "leave" ? "🖨️ 나이스 복무 상신 가이드" : "🖨️ 학교 배치도 · 공용 내선번호표",
          hint: "상시 서식입니다. 언제든 같은 내용으로 A4 1장 인쇄할 수 있습니다.",
        });
        return;
      }
      const pr = t.closest("[data-fm-print]");
      if (pr) {
        const kind = pr.dataset.fmPrint;
        state.posterBuild = () => (kind === "leave" ? posterLeaveGuide("교무기획부") : posterMapGuide("교무기획부"));
        printPoster();
        toast("인쇄 창을 열었습니다 — ‘PDF로 저장’을 고르면 파일이 됩니다.");
        return;
      }
      if (t.closest("#fmPrintLeave")) { state.posterBuild = () => posterLeaveGuide("교무기획부"); printPoster(); return; }
      if (t.closest("#fmPrintMap")) { state.posterBuild = () => posterMapGuide("교무기획부"); printPoster(); return; }
      const linkBtn = t.closest("[data-fm-link]");
      if (linkBtn) {
        if (!isLeader()) { toast("링크 등록은 교무부장만 됩니다."); return; }
        const key = linkBtn.dataset.fmLink;
        const cur = (state.slots.links || {})[key] || "";
        const v = prompt("내부 구글 드라이브 링크(https://drive.google.com/…)를 붙여넣어 주세요.\n개인정보가 담긴 자료는 ‘보기’ 권한으로 공유하세요.", cur);
        if (v === null) return;
        const url = String(v).trim();
        if (url && !/^https?:\/\//i.test(url)) { toast("http(s) 주소만 등록할 수 있습니다."); return; }
        state.slots.links = state.slots.links || {};
        state.slots.links[key] = url;
        pushSlots();
        renderForms();
        toast(url ? "링크를 저장했습니다." : "링크를 지웠습니다.");
        return;
      }
      if (t.closest("#btnExtSave")) {
        if (!isLeader()) return;
        const ext = {};
        $$("[data-ext]").forEach((inp) => { const v = inp.value.trim(); if (v) ext[inp.dataset.ext] = v; });
        state.slots.ext = ext;
        pushSlots();
        renderForms();
        toast("내선번호를 저장했습니다.");
        return;
      }

      /* 대결 배너 */
      if (t.closest("#abEdit")) { if (isLeader()) openActingEditor(); else toast("대결 라인은 교무부장이 편집합니다 — 지금 화면은 " + role().label + "입니다."); return; }
      /* 배너가 꺼져 있어도 열 수 있는 진입 버튼 (공지 헤더 · 설정 → 기본) */
      if (t.closest("#nbActingBtn") || t.closest("#btnActingSettings")) { openActingEditor(); return; }
      if (t.closest("[data-ac-del]")) { const row = t.closest(".ac-row"); if (row) row.remove(); return; }
      if (t.closest("[data-sc-del]")) { const row = t.closest(".ac-sched"); if (row) row.remove(); return; }
      if (t.closest("#acAddSched")) { addSchedRow(); return; }
      if (t.closest("#acAddRow")) {
        const box = $("#acRows");
        const div = document.createElement("div");
        div.className = "ac-row";
        div.innerHTML = actingRow({}).replace(/^<div class="ac-row">/, "").replace(/<\/div>$/, "");
        box.appendChild(div);
        return;
      }
      if (t.closest("[data-aclose]")) { $("#modalActing").hidden = true; return; }

      /* 설문 */
      if (t.closest("#btnSurveyNew")) { openSurveyModal(null); return; }
      if (t.closest("[data-sclose]")) { $("#modalSurvey").hidden = true; state.editingSurvey = null; return; }
      if (t.closest("#svDelete")) { deleteSurvey(); return; }
      const svEdit = t.closest("[data-sv-edit]");
      if (svEdit) { const s = state.surveys.find((x) => x.id === svEdit.dataset.svEdit); if (s) openSurveyModal(s); return; }
      const svOpt = t.closest("[data-sv-opt]");
      if (svOpt) { respond(svOpt.dataset.svId, svOpt.dataset.svOpt); return; }
      const svCopy = t.closest("[data-sv-copy]");
      if (svCopy) { copyMissing(svCopy.dataset.svCopy); return; }

      /* 취합 */
      if (t.closest("#btnCollectNew")) { openCollectModal(null); return; }
      if (t.closest("[data-cclose]")) { $("#modalCollect").hidden = true; state.editingCollect = null; return; }
      if (t.closest("#clDelete")) { deleteCollect(); return; }
      const clEdit = t.closest("[data-cl-edit]");
      if (clEdit) { const c = state.collects.find((x) => x.id === clEdit.dataset.clEdit); if (c) openCollectModal(c); return; }
      const clTog = t.closest("[data-cl-toggle]");
      if (clTog) { toggleCollect(clTog.dataset.cid, clTog.dataset.clToggle, clTog.dataset.next); return; }
      const clCopy = t.closest("[data-cl-copy]");
      if (clCopy) { copyCollectMissing(clCopy.dataset.clCopy); return; }

      /* 교원 명단 */
      if (t.closest("#btnRosterSave")) { saveRoster(); return; }
      if (t.closest("#btnRosterReset")) {
        if (!isLeader()) return;
        if (!confirm("교원 명단을 샘플 24명으로 되돌릴까요?")) return;
        state.roster = (SEED.roster || []).slice();
        pushRoster();
        renderRosterEditor();
        renderSurveyView();
        toast("샘플 명단으로 되돌렸습니다.");
        return;
      }
    });

    document.addEventListener("change", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.matches("[data-sv-name]")) {
        state.picked = t.value;
        renderSurveyView();
        return;
      }
      if (t.matches("[data-cl-memo]")) {
        setCollectMemo(t.dataset.cid, t.dataset.clMemo, t.value.trim());
        toast(t.dataset.clMemo + " 메모를 저장했습니다.");
        return;
      }
      if (t.id === "nfFormType") { renderFormPreview(); return; }
      if (t.matches('#nfFormFields [data-ff="preset"]')) {
        const root = $("#nfFormFields [data-tteditor]");
        if (root) { setPreset(root.dataset.ttType, t.value); return; }
      }
      if (t.matches('#nfFormFields [data-ff="count"]')) {
        const root = $("#nfFormFields [data-tteditor]");
        if (root && root.dataset.ttType === "shortday" && root.dataset.ttMode === "custom") {
          setPreset("shortday", "custom");
          return;
        }
      }
      if (t.matches('[data-ff="preset"]')) {
        const box = $("#nfFormFields .ff-custom");
        if (box) box.hidden = t.value !== "custom";
        renderFormPreview();
        return;
      }
      if (t.closest("#nfFormFields")) { renderFormPreview(); return; }
    });

    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.closest("#nfFormFields")) renderFormPreview();
      if (t.matches('#nfFormFields [data-ttf="name"], #nfFormFields [data-ttf="k"]')) syncExamDays();
      if (t.closest("#acScheds") && t.matches('[data-sc="start"],[data-sc="end"]')) markTodaySched();
    });

    $("#surveyForm") && $("#surveyForm").addEventListener("submit", submitSurvey);
    $("#collectForm") && $("#collectForm").addEventListener("submit", submitCollect);
    $("#actingForm") && $("#actingForm").addEventListener("submit", submitActing);

    document.addEventListener("jurye:leader", () => { renderActing(); renderForms(); renderSurveyView(); renderRosterEditor(); });
    document.addEventListener("jurye:settings", () => { renderRosterEditor(); renderActingControls(); });
    document.addEventListener("jurye:restore", () => {
      state.surveys = load(K.surveys, null) || state.surveys;
      state.collects = load(K.collect, null) || state.collects;
      state.roster = load(K.roster, null) || state.roster;
      state.acting = load(K.acting, null) || state.acting;
      state.slots = load(K.slots, null) || state.slots;
      renderAllV4();
    });
    document.addEventListener("jurye:mode", (ev) => {
      const mode = ev.detail && ev.detail.mode;
      if (mode === "forms") renderForms();
      if (mode === "survey") renderSurveyView();
    });
    document.addEventListener("jurye:remote", (ev) => {
      applyRemote(ev.detail && ev.detail.kv);
    });
    window.addEventListener("resize", () => { if (!$("#modalPoster").hidden) fitPreview(); });
  }

  function init() {
    if (!$("#view-survey") && !$("#view-forms")) return;
    bind();
    renderAllV4();
    /* 서식함·설문 탭이 기본이 아니어도 내부는 그려 둡니다 (전환 즉시 표시) */
    if ($("#view-forms") && $("#view-forms").hidden) renderForms();
    if ($("#view-survey") && $("#view-survey").hidden) renderSurveyView();
    /* 날짜가 바뀌면 기간 예약 배너를 다시 계산해 자동으로 켜고 끕니다 */
    let lastDay = todayISO();
    setInterval(() => {
      const d = todayISO();
      if (d !== lastDay) { lastDay = d; renderActing(); }
    }, 60000);
  }

  window.JURYEE_V4_API = {
    openNoticePoster: openNoticePoster,
    formFieldsHTML: formFieldsHTML,
    readFormData: readFormData,
    formPoster: formPoster,
    renderForms: renderForms,
    renderSurveyView: renderSurveyView,
    state: state,
  };

  let booted = false;
  function boot() { if (booted) return; booted = true; try { init(); } catch (e) { console.error("[v4]", e); } }
  document.addEventListener("DOMContentLoaded", boot);
  if (document.readyState !== "loading") boot();
})();
