/* 주례중 스마트 학사·부장회의 대시보드 — app.js */
(function () {
  "use strict";

  const DATA = window.JURYEE_DATA;
  const WD = "일월화수목금토";
  const KEYS = {
    settings: "jurye.settings.v1",
    custom: "jurye.custom.v1",
    imported: "jurye.imported.v1",
    hidden: "jurye.hidden.v1",
    memos: "jurye.memos.v1",
    checks: "jurye.checks.v1",
    notes: "jurye.notes.v1",
    big: "jurye.bigtext.v1",
  };
  const ACADEMIC_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];
  // 나이스 오픈API: 부산광역시교육청(C10) 주례중학교
  const NEIS = { office: "C10", code: "7201036", name: "주례중학교" };
  // 사상구(주례중학교) 좌표
  const WX = { lat: 35.1526, lon: 128.9912, place: "부산 사상구" };
  const EXT = { meal: new Map(), mealBusy: new Set(), wx: null, wxAt: 0, wxBusy: false };

  /* ── 유틸 ─────────────────────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const todayISO = () => iso(new Date());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = (d) => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); return x; };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uniq = (a) => Array.from(new Set(a));
  const load = (k, fb) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? fb : v; } catch (e) { return fb; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const uid = () => "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const deptMeta = (name) => DATA.depts.find((d) => d.name === name) || hashDept(name);
  const hashCache = {};
  function hashDept(name) {
    if (hashCache[name]) return hashCache[name];
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const color = `hsl(${h} 62% 52%)`;
    return (hashCache[name] = { name, color, softColor: `hsl(${h} 80% 95%)` });
  }
  const bossOf = (dept) => {
    const m = DATA.members.find((x) => x.dept === dept && x.role === "부장");
    return m ? m.name : "";
  };

  /* ── 상태 ─────────────────────────────────────────── */
  const state = {
    settings: Object.assign(
      { school: DATA.school.name, year: DATA.school.year, myName: "", myDept: "", leaderMode: false },
      load(KEYS.settings, {})
    ),
    custom: load(KEYS.custom, []),
    imported: load(KEYS.imported, []),
    hidden: new Set(load(KEYS.hidden, [])),
    memos: load(KEYS.memos, {}),
    checks: load(KEYS.checks, {}),
    notes: load(KEYS.notes, {}),
    mode: "today",
    leader: false,
    role: { kind: "staff", dept: "", label: "일반 교직원 (읽기)", raw: "" },
    bigText: false,
    month: String(new Date().getMonth() + 1),
    refDate: todayISO(),
    query: "",
    deptFilter: new Set(),
    onlyEvents: true,
    weekOffset: 0,
    sheetMonth: null,
  };

  /* ── 데이터 합치기 ─────────────────────────────────── */
  function normalize(e) {
    const dept = Array.isArray(e.dept) ? e.dept : e.dept ? [e.dept] : [];
    return {
      id: e.id,
      start: e.start,
      end: e.end || e.start,
      title: e.title || "(제목 없음)",
      dept,
      owner: e.owner || "",
      time: e.time || "",
      place: e.place || "",
      target: e.target || "",
      kind: e.kind || "업무",
      note: e.note || "",
      source: e.source || "user",
    };
  }

  function allEvents() {
    const base = [...DATA.events.map((e) => ({ ...e, source: "plan" })), ...state.imported];
    const byId = new Map(state.custom.map((e) => [e.id, e]));
    const baseIds = new Set(base.map((e) => e.id));
    const out = [];
    for (const e of base) {
      if (state.hidden.has(e.id)) continue;
      out.push(byId.get(e.id) || e);
    }
    for (const e of state.custom) if (!baseIds.has(e.id) && !state.hidden.has(e.id)) out.push(e);
    return out.map(normalize).sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  }

  function nthWeekdayOfMonth(d, n) {
    return Math.floor((d.getDate() - 1) / 7) + 1;
  }

  function recurringOn(dateStr) {
    const d = parseISO(dateStr);
    const wd = d.getDay();
    return DATA.recurring
      .filter((r) => (r.kind === "weekly" ? r.weekday === wd : wd === 3 && nthWeekdayOfMonth(d, 3) === r.weekday))
      .map((r) => ({
        id: "rc-" + r.title + "-" + dateStr,
        start: dateStr,
        end: dateStr,
        title: r.title,
        dept: r.dept,
        owner: r.dept.map(bossOf).filter(Boolean).join(" · "),
        time: r.time,
        place: r.place,
        target: "",
        kind: "회의",
        note: r.note,
        source: "recurring",
        recurring: true,
      }));
  }

  function eventsBetween(fromISO, toISO) {
    const evs = allEvents().filter((e) => !(e.end < fromISO || e.start > toISO));
    const rec = [];
    for (let d = parseISO(fromISO); iso(d) <= toISO; d = addDays(d, 1)) rec.push(...recurringOn(iso(d)));
    return { evs, rec };
  }
  function eventsOn(dateStr) {
    const list = allEvents().filter((e) => e.start <= dateStr && e.end >= dateStr);
    return list.concat(recurringOn(dateStr));
  }
  function inAcademicYear(dateStr, monthNum) {
    const d = parseISO(dateStr);
    const y = monthNum >= 3 ? state.settings.year : state.settings.year + 1;
    return d.getMonth() + 1 === monthNum && d.getFullYear() === y;
  }
  const monthYear = (m) => (m >= 3 ? state.settings.year : state.settings.year + 1);

  /* ── 필터 ─────────────────────────────────────────── */
  function matchFilter(e) {
    if (state.deptFilter.size) {
      const names = e.dept && e.dept.length ? e.dept : ["기타"];
      if (!names.some((n) => state.deptFilter.has(n))) return false;
    }
    if (state.query) {
      const q = state.query.toLowerCase();
      const hay = [e.title, (e.dept || []).join(" "), e.owner, e.place, e.target, e.note, e.time].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function isMine(e) {
    const s = state.settings;
    if (!s.myDept && !s.myName) return false;
    if (s.myName && ((e.owner || "").includes(s.myName) || (e.note || "").includes(s.myName))) return true;
    if (s.myDept && (e.dept || []).includes(s.myDept)) return true;
    return false;
  }

  /* ── 외부 자료: 나이스 급식 · 사상구 날씨 · 글자 크게 · 부장 모드 ── */
  function ymd(dateStr) { return dateStr.replace(/-/g, ""); }

  async function getJSON(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || 9000);
    try {
      const res = await fetch(url, { signal: ctl.signal, cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  function cleanDishes(html) {
    return String(html || "")
      .split(/<br\s*\/?>/i)
      .map((s) => String(s)
        .replace(/&nbsp;/g, " ")
        .replace(/\([0-9.,\s]*\)/g, "")
        .replace(/\([가-힣,·\s]{1,10}\)/g, "")
        .replace(/[*@#^~]/g, "")
        .replace(/[()]/g, " ")
        .replace(/\s+/g, " ")
        .trim())
      .filter(Boolean);
  }

  async function loadMeal(dateStr) {
    if (EXT.meal.has(dateStr)) return EXT.meal.get(dateStr);
    if (EXT.mealBusy.has(dateStr)) return null;
    EXT.mealBusy.add(dateStr);
    let val;
    try {
      const url = "https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&pIndex=1&pSize=5"
        + "&ATPT_OFCDC_SC_CODE=" + NEIS.office + "&SD_SCHUL_CODE=" + NEIS.code + "&MLSV_YMD=" + ymd(dateStr);
      const j = await getJSON(url);
      const rows = (j && j.mealServiceDietInfo && j.mealServiceDietInfo[1] && j.mealServiceDietInfo[1].row) || [];
      const row = rows.find((r) => r.MMEAL_SC_CODE === "2") || rows[0];
      val = row
        ? { ok: true, kind: row.MMEAL_SC_NM || "중식", dishes: cleanDishes(row.DDISH_NM), kcal: row.MLSV_FGR ? Math.round(Number(row.MLSV_FGR)) : null }
        : { ok: false, reason: "empty" };
    } catch (e) {
      val = { ok: false, reason: "error" };
    }
    EXT.mealBusy.delete(dateStr);
    EXT.meal.set(dateStr, val);
    return val;
  }

  const WX_STATE = [
    [0, "☀️", "맑음"], [1, "🌤️", "대체로 맑음"], [2, "⛅", "구름 조금"], [3, "☁️", "흐림"],
    [45, "🌫️", "안개"], [48, "🌫️", "안개"], [71, "🌨️", "약한 눈"], [73, "🌨️", "눈"], [75, "❄️", "많은 눈"], [77, "🌨️", "싸락눈"],
    [95, "⛈️", "천둥번개"], [96, "⛈️", "천둥번개"], [99, "⛈️", "천둥번개"],
  ];
  function wxInfo(code) {
    const c = Number(code);
    const hit = WX_STATE.find((x) => x[0] === c);
    if (hit) return { emoji: hit[1], text: hit[2] };
    if (c >= 51 && c <= 57) return { emoji: "🌦️", text: "이슬비" };
    if (c >= 61 && c <= 67) return { emoji: "🌧️", text: "비" };
    if (c >= 80 && c <= 82) return { emoji: "🌦️", text: "소나기" };
    if (c >= 85 && c <= 86) return { emoji: "🌨️", text: "소나기 눈" };
    return { emoji: "🌡️", text: "—" };
  }
  function pmGrade(v) {
    if (v == null || isNaN(v)) return null;
    if (v <= 30) return { label: "좋음", cls: "pm-good" };
    if (v <= 80) return { label: "보통", cls: "pm-mid" };
    if (v <= 150) return { label: "나쁨", cls: "pm-bad" };
    return { label: "매우나쁨", cls: "pm-vbad" };
  }

  async function loadWeather() {
    if (EXT.wx && Date.now() - EXT.wxAt < 10 * 60 * 1000) return EXT.wx;
    if (EXT.wxBusy) return EXT.wx;
    EXT.wxBusy = true;
    const q = "?latitude=" + WX.lat + "&longitude=" + WX.lon + "&timezone=Asia%2FSeoul";
    const pFc = getJSON("https://api.open-meteo.com/v1/forecast" + q
      + "&current=temperature_2m,apparent_temperature,weather_code"
      + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1")
      .catch(() => null);
    const pAq = getJSON("https://air-quality-api.open-meteo.com/v1/air-quality" + q + "&current=pm10,pm2_5")
      .catch(() => null);
    const [fc, aq] = await Promise.all([pFc, pAq]);
    let out = null;
    if (fc && fc.current && fc.current.temperature_2m != null) {
      out = {
        temp: Math.round(fc.current.temperature_2m),
        feels: fc.current.apparent_temperature != null ? Math.round(fc.current.apparent_temperature) : null,
        code: fc.current.weather_code,
        tmax: fc.daily && fc.daily.temperature_2m_max ? Math.round(fc.daily.temperature_2m_max[0]) : null,
        tmin: fc.daily && fc.daily.temperature_2m_min ? Math.round(fc.daily.temperature_2m_min[0]) : null,
        pop: fc.daily && fc.daily.precipitation_probability_max ? fc.daily.precipitation_probability_max[0] : null,
        pm10: aq && aq.current && aq.current.pm10 != null ? aq.current.pm10 : null,
        pm25: aq && aq.current && aq.current.pm2_5 != null ? aq.current.pm2_5 : null,
      };
    } else {
      out = { failed: true };
    }
    EXT.wxBusy = false;
    EXT.wx = out;
    EXT.wxAt = out.failed ? Date.now() - 8 * 60 * 1000 : Date.now();
    return out;
  }

  function mealCardHTML() {
    const ref = state.refDate;
    const dd = parseISO(ref);
    const val = EXT.meal.get(ref);
    const kind = (val && val.ok && val.kind) || "중식";
    const head = `<div class="card-head"><h2>오늘 급식</h2><span class="meta">${esc(kind)} · 12:00</span></div>`;
    let body;
    if (!val) {
      body = `<div class="card-note">급식 식단을 불러오는 중…</div>`;
    } else if (val.ok && val.dishes.length) {
      body = `<ul class="meal-list">${val.dishes.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
        <div class="card-foot">${val.kcal ? val.kcal + " kcal · " : ""}나이스 교육행정정보시스템${dd.getMonth() + 1}.${dd.getDate()}.${WD[dd.getDay()]} 기준</div>`;
    } else {
      const weekend = [0, 6].includes(dd.getDay());
      const msg = weekend ? "주말이라 등록된 급식 식단이 없습니다."
        : val.reason === "error" ? "급식 정보를 불러오지 못했습니다. 잠시 뒤 다시 열어 보세요."
        : "오늘 등록된 급식 식단이 없습니다.";
      body = `<div class="card-note">${msg}</div>`;
    }
    return `<section class="card meal" id="mealCard" aria-label="오늘 급식">${head}${body}</section>`;
  }

  function nowLabel() {
    const d = new Date();
    const h = d.getHours();
    const ampm = h < 12 ? "오전" : "오후";
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${ampm} ${hh}:${pad(d.getMinutes())}`;
  }

  function wxCardHTML() {
    const w = EXT.wx;
    const head = `<div class="card-head"><h2>사상구 날씨</h2><span class="meta">${nowLabel()}</span></div>`;
    let body;
    if (!w) {
      body = `<div class="card-note">날씨를 불러오는 중…</div>`;
    } else if (w.failed) {
      body = `<div class="card-note">날씨 정보를 불러오지 못했습니다. 잠시 뒤 다시 열어 보세요.</div>`;
    } else {
      const s = wxInfo(w.code);
      const pm = pmGrade(w.pm10);
      const bits = [];
      if (w.tmin != null && w.tmax != null) bits.push(`최저 ${w.tmin}° / 최고 ${w.tmax}°`);
      if (w.feels != null) bits.push(`체감 ${w.feels}°`);
      if (w.pop != null) bits.push(`강수 ${w.pop}%`);
      const level = !pm ? 0 : pm.label === "좋음" ? 1 : pm.label === "보통" ? 2 : pm.label === "나쁨" ? 3 : 4;
      const barCls = level <= 1 ? "" : level === 2 ? "mid" : level === 3 ? "bad" : "vbad";
      const bars = [1, 2, 3, 4].map((i) => `<i class="${i <= level ? "on " + barCls : ""}"></i>`).join("");
      body = `<div class="wx-main">
          <span class="wx-temp">${w.temp}°</span>
          <div class="wx-txt"><b>${s.text}</b><span>${bits.join(" · ")}</span></div>
          <span class="wx-ic">${s.emoji}</span>
        </div>
        <div class="wx-pm">
          <span class="k">미세먼지</span>
          <span class="v ${pm ? pm.cls : ""}">${pm ? pm.label + (w.pm10 != null ? " " + Math.round(w.pm10) : "") : "—"}</span>
          <span class="pmbar" aria-hidden="true">${bars}</span>
        </div>`;
    }
    return `<section class="card wx" id="wxCard" aria-label="${WX.place} 날씨">${head}${body}</section>`;
  }

  function paintInfo() {
    const m = $("#mealCard");
    if (m) m.outerHTML = mealCardHTML();
    const w = $("#wxCard");
    if (w) w.outerHTML = wxCardHTML();
  }

  async function refreshInfo(force) {
    const ref = state.refDate;
    if (force) EXT.meal.delete(ref);
    const needMeal = !EXT.meal.has(ref) && !EXT.mealBusy.has(ref);
    const needWx = !EXT.wx || !!EXT.wx.failed;
    if (!needMeal && !needWx) return;
    const jobs = [];
    if (needMeal) jobs.push(loadMeal(ref));
    if (needWx) jobs.push(loadWeather());
    try { await Promise.all(jobs); } catch (e) {}
    if (ref === state.refDate) paintInfo();
  }

  /* 마감 강조: 시험·성적·생기부 등 마감 성격 일정이 D-3 이내 */
  const DEADLINE_RE = /(시험|평가|성적|생기부|생활기록부|지필|수행|고사|학기말|마감|제출|사정회|기재)/;
  function deadlineDays(e, refISO) {
    if (!e) return null;
    const text = (e.title || "") + " " + (e.note || "");
    const hit = e.kind === "평가" || (e.kind !== "휴업" && e.kind !== "방학" && DEADLINE_RE.test(text));
    if (!hit) return null;
    const diff = Math.round((parseISO(e.start) - parseISO(refISO || todayISO())) / 86400000);
    if (diff < 0 || diff > 3) return null;
    return diff;
  }
  function deadlineBadge(e, refISO, cls) {
    const d = deadlineDays(e, refISO);
    if (d == null) return "";
    return `<span class="${cls || "dl-badge"}">${d === 0 ? "오늘 마감" : "마감 D-" + d}</span>`;
  }

  /* 글자 크게 */
  function applyBigText(on, persist) {
    state.bigText = !!on;
    document.body.classList.toggle("big-text", state.bigText);
    const b = $("#btnBigText");
    if (b) {
      b.classList.toggle("is-on", state.bigText);
      b.setAttribute("aria-pressed", state.bigText ? "true" : "false");
      b.title = state.bigText ? "기본 글자 크기로 되돌리기" : "글자를 크고 진하게 (설정이 이 브라우저에 저장됩니다)";
    }
    if (persist) save(KEYS.big, state.bigText);
  }

  /* ── 권한: 주소 파라미터로만 결정 (PIN 없음) ──────────
     ?mode=leader  → 교무부장 총괄
     ?dept=부서명  → 그 부서 부서장
     파라미터 없음 → 일반 교직원(읽기) */
  const ROLE_LABEL = { leader: "교무부장 총괄 모드", dept: "부서장 모드", staff: "일반 교직원 (읽기)" };
  function normDept(v) {
    const q = String(v || "").replace(/\s+/g, "");
    if (!q) return "";
    const names = DATA.depts.map((d) => d.name).filter((n) => n !== "전교원");
    if (names.indexOf(q) >= 0) return q;
    const withBu = /부$/.test(q) ? q : q + "부";
    if (names.indexOf(withBu) >= 0) return withBu;
    const stem = q.replace(/부$/, "");
    return names.find((n) => n.replace(/부$/, "").indexOf(stem) >= 0) || "";
  }
  function roleInfo() {
    let mode = "", dept = "";
    try {
      const p = new URLSearchParams(location.search);
      mode = (p.get("mode") || "").toLowerCase();
      dept = p.get("dept") || "";
    } catch (e) {}
    if (mode === "leader" || mode === "admin") return { kind: "leader", dept: "", label: ROLE_LABEL.leader, raw: "" };
    const d = normDept(dept);
    if (d) return { kind: "dept", dept: d, label: d + " " + ROLE_LABEL.dept, raw: dept };
    return { kind: "staff", dept: "", label: ROLE_LABEL.staff, raw: dept };
  }
  function isLeader() { return state.role.kind === "leader" || state.role.kind === "dept"; }

  function canManageNotice(n) {
    if (state.role.kind === "leader") return true;
    if (state.role.kind !== "dept" || !n) return false;
    const own = state.role.dept;
    if (n.dept) return n.dept === own;
    return String(n.author || "").indexOf(own) >= 0;
  }

  function applyLeaderMode() {
    state.role = roleInfo();
    state.leader = isLeader();
    $$("[data-leader-only]").forEach((el) => { el.hidden = !state.leader; });
    /* 교무 도우미는 교무부장(?mode=leader)에만 — 부서장(?dept=)·일반 화면에는 아예 없다 */
    $$("[data-owner-only]").forEach((el) => { el.hidden = state.role.kind !== "leader"; });
    document.body.classList.toggle("is-leader", state.leader);
    document.body.classList.toggle("is-dept", state.role.kind === "dept");
    document.body.classList.toggle("is-staff", state.role.kind === "staff");
    document.body.dataset.role = state.role.kind;
    const chip = $("#chipLeader");
    if (chip) {
      // 일반 교직원 화면에서는 권한 표시를 숨깁니다(주소에 ?dept= / ?mode=leader 일 때만)
      chip.hidden = state.role.kind === "staff";
      chip.textContent = state.role.kind === "leader" ? "교무부장" : state.role.dept + " 부서장";
      chip.title = state.role.kind === "leader"
        ? "주소 ?mode=leader — 전체 부서 작성/수정/삭제 + 부장회의 뷰"
        : "주소 ?dept=" + state.role.dept + " — 본인 부서만 작성/수정 + 부장회의 뷰 열람";
    }
    if (!state.leader && state.mode === "meeting") setMode("today");
    if (state.role.kind !== "leader" && state.mode === "helper") setMode("today");
    if (state.role.raw && state.role.kind === "staff") toast("부서명을 찾지 못해 읽기 전용으로 열었습니다: " + state.role.raw);
    // 공지판·v4 모듈에 권한을 알립니다
    try {
      document.dispatchEvent(new CustomEvent("jurye:leader", { detail: { leader: state.leader, role: state.role.kind, dept: state.role.dept } }));
    } catch (e) {}
  }

  window.JURYEE_ROLE = {
    info: () => state.role,
    isLeader: () => state.role.kind === "leader",
    isDept: () => state.role.kind === "dept",
    canWrite: () => state.role.kind !== "staff",
    myDept: () => state.role.dept,
    canManageNotice,
    normDept,
  };

  /* ── 오늘 탭 (공지 + 오른쪽 위젯) ─────────────────── */
  function renderToday() {
    const d = parseISO(state.refDate);
    const tt = $("#topToday");
    if (tt) tt.textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`;
    const title = $("#brandName");
    if (title) title.textContent = String(state.settings.school || DATA.school.name).replace(/\s*학교$/, "") + " 스마트 교무실";
    const crest = $("#brandCrest");
    if (crest) crest.textContent = String(state.settings.school || "주례중학교").slice(0, 1) || "주";
    const mealHost = $("#mealHost");
    if (mealHost) mealHost.innerHTML = mealCardHTML();
    const wxHost = $("#wxHost");
    if (wxHost) wxHost.innerHTML = wxCardHTML();
    const weekHost = $("#weekHost");
    if (weekHost) weekHost.innerHTML = weekCardHTML();
    refreshInfo();
  }

  /* 이번 주(오늘부터) 핵심 일정 3건 */
  function weekCardHTML() {
    const ref = state.refDate;
    const d = parseISO(ref);
    const sunday = iso(addDays(d, (7 - d.getDay()) % 7));
    const items = [];
    const seen = new Set();
    for (let i = 0; i < 10 && items.length < 3; i++) {
      const ds = iso(addDays(d, i));
      eventsOn(ds).forEach((e) => {
        const key = e.id + "@" + ds;
        if (seen.has(key)) return;
        seen.add(key);
        if (items.length < 3) items.push({ e, ds });
      });
    }
    const withinWeek = items.length ? items[items.length - 1].ds <= sunday : true;
    const head = `<div class="card-head"><h2>${withinWeek ? "이번 주 핵심 일정" : "앞으로의 핵심 일정"}</h2><button class="link" data-goto="timeline" type="button">학사일정 ›</button></div>`;
    const rows = items
      .map(({ e, ds }) => {
        const dd = parseISO(ds);
        const isToday = ds === ref;
        const meta = [e.time, (e.dept || []).filter((x) => x !== "전교원").join("·")].filter(Boolean).join(" · ");
        const attrs = e.recurring
          ? `data-goto="timeline" data-date="${ds}"`
          : `data-ev="${esc(e.id)}" data-date="${ds}"`;
        return `<button class="ev-row" type="button" ${attrs}>
          <span class="ev-day ${isToday ? "is-today" : ""}">${isToday ? "오늘" : `${pad(dd.getMonth() + 1)}.${pad(dd.getDate())}`}<small>${isToday ? `${pad(dd.getMonth() + 1)}.${pad(dd.getDate())}` : WD[dd.getDay()]}</small></span>
          <span class="ev-body"><b>${esc(e.title)}</b><span>${esc(meta || e.kind || "일정")}</span></span>
        </button>`;
      })
      .join("");
    const dday = ddayLabel(ref);
    return `<section class="card wk" aria-label="핵심 일정">${head}
      ${rows || `<div class="wk-empty">오늘부터 열흘 안에 잡힌 일정이 없습니다.</div>`}
      ${dday ? `<div class="wk-dday">${esc(dday)}</div>` : ""}
    </section>`;
  }

  /* 학사일정 탭 — 내 업무 · 협의사항 */
  function renderMyPanels() {
    const host = $("#myWorkHost");
    if (!host) return;
    const ref = state.refDate;
    const d = parseISO(ref);
    const m = d.getMonth() + 1;
    const mon = mondayOf(d);
    const weekDays = Array.from({ length: 7 }, (_, i) => iso(addDays(mon, i)));
    const weekEvents = [];
    weekDays.forEach((ds) => eventsOn(ds).forEach((e) => weekEvents.push({ ...e, _date: ds })));
    const mineWeek = weekEvents.filter((e) => isMine(e));
    const d7 = iso(addDays(d, 7));
    const mineD7 = allEvents().filter((e) => e.start >= ref && e.start <= d7 && isMine(e));
    const autoNotes = monthNotes(m);
    const customNotes = state.notes[monthKey(m)] || [];
    const hasMe = state.settings.myDept || state.settings.myName;

    const notesHtml =
      autoNotes.length || customNotes.length
        ? [
            ...autoNotes.map((t, i) => `<li><span class="num">${i + 1}</span><span>${t}</span></li>`),
            ...customNotes.map(
              (t, i) => `<li><span class="num">${autoNotes.length + i + 1}</span><span>${esc(t)}</span>
              <button class="x" type="button" data-delnote="${i}" title="지우기">✕</button></li>`
            ),
          ].join("")
        : `<li class="b-empty">이달 협의사항이 아직 없습니다.</li>`;

    const mineHtml = hasMe
      ? mineItems(mineWeek, mineD7) || `<div class="b-empty">이번 주·D-7에 내 이름으로 잡힌 일정은 없습니다.</div>`
      : `<div class="b-empty">부서·이름을 정하면 <b>이번 주 내 업무</b>와 <b>D-7 마감</b>만 여기에 먼저 모입니다.</div>
         <div class="row-btns" style="margin-top:8px"><button class="btn btn-soft btn-xs" id="btnOpenSettings" type="button">내 부서·이름 정하기</button></div>`;

    host.innerHTML = `
      <section class="panel">
        <div class="panel-head">
          <h3>${hasMe ? esc(myLabel()) + " 업무" : "내 업무 모아보기"}</h3>
          <span class="cnt">이번 주 · D-7</span>
          <span class="spacer"></span>
          <span class="ref-date">기준일
            <input type="date" id="refDateInput" value="${ref}" min="${state.settings.year}-03-01" max="${state.settings.year + 1}-02-28">
            <button class="btn btn-ghost btn-xs" id="refToday" type="button">오늘로</button>
          </span>
        </div>
        <ul class="b-list scroll">${mineHtml}</ul>
      </section>
      <section class="panel">
        <div class="panel-head"><h3>${m}월 협의사항</h3><span class="cnt">교육계획서 + 직접 추가</span></div>
        <ul class="b-notes scroll">${notesHtml}</ul>
        <div class="note-add">
          <input id="noteInput" maxlength="90" placeholder="협의사항 한 줄 추가">
          <button class="btn btn-soft btn-xs" id="noteAdd" type="button">추가</button>
        </div>
      </section>`;
  }

  /* 기존 호출부 호환 */
  function renderBriefing() {
    renderToday();
    renderMyPanels();
  }
  function myLabel() {
    const s = state.settings;
    if (s.myName && s.myDept) return `${s.myDept} ${s.myName}`;
    return s.myName || s.myDept || "내";
  }

  // 이번 주 내 업무 + 앞으로 7일 마감 일정 (중복 제거)
  function mineItems(weekList, d7List) {
    const seen = new Set();
    const out = [];
    (weekList || [])
      .filter((e) => !e.recurring)
      .sort((a, b) => a._date.localeCompare(b._date))
      .forEach((e) => {
        if (seen.has(e.id + e._date)) return;
        seen.add(e.id + e._date);
        out.push(briefItem(e, e._date, true));
      });
    (d7List || []).forEach((e) => {
      if (seen.has(e.id + e.start)) return;
      seen.add(e.id + e.start);
      out.push(briefItem(e, e.start, true, true));
    });
    return out.slice(0, 7).join("");
  }

  function briefItem(e, dateStr, mine, dday) {
    const dd = parseISO(dateStr);
    const meta = [e.time, e.place, (e.dept || []).join("·")].filter(Boolean).join(" · ");
    const tag = e.kind === "휴업" || e.kind === "방학" ? "🏖️" : e.kind === "평가" ? "📝" : e.kind === "회의" ? "👥" : "📅";
    const isMineRow = mine && isMine(e);
    const dl = deadlineBadge(e, state.refDate);
    return `<li class="b-item ${isMineRow ? "mine" : ""} ${dl ? "is-deadline" : ""}" data-ev="${esc(e.id)}" data-date="${dateStr}">
      <span class="d">${dd.getMonth() + 1}.${dd.getDate()}</span>
      <span class="t">${tag} ${esc(e.title)}${dl}${isMineRow ? '<span class="mine-badge">내 일</span>' : ""}
        <span class="m">${esc(meta)}</span></span></li>`;
  }

  function ddayLabel(ref) {
    const evs = allEvents().filter((e) => e.start >= ref && e.kind !== "방학" && (e.kind === "평가" || e.kind === "행사"));
    if (!evs.length) return "";
    const next = evs[0];
    const diff = Math.round((parseISO(next.start) - parseISO(ref)) / 86400000);
    if (diff === 0) return `오늘 · ${next.title}`;
    return `다음 큰 일정 D-${diff} · ${next.title}`;
  }

  function monthNotes(m) {
    const y = monthYear(m);
    const out = [];
    const evs = allEvents()
      .filter((e) => {
        const d = parseISO(e.start);
        return d.getMonth() + 1 === m && d.getFullYear() === y;
      })
      .filter((e) => ["평가", "휴업", "행사", "방학"].includes(e.kind));
    const fmt = (e) => {
      const s = parseISO(e.start), t = parseISO(e.end);
      const range = e.start === e.end ? `${s.getMonth() + 1}.${s.getDate()}.(${WD[s.getDay()]})` : `${s.getMonth() + 1}.${s.getDate()}.~${t.getMonth() + 1}.${t.getDate()}.`;
      return `${range} <b>${esc(e.title)}</b>${e.dept && e.dept[0] !== "전교원" ? " — " + esc(e.dept.join("·")) : ""}`;
    };
    const exams = evs.filter((e) => e.kind === "평가");
    const offs = evs.filter((e) => e.kind === "휴업" || e.kind === "방학");
    const acts = evs.filter((e) => e.kind === "행사" && !/^입학식|개학|여름방학식/.test(e.title));
    if (exams.length) out.push(exams.map(fmt).join("<br>"));
    if (acts.length) out.push(acts.slice(0, 3).map(fmt).join("<br>"));
    if (offs.length) out.push(offs.map(fmt).join("<br>"));
    const rec = DATA.recurring.filter((r) => r.kind === "monthly");
    out.push(`매주 금요일 09:00 <b>부장회의</b> · 매월 1~4주 수요일 15:30 자체연수·교과협의회·전문적학습공동체·학년협의회`);
    return out;
  }

  function monthKey(m) { return `${monthYear(m)}-${pad(m)}`; }

  /* ── 타임라인 ─────────────────────────────────────── */
  function scrollToToday() {
    const el = document.querySelector(".day-row.is-today");
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function renderTimeline() {
    const tabs = [{ k: "all", label: "전체" }].concat(
      ACADEMIC_MONTHS.map((m) => ({ k: String(m), label: m + "월" }))
    );
    const counts = {};
    allEvents().forEach((e) => {
      const d = parseISO(e.start);
      counts[d.getMonth() + 1] = (counts[d.getMonth() + 1] || 0) + 1;
    });
    $("#monthTabs").innerHTML = tabs
      .map((t) => `<button class="mt ${state.month === t.k ? "is-active" : ""}" data-month="${t.k}">${t.label}${t.k === "all" ? "" : `<span class="mt-n"> ${counts[Number(t.k)] || 0}</span>`}</button>`)
      .join("");
    renderDeptChips();

    const host = $("#timeline");
    const evs = allEvents().filter((e) => (state.month === "all" ? true : inAcademicYear(e.start, Number(state.month))));
    const shown = evs.filter(matchFilter);

    if (!shown.length) {
      host.innerHTML = `<div class="b-card month-empty">이 조건에 맞는 일정이 없습니다.<br>검색어나 부서 필터를 지워 보세요.</div>`;
      return;
    }
    // 날짜별 묶기
    const byDate = new Map();
    shown.forEach((e) => {
      for (let d = parseISO(e.start); iso(d) <= e.end; d = addDays(d, 1)) {
        const k = iso(d);
        if (state.month !== "all" && !inAcademicYear(k, Number(state.month))) continue;
        if (!byDate.has(k)) byDate.set(k, []);
        byDate.get(k).push(e);
      }
    });
    let dates = Array.from(byDate.keys()).sort();
    if (!state.onlyEvents) {
      // 행사 없는 날도 평일만 채우기
      const months = state.month === "all" ? ACADEMIC_MONTHS : [Number(state.month)];
      months.forEach((m) => {
        const y = monthYear(m);
        const last = new Date(y, m, 0).getDate();
        for (let day = 1; day <= last; day++) {
          const d = new Date(y, m - 1, day);
          if (d.getDay() === 0 || d.getDay() === 6) continue;
          const k = iso(d);
          if (!byDate.has(k)) byDate.set(k, []);
        }
      });
      dates = Array.from(byDate.keys()).sort();
    }

    let html = "";
    let lastMonth = null;
    dates.forEach((ds) => {
      const dd = parseISO(ds);
      const m = dd.getMonth() + 1;
      if (state.month === "all" && m !== lastMonth) {
        html += `<div class="month-sep">${dd.getFullYear()}년 ${m}월</div>`;
        lastMonth = m;
      }
      const list = byDate.get(ds).filter(matchFilter).sort((a, b) => a.title.localeCompare(b.title));
      if (state.onlyEvents && !list.length) return;
      const isToday = ds === todayISO();
      html += `<div class="day-row ${isToday ? "is-today" : ""} ${[0, 6].includes(dd.getDay()) ? "is-weekend" : ""}">
        <div class="day-date"><div class="n">${dd.getDate()}</div><div class="wd">${m}월 ${WD[dd.getDay()]}요일</div>${isToday ? '<span class="tag-today">오늘</span>' : ""}</div>
        <div class="ev-grid">${list.length ? list.map(eventCard).join("") : '<div class="ev-empty">—</div>'}</div>
      </div>`;
    });
    host.innerHTML = html;
  }

  function eventCard(e) {
    const meta = deptMeta((e.dept && e.dept[0]) || "기타");
    const badges = [];
    if (e.dept && e.dept.length) badges.push(`<span class="bdg bdg-dept" style="background:${meta.softColor};color:${meta.color}">${esc(e.dept.join(" · "))}</span>`);
    if (e.target) badges.push(`<span class="bdg bdg-target">${esc(e.target)}</span>`);
    if (e.kind) badges.push(`<span class="bdg bdg-kind">${esc(e.kind)}</span>`);
    const dl = deadlineBadge(e, todayISO());
    if (dl) badges.push(dl.replace('class="dl-badge"', 'class="bdg bdg-dl"'));
    const metas = [];
    if (e.owner) metas.push(`<span>👤 ${esc(e.owner)}</span>`);
    if (e.place) metas.push(`<span>📍 ${esc(e.place)}</span>`);
    if (e.time) metas.push(`<span>🕘 ${esc(e.time)}</span>`);
    return `<article class="ev" data-ev="${esc(e.id)}" style="--c:${meta.color}">
      <div class="ev-title">${esc(e.title)}</div>
      ${metas.length ? `<div class="ev-meta">${metas.join("")}</div>` : ""}
      <div class="ev-badges">${badges.join("")}${e.source === "import" ? '<span class="bdg bdg-target">시트</span>' : ""}</div>
    </article>`;
  }

  function renderDeptChips() {
    const names = uniq(allEvents().flatMap((e) => (e.dept && e.dept.length ? e.dept : ["기타"])));
    const order = DATA.depts.map((d) => d.name);
    const rank = (n) => { const i = order.indexOf(n); return i < 0 ? 98 + (n === "기타" ? 1 : 0) : i; };
    names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    $("#deptChips").innerHTML =
      `<button class="dchip ${state.deptFilter.size ? "" : "is-on"}" data-dept="__all" style="${state.deptFilter.size ? "" : "background:#1B2140;color:#fff"}">전체</button>` +
      names
        .map((n) => {
          const m = deptMeta(n);
          const on = state.deptFilter.has(n);
          return `<button class="dchip ${on ? "is-on" : ""}" data-dept="${esc(n)}" style="${on ? `background:${m.color};color:#fff` : ""}"><i style="background:${m.color}"></i>${esc(n)}</button>`;
        })
        .join("");

    // 내 자리 선택기
    const md = $("#myDeptSel");
    md.innerHTML = `<option value="">부서</option>` + DATA.depts.map((d) => `<option value="${esc(d.name)}" ${state.settings.myDept === d.name ? "selected" : ""}>${esc(d.name)}</option>`).join("");
    const mn = $("#myNameSel");
    const opts = DATA.members.map((m) => `<option value="${esc(m.name)}" data-dept="${esc(m.dept)}" ${state.settings.myName === m.name && state.settings.myDept === m.dept ? "selected" : ""}>${esc(m.name)} · ${esc(m.dept.replace("부", ""))} ${esc(m.role)}</option>`).join("");
    mn.innerHTML = `<option value="">이름</option>` + opts;
    if (state.settings.myName && !DATA.members.some((m) => m.name === state.settings.myName)) {
      mn.innerHTML += `<option value="${esc(state.settings.myName)}" selected>${esc(state.settings.myName)}</option>`;
    }
  }

  /* ── 부장회의 뷰 ───────────────────────────────────── */
  function renderMeeting() {
    const base = mondayOf(parseISO(state.refDate));
    const start = addDays(base, state.weekOffset * 7);
    const days = Array.from({ length: 7 }, (_, i) => iso(addDays(start, i)));
    const end = days[6];
    const s = parseISO(days[0]), e = parseISO(end);
    $("#weekLabel").textContent = `${s.getFullYear()}년 ${s.getMonth() + 1}월 ${s.getDate()}일(${WD[s.getDay()]}) ~ ${e.getMonth() + 1}월 ${e.getDate()}일(${WD[e.getDay()]})`;
    $("#weekLabel").dataset.from = days[0];
    $("#weekLabel").dataset.to = end;

    const m = s.getMonth() + 1;
    const evs = [];
    days.forEach((ds) => eventsOn(ds).forEach((ev) => evs.push({ ...ev, _date: ds })));

    const byDept = new Map();
    DATA.depts.forEach((d) => byDept.set(d.name, []));
    evs.forEach((ev) => {
      const names = ev.dept && ev.dept.length ? ev.dept : ["전교원"];
      names.forEach((n) => {
        if (!byDept.has(n)) byDept.set(n, []);
        byDept.get(n).push(ev);
      });
    });

    const head = `<div class="mtg-head">
      <h2>🗂️ ${s.getMonth() + 1}월 ${Math.ceil(s.getDate() / 7)}주 부장회의 자료</h2>
      <p>부서별 이번 주 업무와 부서 계획 중 이달 항목을 모았습니다. 각 항목의 <b>교감 확인</b>·<b>교장 협의</b>를 체크하고 메모를 남긴 뒤 <b>인쇄용 1장 요약</b>으로 종이 회의자료를 만드세요.</p>
    </div>`;

    const monthEvs = allEvents().filter((e) => {
      const dd = parseISO(e.start);
      return dd.getMonth() + 1 === m && dd.getFullYear() === s.getFullYear() && (e.start < days[0] || e.start > end);
    });

    const blocks = Array.from(byDept.entries())
      .filter(([name]) => name !== "전교원" || byDept.get("전교원").length)
      .map(([name, list]) => {
        const meta = deptMeta(name);
        const items = list
          .sort((a, b) => a._date.localeCompare(b._date))
          .map((ev) => meetingItem(ev))
          .join("");
        const later = monthEvs
          .filter((e) => (e.dept || []).includes(name) && !(name === "전교원" && !(e.dept || []).length))
          .sort((a, b) => a.start.localeCompare(b.start))
          .slice(0, 5)
          .map((e) => {
            const dd = parseISO(e.start);
            return `<li>${dd.getMonth() + 1}.${dd.getDate()}(${WD[dd.getDay()]}) ${esc(e.title)}</li>`;
          })
          .join("");
        const plan = DATA.tasks
          .filter((t) => t.dept === name && (t.months.includes(m) || t.flags.includes("연중") || t.flags.includes("매월")))
          .slice(0, 10)
          .map((t) => `<li>${esc(t.item)} <span>${esc(t.when || "")}</span></li>`)
          .join("");
        const planBlock = plan
          ? `<details class="mtg-plan" ${list.length ? "" : "open"}><summary>${m}월 부서 계획 업무 (교육계획서)</summary><ul>${plan}</ul></details>`
          : "";
        const laterBlock = later
          ? `<div class="mtg-plan later"><h4>이번 달 남은 일정</h4><ul>${later}</ul></div>`
          : "";
        return `<section class="mtg-dept">
          <header><i style="background:${meta.color}"></i><b>${esc(name)}</b><span class="boss">${bossOf(name) ? "부장 " + esc(bossOf(name)) : "부서 공통"} · 이번 주 ${list.filter((x) => !x.recurring).length}건</span></header>
          <div class="mtg-body">
            ${items || '<div class="mtg-empty">이번 주 이 부서에 잡힌 일정이 없습니다. 아래 이달 계획·남은 일정을 확인하세요.</div>'}
            ${laterBlock}
            ${planBlock}
          </div>
        </section>`;
      })
      .join("");

    $("#meeting").innerHTML = head + blocks;
  }

  function meetingItem(ev) {
    const dd = parseISO(ev._date);
    const key = ev.id + "@" + ev._date;
    const ck = state.checks[key] || {};
    const memo = state.memos[key] || "";
    return `<div class="mtg-item">
      <div>
        <div class="tt">${esc(ev.title)}${deadlineBadge(ev, todayISO())}</div>
        <div class="mm">${dd.getMonth() + 1}.${dd.getDate()}(${WD[dd.getDay()]}) ${[ev.time, ev.place, ev.target, ev.owner].filter(Boolean).map(esc).join(" · ")}
        ${ev.recurring ? " · 반복 일정" : ""}${ev.source === "import" ? " · 시트" : ""}</div>
      </div>
      <div class="ctl">
        <label class="chk ${ck.vice ? "is-on" : ""}"><input type="checkbox" data-ck="${esc(key)}" data-role="vice" ${ck.vice ? "checked" : ""}>교감</label>
        <label class="chk ${ck.chief ? "is-on" : ""}"><input type="checkbox" data-ck="${esc(key)}" data-role="chief" ${ck.chief ? "checked" : ""}>교장</label>
        <input class="memo-in" data-memo="${esc(key)}" value="${esc(memo)}" placeholder="협의 메모">
      </div>
    </div>`;
  }

  /* ── 시트 표 뷰 ───────────────────────────────────── */
  function renderSheet() {
    const m = state.sheetMonth || parseISO(state.refDate).getMonth() + 1;
    state.sheetMonth = m;
    const y = monthYear(m);
    $("#monthTabsSheet").innerHTML = ACADEMIC_MONTHS.map(
      (mm) => `<button class="mt ${m === mm ? "is-active" : ""}" data-smonth="${mm}">${mm}월</button>`
    ).join("");

    const cols = DATA.depts.filter((d) => d.name !== "전교원").map((d) => d.name);
    const evs = allEvents().filter((e) => {
      const d = parseISO(e.start);
      return d.getMonth() + 1 === m && d.getFullYear() === y;
    });
    const last = new Date(y, m, 0).getDate();
    let rows = "";
    for (let day = 1; day <= last; day++) {
      const d = new Date(y, m - 1, day);
      const ds = iso(d);
      const wd = d.getDay();
      const dayEvs = evs.filter((e) => e.start <= ds && e.end >= ds);
      const cells = cols
        .map((c) => {
          const list = dayEvs.filter((e) => (e.dept && e.dept.length ? e.dept.includes(c) : false));
          return `<td class="cell" data-add="${ds}" data-dept="${esc(c)}">${list
            .map((e) => `<span class="mini" data-ev="${esc(e.id)}" style="--c:${deptMeta(c).color}">${esc(e.title)}</span>`)
            .join("")}</td>`;
        })
        .join("");
      const common = dayEvs.filter((e) => (e.dept || []).includes("전교원")).map((e) => e.title);
      rows += `<tr class="${wd === 0 ? "sun" : wd === 6 ? "sat" : ""}">
        <td class="c-day">${day}</td><td class="c-wd">${WD[wd]}</td>${cells}
        <td class="cell" data-add="${ds}" data-dept="전교원">${common.map((t) => `<span class="mini" style="--c:#94A3B8">${esc(t)}</span>`).join("")}</td>
      </tr>`;
    }
    const bossRow = cols
      .map((c) => {
        const key = `boss:${y}-${pad(m)}:${c}`;
        const on = state.checks[key] && state.checks[key].vice;
        return `<td class="chk-row"><label class="boss-cell"><input type="checkbox" data-boss="${esc(key)}" ${on ? "checked" : ""}>${esc(bossOf(c) || "")}</label></td>`;
      })
      .join("");

    $("#sheet").innerHTML = `<table class="sheet">
      <thead>
        <tr>
          <th>일</th><th>요일</th>
          ${cols.map((c) => `<th><span class="th-c"><i style="background:${deptMeta(c).color}"></i>${esc(c)}</span></th>`).join("")}
          <th><span class="th-c"><i style="background:#94A3B8"></i>전교원·공통</span></th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><th colspan="2">부장확인</th>${bossRow}<td class="chk-row"></td></tr></tfoot>
    </table>`;
  }

  /* ── 화면 전환 ─────────────────────────────────────── */
  const VIEWS = ["today", "timeline", "sheet", "meeting", "helper", "forms", "survey"];
  // 상단 탭 하이라이트는 학사일정 탭이 타임라인·시트 표를 함께 담당합니다.
  const TAB_OF = { today: "today", timeline: "timeline", sheet: "timeline", forms: "forms", survey: "survey", meeting: "meeting", helper: "helper" };
  function setMode(mode) {
    if (!VIEWS.includes(mode)) mode = "today";
    if (mode === "meeting" && !state.leader) mode = "today";
    if (mode === "helper" && state.role.kind !== "leader") mode = "today";
    state.mode = mode;
    $$(".tab[data-mode]").forEach((b) => b.classList.toggle("is-on", b.dataset.mode === (TAB_OF[mode] || mode)));
    $$(".seg[data-sub]").forEach((b) => b.classList.toggle("is-on", b.dataset.sub === mode));
    VIEWS.forEach((v) => { const el = $("#view-" + v); if (el) el.hidden = v !== mode; });
    if (mode === "today") renderToday();
    if (mode === "timeline") { renderTimeline(); renderMyPanels(); }
    if (mode === "meeting") renderMeeting();
    if (mode === "sheet") renderSheet();
    if (mode === "forms" || mode === "survey" || mode === "helper") {
      try { document.dispatchEvent(new CustomEvent("jurye:mode", { detail: { mode } })); } catch (e) {}
    }
    if (mode !== "today") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderAll() {
    renderBriefing();
    if (state.mode === "timeline") renderTimeline();
    if (state.mode === "meeting") renderMeeting();
    if (state.mode === "sheet") renderSheet();
    if (state.mode === "forms" || state.mode === "survey" || state.mode === "helper") {
      try { document.dispatchEvent(new CustomEvent("jurye:mode", { detail: { mode: state.mode } })); } catch (e) {}
    }
  }

  /* ── 토스트 ───────────────────────────────────────── */
  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("is-on"), 2400);
  }

  /* ── 이벤트 모달 ───────────────────────────────────── */
  let editing = null;

  function openEvent(ev, prefill) {
    editing = ev || null;
    $("#eventModalTitle").textContent = ev ? "일정 수정" : "일정 추가";
    $("#btnDelete").hidden = !ev || (ev.source === "recurring");
    const p = prefill || {};
    $("#fStart").value = ev ? ev.start : p.date || state.refDate;
    $("#fEnd").value = ev ? (ev.end !== ev.start ? ev.end : "") : "";
    $("#fTitle").value = ev ? ev.title : "";
    $("#fOwner").value = ev ? ev.owner : "";
    $("#fTime").value = ev ? ev.time : "";
    $("#fPlace").value = ev ? ev.place : "";
    $("#fTarget").value = ev ? ev.target : "";
    $("#fKind").value = ev ? ev.kind : "행사";
    $("#fNote").value = ev ? ev.note : "";
    const sel = new Set(ev ? ev.dept : p.dept ? [p.dept] : state.settings.myDept ? [state.settings.myDept] : []);
    $("#fDepts").innerHTML = DATA.depts
      .map((d) => `<label style="${sel.has(d.name) ? `background:${d.softColor};border-color:${d.color}` : ""}"><input type="checkbox" value="${esc(d.name)}" ${sel.has(d.name) ? "checked" : ""}>${esc(d.name)}</label>`)
      .join("");
    $("#formMsg").textContent = "";
    $("#modalEvent").hidden = false;
    setTimeout(() => $("#fTitle").focus(), 30);
  }

  function closeModals() {
    $("#modalEvent").hidden = true;
    $("#modalSettings").hidden = true;
    editing = null;
  }

  function saveEvent(e) {
    e.preventDefault();
    const start = $("#fStart").value;
    const end = $("#fEnd").value || start;
    const title = $("#fTitle").value.trim();
    if (!start || !title) { $("#formMsg").textContent = "날짜와 제목을 채워 주세요."; return; }
    if (end < start) { $("#formMsg").textContent = "마치는 날이 시작일보다 빠릅니다."; return; }
    const dept = $$("#fDepts input:checked").map((i) => i.value);
    const data = {
      id: editing ? editing.id : uid(),
      start, end, title,
      dept: dept.length ? dept : ["전교원"],
      owner: $("#fOwner").value.trim(),
      time: $("#fTime").value.trim(),
      place: $("#fPlace").value.trim(),
      target: $("#fTarget").value.trim(),
      kind: $("#fKind").value,
      note: $("#fNote").value.trim(),
      source: editing && editing.source === "import" ? "import" : editing && editing.source === "plan" ? "plan" : "user",
    };
    if (editing) {
      if (editing.recurring) {
        toast("반복 일정은 교육계획서 기준이라 그대로 둡니다.");
        closeModals();
        return;
      }
      const idx = state.custom.findIndex((x) => x.id === editing.id);
      if (idx >= 0) state.custom[idx] = data; else state.custom.push(data);
    } else {
      state.custom.push(data);
    }
    save(KEYS.custom, state.custom);
    closeModals();
    renderAll();
    toast(editing ? "일정을 고쳤습니다." : "일정을 추가했습니다.");
  }

  function deleteEvent() {
    if (!editing) return;
    if (!confirm(`「${editing.title}」 일정을 지울까요?`)) return;
    const inCustom = state.custom.findIndex((x) => x.id === editing.id);
    if (inCustom >= 0) state.custom.splice(inCustom, 1);
    const base = [...DATA.events, ...state.imported].some((x) => x.id === editing.id);
    if (base) state.hidden.add(editing.id);
    save(KEYS.custom, state.custom);
    save(KEYS.hidden, Array.from(state.hidden));
    closeModals();
    renderAll();
    toast("일정을 지웠습니다.");
  }

  /* ── 메신저 공지 ───────────────────────────────────── */
  async function copyMessage() {
    try { await refreshInfo(false); } catch (e) {}
    const ref = state.refDate;
    const d = parseISO(ref);
    const today = eventsOn(ref).filter((e) => !e.recurring);
    const mon = mondayOf(d);
    const week = [];
    for (let i = 0; i < 7; i++) {
      const ds = iso(addDays(mon, i));
      eventsOn(ds).filter((e) => !e.recurring).forEach((e) => week.push({ e, ds }));
    }
    const lines = [];
    lines.push(`[${state.settings.school}] ${d.getMonth() + 1}월 ${d.getDate()}일(${WD[d.getDay()]}) 오늘의 학사일정`);
    if (today.length) today.forEach((e) => lines.push(`· ${e.title}${e.time ? " " + e.time : ""}${e.place ? " / " + e.place : ""}${e.dept.length ? " (" + e.dept.join("·") + ")" : ""}`));
    else lines.push("· 오늘은 등록된 학사일정이 없습니다.");
    lines.push("");
    lines.push(`▸ 이번 주(${parseISO(iso(mon)).getMonth() + 1}.${parseISO(iso(mon)).getDate()}~)`);
    if (week.length) week.forEach(({ e, ds }) => {
      const dd = parseISO(ds);
      lines.push(`· ${dd.getMonth() + 1}.${dd.getDate()}(${WD[dd.getDay()]}) ${e.title}${e.time ? " " + e.time : ""}`);
    });
    else lines.push("· 특이 일정 없음");
    const meal = EXT.meal.get(ref);
    if (meal && meal.ok && meal.dishes.length) {
      lines.push("");
      lines.push("▸ 오늘 급식");
      lines.push("· " + meal.dishes.join(" / "));
    }
    const wx = EXT.wx;
    if (wx && !wx.failed) {
      const ws = wxInfo(wx.code);
      const pm = pmGrade(wx.pm10);
      lines.push("");
      lines.push("▸ " + WX.place + " 날씨");
      lines.push(`· ${ws.emoji} ${wx.temp}° ${ws.text}`
        + (wx.tmin != null && wx.tmax != null ? ` (최저 ${wx.tmin}° / 최고 ${wx.tmax}°)` : "")
        + (wx.pop != null ? ` · 강수 ${wx.pop}%` : "")
        + (pm ? ` · 미세먼지 ${pm.label}` : ""));
    }
    const notes = monthNotes(d.getMonth() + 1).map((n) => n.replace(/<[^>]+>/g, ""));
    const custom = state.notes[monthKey(d.getMonth() + 1)] || [];
    if (notes.length || custom.length) {
      lines.push("");
      lines.push(`▸ ${d.getMonth() + 1}월 협의사항`);
      [...notes, ...custom].forEach((n, i) => lines.push(`${i + 1}. ${n.replace(/\n/g, " / ")}`));
    }
    const text = lines.join("\n");
    navigator.clipboard && navigator.clipboard.writeText
      ? navigator.clipboard.writeText(text).then(() => toast("메신저 공지 문구를 복사했습니다.")).catch(() => fallbackCopy(text))
      : fallbackCopy(text);
  }
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("메신저 공지 문구를 복사했습니다."); }
    catch (e) { toast("복사가 막혔습니다. 아래 내용을 직접 복사해 주세요."); }
    document.body.removeChild(ta);
  }

  /* ── 인쇄용 1장 요약 ───────────────────────────────── */
  function buildPrint() {
    const area = $("#printArea");
    if (area) area.className = "print-area";
    if (state.leader) buildLeaderPrint();
    else buildWeekPrint();
  }

  // 일반 교직원용: 이번 주 학사일정 한 장
  function buildWeekPrint() {
    const from = iso(mondayOf(parseISO(state.refDate)));
    const to = iso(addDays(parseISO(from), 6));
    const rows = [];
    for (let d = parseISO(from); iso(d) <= to; d = addDays(d, 1)) {
      const ds = iso(d);
      const list = eventsOn(ds);
      const text = list.map((e) => `${e.title}${e.time ? " " + e.time : ""}${e.place ? " / " + e.place : ""}${e.dept && e.dept.length ? " (" + e.dept.join("·") + ")" : ""}`);
      rows.push(`<tr><td class="p-dept">${d.getMonth() + 1}.${d.getDate()}<br>${WD[d.getDay()]}</td><td>${text.length ? text.map(esc).join("<br>") : "-"}</td></tr>`);
    }
    const s = parseISO(from);
    $("#printArea").innerHTML = `
      <h1>${esc(state.settings.school)} 이번 주 학사일정</h1>
      <p class="p-sub">${from} ~ ${to} · ${esc(DATA.school.source)} 기준 · 출력일 ${todayISO()}</p>
      <table>
        <thead><tr><th style="width:16%">날짜</th><th>일정 (시간 · 장소 · 부서)</th></tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
      <div class="p-box"><b>전달 사항</b><br><br></div>
      <p class="p-sign">담당 ______________ &nbsp;&nbsp; 교감 ______________</p>`;
  }

  function buildLeaderPrint() {
    const from = $("#weekLabel").dataset.from || iso(mondayOf(parseISO(state.refDate)));
    const to = $("#weekLabel").dataset.to || iso(addDays(parseISO(from), 6));
    const s = parseISO(from);
    const m = s.getMonth() + 1;
    const rows = [];
    DATA.depts.forEach((d) => {
      const list = [];
      for (let dd = parseISO(from); iso(dd) <= to; dd = addDays(dd, 1)) {
        eventsOn(iso(dd)).forEach((ev) => {
          if ((ev.dept || []).includes(d.name)) list.push({ ev, ds: iso(dd) });
        });
      }
      const plans = DATA.tasks.filter((t) => t.dept === d.name && (t.months.includes(m) || t.flags.includes("연중"))).slice(0, 5);
      const evText = list.map(({ ev, ds }) => {
        const x = parseISO(ds);
        const key = ev.id + "@" + ds;
        const ck = state.checks[key] || {};
        return `${x.getMonth() + 1}.${x.getDate()}. ${ev.title}${ev.time ? "(" + ev.time + ")" : ""}${ck.vice ? " ✔교감" : ""}${ck.chief ? " ✔교장" : ""}${state.memos[key] ? " · " + state.memos[key] : ""}`;
      });
      const planText = plans.map((t) => `· ${t.item}${t.when ? " (" + t.when + ")" : ""}`);
      rows.push(`<tr><td class="p-dept">${esc(d.name)}<br><span style="font-weight:400">${bossOf(d.name) ? esc(bossOf(d.name)) + " 부장" : ""}</span></td>
        <td>${evText.length ? evText.map(esc).join("<br>") : "-"}</td>
        <td>${planText.length ? planText.map(esc).join("<br>") : "-"}</td>
        <td style="width:18%"></td></tr>`);
    });
    $("#printArea").innerHTML = `
      <h1>${esc(state.settings.school)} ${s.getMonth() + 1}월 ${Math.ceil(s.getDate() / 7)}주 부장회의 자료</h1>
      <p class="p-sub">${from} ~ ${to} · ${esc(DATA.school.source)} 기준 · 출력일 ${todayISO()}</p>
      <table>
        <thead><tr><th style="width:16%">부서</th><th style="width:44%">이번 주 업무·행사</th><th style="width:22%">${m}월 부서 계획</th><th>교감·교장 확인 및 협의</th></tr></thead>
        <tbody>${rows.join("")}</tbody>
      </table>
      <div class="p-box"><b>협의 결과 기록</b><br><br><br></div>
      <p class="p-sign">교감 ______________ &nbsp;&nbsp; 교장 ______________</p>`;
  }

  /* ── 가져오기: 표 파싱 ─────────────────────────────── */
  function parseDelimited(text) {
    const clean = text.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
    if (clean.includes("\t")) return clean.split("\n").map((l) => l.split("\t"));
    // CSV (따옴표 지원)
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < clean.length; i++) {
      const c = clean[i];
      if (q) {
        if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const KNOWN_DEPTS = ["교무기획부", "교육연구부", "생활지도부", "교육복지부", "학교문화부", "전교원"];

  function parsePlanTable(rows, yearMode) {
    // 제목에서 연/월 찾기
    let year = null, month = null;
    const flat = rows.map((r) => r.join(" "));
    flat.forEach((line) => {
      const ym = line.match(/(\d{4})\s*년/);
      if (ym && !year) year = Number(ym[1]);
      const mm = line.match(/\(\s*(\d{1,2})\s*\)\s*월/) || line.match(/(\d{1,2})\s*월\s*(?:주요|업무|행사)/);
      if (mm && !month) month = Number(mm[1]);
    });
    if (!month) return { error: "표 위쪽에서 '○월'을 찾지 못했습니다. 월이 보이도록 제목 줄까지 함께 복사해 주세요." };
    if (!year) year = month >= 3 ? state.settings.year : state.settings.year + 1;

    // 헤더 행 찾기: '요일' 포함 또는 '일' 칸이 있는 행
    let hIdx = -1;
    rows.forEach((r, i) => {
      const cells = r.map((c) => String(c).trim());
      if (cells.some((c) => c === "요일") || (cells[0] === "일" && cells.length > 3)) hIdx = i;
    });
    if (hIdx < 0) return { error: "'일 · 요일 · 부서' 머리글 행을 찾지 못했습니다." };
    const header = rows[hIdx].map((c) => String(c).trim());
    const wdIdx = header.findIndex((c) => c === "요일");
    const dayIdx = header.findIndex((c) => c === "일");
    const colStart = Math.max(wdIdx, dayIdx) + 1;
    const cols = [];
    for (let j = colStart; j < header.length; j++) {
      const name = header[j].replace(/\s+/g, "");
      if (name) cols.push({ j, name });
    }
    if (!cols.length) return { error: "부서 열을 찾지 못했습니다." };

    const out = [];
    for (let i = hIdx + 1; i < rows.length; i++) {
      const cells = rows[i].map((c) => String(c).trim());
      const dayCell = cells[dayIdx >= 0 ? dayIdx : 0];
      const day = parseInt(String(dayCell).replace(/[^0-9]/g, ""), 10);
      if (!day || day < 1 || day > 31) continue;
      const y = yearMode === "orig" ? year : month >= 3 ? state.settings.year : state.settings.year + 1;
      const date = `${y}-${pad(month)}-${pad(day)}`;
      cols.forEach((c) => {
        const raw = cells[c.j];
        if (!raw) return;
        splitCell(raw).forEach((title) => {
          out.push({ date, dept: c.name, title });
        });
      });
    }
    return { events: out, month, year };
  }

  function splitCell(raw) {
    const lines = String(raw).split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const items = [];
    lines.forEach((line) => {
      const m = line.match(/^(\d+)[\.\)]\s*(.*)$/);
      if (m) items.push(m[2].trim());
      else if (items.length) items[items.length - 1] += " " + line;
      else items.push(line);
    });
    return items
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter((s) => s && s.length > 1)
      .map((s) => (s.length > 70 ? s.slice(0, 70) + "…" : s));
  }

  /* ── XLSX 읽기 (의존성 없이) ───────────────────────── */
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저에서는 XLSX 압축을 풀 수 없습니다. 구글 시트에서 CSV로 내려받아 주세요.");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("xlsx(zip) 형식이 아닙니다.");
    const count = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const out = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true);
      const csize = dv.getUint32(off + 20, true);
      const nlen = dv.getUint16(off + 28, true);
      const elen = dv.getUint16(off + 30, true);
      const clen = dv.getUint16(off + 32, true);
      const lho = dv.getUint32(off + 42, true);
      const name = new TextDecoder().decode(buf.subarray(off + 46, off + 46 + nlen));
      const lnlen = dv.getUint16(lho + 26, true), lelen = dv.getUint16(lho + 28, true);
      const dataStart = lho + 30 + lnlen + lelen;
      const raw = buf.subarray(dataStart, dataStart + csize);
      out[name] = method === 0 ? raw : await inflateRaw(raw);
      off += 46 + nlen + elen + clen;
    }
    return out;
  }

  function colIndex(ref) {
    const m = String(ref).match(/^([A-Z]+)/);
    if (!m) return 0;
    let n = 0;
    for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  async function readXlsx(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const files = await unzip(buf);
    const dec = (u8) => new TextDecoder("utf-8").decode(u8);
    const parser = new DOMParser();
    let shared = [];
    if (files["xl/sharedStrings.xml"]) {
      const xml = parser.parseFromString(dec(files["xl/sharedStrings.xml"]), "application/xml");
      shared = Array.from(xml.getElementsByTagName("si")).map((si) =>
        Array.from(si.getElementsByTagName("t")).map((t) => t.textContent).join("")
      );
    }
    const sheetName = Object.keys(files)
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
    if (!sheetName) throw new Error("시트를 찾지 못했습니다.");
    const xml = parser.parseFromString(dec(files[sheetName]), "application/xml");
    const rows = [];
    Array.from(xml.getElementsByTagName("row")).forEach((row) => {
      const arr = [];
      Array.from(row.getElementsByTagName("c")).forEach((c) => {
        const idx = colIndex(c.getAttribute("r") || "A1");
        const t = c.getAttribute("t");
        let val = "";
        if (t === "s") {
          const v = c.getElementsByTagName("v")[0];
          val = v ? shared[Number(v.textContent)] || "" : "";
        } else if (t === "inlineStr") {
          val = Array.from(c.getElementsByTagName("t")).map((x) => x.textContent).join("");
        } else {
          const v = c.getElementsByTagName("v")[0];
          val = v ? v.textContent : "";
        }
        arr[idx] = val;
      });
      for (let i = 0; i < arr.length; i++) if (arr[i] == null) arr[i] = "";
      rows.push(arr);
    });
    return rows;
  }

  /* ── 가져오기 흐름 ─────────────────────────────────── */
  let pendingImport = null;

  function showPreview(result) {
    const box = $("#importPreview");
    if (!result || result.error) {
      box.innerHTML = `<div style="padding:10px;color:#D6355A">${esc((result && result.error) || "표를 읽지 못했습니다.")}</div>`;
      $("#btnApplyImport").disabled = true;
      pendingImport = null;
      return;
    }
    const evs = result.events;
    if (!evs.length) {
      box.innerHTML = `<div style="padding:10px;color:#D6355A">일정을 찾지 못했습니다. 부서 열에 내용이 있는지 확인해 주세요.</div>`;
      $("#btnApplyImport").disabled = true;
      return;
    }
    pendingImport = evs;
    const depts = uniq(evs.map((e) => e.dept));
    box.innerHTML = `<div style="padding:8px 10px;background:#F7F9FF;border-bottom:1px solid #EDF0F8">
        ${result.month}월 · ${evs.length}건 · 부서 ${depts.length}개 (${esc(depts.join(", "))})</div>
      <table><thead><tr><th>날짜</th><th>부서</th><th>내용</th></tr></thead><tbody>
      ${evs.slice(0, 60).map((e) => `<tr><td>${esc(e.date)}</td><td>${esc(e.dept)}</td><td>${esc(e.title)}</td></tr>`).join("")}
      ${evs.length > 60 ? `<tr><td colspan="3">… 외 ${evs.length - 60}건</td></tr>` : ""}
      </tbody></table>`;
    $("#btnApplyImport").disabled = false;
  }

  function applyImport() {
    if (!pendingImport || !pendingImport.length) return;
    const add = pendingImport.map((e) => ({
      id: "imp" + Math.random().toString(36).slice(2, 9),
      start: e.date,
      end: e.date,
      title: e.title,
      dept: [e.dept],
      owner: "",
      time: "",
      place: "",
      target: "",
      kind: "업무",
      note: "시트에서 가져옴",
      source: "import",
    }));
    state.imported = state.imported.concat(add);
    save(KEYS.imported, state.imported);
    pendingImport = null;
    $("#importPreview").innerHTML = "";
    $("#btnApplyImport").disabled = true;
    $("#pasteArea").value = "";
    refreshImportedInfo();
    renderAll();
    toast(`${add.length}건을 가져왔습니다.`);
  }

  function refreshImportedInfo() {
    const n = state.imported.length;
    $("#importedActions").hidden = n === 0;
    $("#importedCount").textContent = `가져온 일정 ${n}건이 저장되어 있습니다.`;
  }

  /* ── 설정 저장/초기화/백업 ─────────────────────────── */
  const BASE_URL = (function () {
    // 배포 주소(경로 포함)에서 파라미터만 뺀 기본 주소를 만듭니다.
    try { return location.origin + location.pathname; } catch (e) { return "https://pjk5411.github.io/jurye-board/"; }
  })();

  function renderRoleBox() {
    const r = state.role;
    const lbl = $("#sRoleLabel");
    if (lbl) {
      lbl.textContent = r.label;
      lbl.className = "role-pill " + (r.kind === "staff" ? "is-staff" : "is-write");
    }
    const set = (id, href, text) => {
      const el = $(id);
      if (el) { el.textContent = text || href; el.title = href; }
    };
    set("#roleUrlStaff", BASE_URL, BASE_URL.replace(/^https?:\/\//, ""));
    set("#roleUrlLeader", BASE_URL + "?mode=leader", BASE_URL.replace(/^https?:\/\//, "") + "?mode=leader");
    set("#roleUrlDept", BASE_URL + "?dept=교육연구부", BASE_URL.replace(/^https?:\/\//, "") + "?dept=교육연구부");
    const links = $("#roleLinks");
    if (links) {
      const items = [
        [BASE_URL, "일반 교직원 화면"],
        [BASE_URL + "?mode=leader", "교무부장 총괄"],
      ].concat(DATA.depts.filter((d) => d.name !== "전교원").map((d) => [BASE_URL + "?dept=" + encodeURIComponent(d.name), d.name + " 부서장"]));
      links.innerHTML = items
        .map(([href, label]) => `<a class="btn btn-soft btn-link" href="${esc(href)}" target="_blank" rel="noopener">🔗 ${esc(label)}</a>`)
        .join("");
    }
  }

  function openSettings() {
    $("#sSchool").value = state.settings.school;
    $("#sYear").value = state.settings.year;
    $("#sMyDept").innerHTML = `<option value="">선택 안 함</option>` + DATA.depts.map((d) => `<option value="${esc(d.name)}" ${state.settings.myDept === d.name ? "selected" : ""}>${esc(d.name)}</option>`).join("");
    $("#sMyName").value = state.settings.myName;
    renderRoleBox();
    refreshImportedInfo();
    $("#storageInfo").textContent = `추가한 일정 ${state.custom.length}건 · 가져온 일정 ${state.imported.length}건 · 숨긴 일정 ${state.hidden.size}건 · 회의 메모 ${Object.keys(state.memos).length}건`;
    $("#modalSettings").hidden = false;
    try { document.dispatchEvent(new CustomEvent("jurye:settings")); } catch (e) {}
  }

  function saveSettings() {
    state.settings.school = $("#sSchool").value.trim() || DATA.school.name;
    state.settings.year = Number($("#sYear").value) || DATA.school.year;
    state.settings.myDept = $("#sMyDept").value;
    state.settings.myName = $("#sMyName").value.trim();
    save(KEYS.settings, state.settings);
    closeModals();
    applyLeaderMode();
    try { document.dispatchEvent(new CustomEvent("jurye:settings")); } catch (e) {}
    renderAll();
    toast("설정을 저장했습니다.");
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type: type || "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  const V4_KEYS = ["jurye.surveys.v1", "jurye.collect.v1", "jurye.roster.v1", "jurye.acting.v1", "jurye.formslots.v1"];

  function backup() {
    const payload = {
      app: "jurye-board",
      version: 4,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      custom: state.custom,
      imported: state.imported,
      hidden: Array.from(state.hidden),
      memos: state.memos,
      checks: state.checks,
      notes: state.notes,
      notices: load("jurye.notices.v1", []),
      raw: V4_KEYS.reduce((acc, k) => { const v = localStorage.getItem(k); if (v != null) acc[k] = v; return acc; }, {}),
    };
    download(`주례중-학사대시보드-백업-${todayISO()}.json`, JSON.stringify(payload, null, 1));
    toast("JSON 백업을 내려받았습니다.");
  }

  function restore(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const p = JSON.parse(reader.result);
        if (!p || p.app !== "jurye-board") throw new Error("이 대시보드의 백업 파일이 아닙니다.");
        if (!confirm("지금 브라우저에 저장된 내용을 백업 파일로 바꿀까요? (추가·수정한 일정과 메모가 교체됩니다)")) return;
        state.settings = Object.assign({ school: DATA.school.name, year: DATA.school.year, myName: "", myDept: "" }, p.settings || {});
        state.custom = p.custom || [];
        state.imported = p.imported || [];
        state.hidden = new Set(p.hidden || []);
        state.memos = p.memos || {};
        state.checks = p.checks || {};
        state.notes = p.notes || {};
        [KEYS.settings, KEYS.custom, KEYS.imported, KEYS.memos, KEYS.checks, KEYS.notes].forEach((k) => {
          const map = { [KEYS.settings]: state.settings, [KEYS.custom]: state.custom, [KEYS.imported]: state.imported, [KEYS.memos]: state.memos, [KEYS.checks]: state.checks, [KEYS.notes]: state.notes };
          save(k, map[k]);
        });
        save(KEYS.hidden, Array.from(state.hidden));
        if (p.raw && typeof p.raw === "object") {
          Object.keys(p.raw).forEach((k) => { try { localStorage.setItem(k, p.raw[k]); } catch (e) {} });
        }
        closeModals();
        try { document.dispatchEvent(new CustomEvent("jurye:restore")); } catch (e) {}
        renderAll();
        toast("백업을 되살렸습니다.");
      } catch (e) {
        alert(e.message || "복원하지 못했습니다.");
      }
    };
    reader.readAsText(file);
  }

  function exportCsv() {
    const m = state.sheetMonth || parseISO(state.refDate).getMonth() + 1;
    const y = monthYear(m);
    const rows = [["날짜", "요일", "부서", "제목", "시간", "장소", "대상", "구분"]];
    allEvents()
      .filter((e) => { const d = parseISO(e.start); return d.getMonth() + 1 === m && d.getFullYear() === y; })
      .forEach((e) => {
        const d = parseISO(e.start);
        rows.push([e.start, WD[d.getDay()], (e.dept || []).join("/"), e.title, e.time, e.place, e.target, e.kind]);
      });
    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(",")).join("\n");
    download(`${state.settings.school}-${m}월-학사일정.csv`, csv, "text/csv;charset=utf-8");
    toast("CSV로 내려받았습니다.");
  }

  /* ── 이벤트 연결 ───────────────────────────────────── */
  function findEvent(id) {
    if (id.startsWith("rc-")) return null;
    return allEvents().find((e) => e.id === id) || null;
  }

  document.addEventListener("click", (e) => {
    const t = e.target;

    if (t.closest("[data-close]")) { closeModals(); return; }

    const modeBtn = t.closest(".tab[data-mode]");
    if (modeBtn) { setMode(modeBtn.dataset.mode); return; }

    const segBtn = t.closest(".seg[data-sub]");
    if (segBtn) { setMode(segBtn.dataset.sub); return; }

    const gotoBtn = t.closest("[data-goto]");
    if (gotoBtn) {
      const ds = gotoBtn.dataset.date;
      if (ds) {
        state.refDate = ds;
        const mm = parseISO(ds).getMonth() + 1;
        if (state.month !== "all") state.month = String(mm);
        renderAll();
      }
      setMode(gotoBtn.dataset.goto === "sheet" ? "sheet" : "timeline");
      return;
    }

    const mt = t.closest(".mt");
    if (mt) {
      if (mt.dataset.month) { state.month = mt.dataset.month; renderTimeline(); }
      if (mt.dataset.smonth) { state.sheetMonth = Number(mt.dataset.smonth); renderSheet(); }
      return;
    }

    const dc = t.closest("[data-dept].dchip");
    if (dc) {
      const v = dc.dataset.dept;
      if (v === "__all") state.deptFilter.clear();
      else if (state.deptFilter.has(v)) state.deptFilter.delete(v);
      else state.deptFilter.add(v);
      renderDeptChips();
      renderTimeline();
      return;
    }

    const jump = t.closest("[data-jump]");
    if (jump) { state.refDate = jump.dataset.jump; renderBriefing(); if (state.mode === "sheet") renderSheet(); return; }

    const evEl = t.closest("[data-ev]");
    if (evEl) {
      const ev = findEvent(evEl.dataset.ev);
      if (ev) openEvent(ev);
      return;
    }

    const cell = t.closest("td.cell[data-add]");
    if (cell && !t.closest(".mini")) {
      openEvent(null, { date: cell.dataset.add, dept: cell.dataset.dept });
      return;
    }

    if (t.closest("#btnOpenSettings")) { openSettings(); return; }

    const del = t.closest("[data-delnote]");
    if (del) {
      const m = parseISO(state.refDate).getMonth() + 1;
      const k = monthKey(m);
      state.notes[k].splice(Number(del.dataset.delnote), 1);
      save(KEYS.notes, state.notes);
      renderBriefing();
      return;
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-ck]")) {
      const key = t.dataset.ck;
      state.checks[key] = state.checks[key] || {};
      state.checks[key][t.dataset.role] = t.checked;
      save(KEYS.checks, state.checks);
      const lab = t.closest(".chk");
      if (lab) lab.classList.toggle("is-on", t.checked);
    }
    if (t.matches("[data-boss]")) {
      const key = t.dataset.boss;
      state.checks[key] = state.checks[key] || {};
      state.checks[key].vice = t.checked;
      save(KEYS.checks, state.checks);
    }
    if (t.id === "myDeptSel") {
      state.settings.myDept = t.value;
      if (state.settings.myName) {
        const mem = DATA.members.find((m) => m.name === state.settings.myName);
        if (mem && t.value && mem.dept !== t.value) state.settings.myName = "";
      }
      save(KEYS.settings, state.settings);
      renderBriefing();
    }
    if (t.id === "myNameSel") {
      const opt = t.selectedOptions[0];
      state.settings.myName = t.value;
      if (t.value && opt && opt.dataset.dept) state.settings.myDept = opt.dataset.dept;
      save(KEYS.settings, state.settings);
      renderBriefing();
      renderDeptChips();
    }
    if (t.id === "onlyEvents") {
      state.onlyEvents = t.checked;
      renderTimeline();
    }
    if (t.id === "refDateInput") {
      state.refDate = t.value || todayISO();
      renderAll();
    }
    if (t.id === "fileInput" && t.files && t.files[0]) handleFile(t.files[0]);
    if (t.id === "restoreInput" && t.files && t.files[0]) restore(t.files[0]);
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "searchInput") {
      state.query = t.value.trim();
      if (state.mode !== "timeline") setMode("timeline");
      else renderTimeline();
    }
    if (t.matches("[data-memo]")) {
      state.memos[t.dataset.memo] = t.value;
      save(KEYS.memos, state.memos);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModals();
  });

  async function handleFile(file) {
    try {
      let rows;
      if (/\.xlsx$/i.test(file.name)) rows = await readXlsx(file);
      else rows = parseDelimited(await file.text());
      showPreview(parsePlanTable(rows, "auto"));
    } catch (err) {
      showPreview({ error: err.message || "파일을 읽지 못했습니다." });
    }
  }

  /* ── 초기 연결 ─────────────────────────────────────── */
  function bindStatic() {
    $("#btnAdd").addEventListener("click", () => openEvent(null, { date: state.refDate }));
    $("#btnSettings").addEventListener("click", openSettings);
    $("#btnToday").addEventListener("click", () => { state.refDate = todayISO(); renderAll(); scrollToToday(); toast("오늘 기준으로 돌아왔습니다."); });
    $("#btnSaveSettings").addEventListener("click", saveSettings);
    $("#btnDelete").addEventListener("click", deleteEvent);
    $("#eventForm").addEventListener("submit", saveEvent);
    $("#weekPrev").addEventListener("click", () => { state.weekOffset--; renderMeeting(); });
    $("#weekNext").addEventListener("click", () => { state.weekOffset++; renderMeeting(); });
    $("#weekNow").addEventListener("click", () => { state.weekOffset = 0; renderMeeting(); });
    $("#btnPrintSummary").addEventListener("click", () => { buildPrint(); setTimeout(() => window.print(), 60); });
    $("#btnPrint").addEventListener("click", () => { buildPrint(); setTimeout(() => window.print(), 60); });
    $("#btnBigText").addEventListener("click", () => {
      applyBigText(!state.bigText, true);
      toast(state.bigText ? "글자를 크게 했습니다." : "기본 글자 크기입니다.");
    });
    $("#btnExportCsv").addEventListener("click", exportCsv);
    $("#btnBackup").addEventListener("click", backup);
    $("#btnParsePaste").addEventListener("click", () => {
      const text = $("#pasteArea").value;
      if (!text.trim()) { showPreview({ error: "붙여넣은 내용이 없습니다." }); return; }
      showPreview(parsePlanTable(parseDelimited(text), "auto"));
    });
    $("#btnApplyImport").addEventListener("click", applyImport);
    $("#btnClearImported").addEventListener("click", () => {
      if (!confirm("시트에서 가져온 일정을 모두 지울까요?")) return;
      state.imported = [];
      save(KEYS.imported, state.imported);
      refreshImportedInfo();
      renderAll();
      toast("가져온 일정을 지웠습니다.");
    });
    $("#btnResetCustom").addEventListener("click", () => {
      if (!confirm("추가·수정한 일정과 숨김을 지우고 계획서 원본으로 되돌릴까요?")) return;
      state.custom = []; state.hidden = new Set();
      save(KEYS.custom, state.custom); save(KEYS.hidden, []);
      renderAll(); toast("추가·수정분을 지웠습니다.");
    });
    $("#btnResetAll").addEventListener("click", () => {
      if (!confirm("이 브라우저에 저장된 모든 값(설정·추가 일정·메모)을 지울까요?")) return;
      Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
      location.reload();
    });

    // 탭 미니
    $$("#settingsTabs .tab-mini").forEach((b) =>
      b.addEventListener("click", () => {
        $$("#settingsTabs .tab-mini").forEach((x) => x.classList.toggle("is-active", x === b));
        $$("#modalSettings .stab").forEach((s) => s.classList.toggle("is-active", s.dataset.stab === b.dataset.stab));
      })
    );

    // 파일 드래그
    const drop = $("#fileDrop");
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault(); drop.classList.remove("is-over");
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });

    // 동적 버튼 (브리핑 내부)
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (t.closest("#btnCopyMsg")) copyMessage();
      if (t.closest("#refToday")) { state.refDate = todayISO(); renderAll(); scrollToToday(); }
      if (t.closest("#btnGoMeeting")) {
        if (state.mode !== "meeting") { state.weekOffset = 0; setMode("meeting"); } else renderMeeting();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      if (t.closest("#btnGoSheet")) {
        state.sheetMonth = parseISO(state.refDate).getMonth() + 1;
        setMode("sheet"); window.scrollTo({ top: 0, behavior: "smooth" });
      }
      if (t.closest("#noteAdd")) {
        const inp = $("#noteInput");
        const v = inp.value.trim();
        if (!v) return;
        const m = parseISO(state.refDate).getMonth() + 1;
        const k = monthKey(m);
        state.notes[k] = state.notes[k] || [];
        state.notes[k].push(v);
        save(KEYS.notes, state.notes);
        renderBriefing();
        toast("협의사항을 추가했습니다.");
      }
      if (t.closest("#noteInput") && e.key === "Enter") { /* handled by keydown */ }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target && e.target.id === "noteInput") {
        e.preventDefault();
        const btn = $("#noteAdd");
        if (btn) btn.click();
      }
    });
  }

  async function init() {
    applyBigText(load(KEYS.big, false));
    applyLeaderMode();
    bindStatic();
    if (!state.sheetMonth) state.sheetMonth = parseISO(state.refDate).getMonth() + 1;
    renderAll();
    refreshImportedInfo();
  }

  let booted = false;
  function boot() { if (booted) return; booted = true; init(); }
  window.addEventListener("beforeprint", () => { if (document.body.classList.contains("poster-mode")) return; try { buildPrint(); } catch (e) {} });
  document.addEventListener("DOMContentLoaded", boot);
  if (document.readyState !== "loading") boot();
})();
