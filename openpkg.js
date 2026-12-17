/* 주례중 신학기 교무 오픈 패키지 — openpkg.js
 * · 시안 B(한눈 대시보드형): 좌측 틀 편집 → 우측 3종 실시간 미리보기 + 실제 파일
 * · 시안 C(체크리스트 허브)의 1~2월 준비 순서 · D-day · 진행률을 같은 화면에 함께 담았습니다.
 * · 실명 0건 원칙: 저장소에 들어 있는 기본값에는 교사 이름이 없습니다(빈 칸 · 교사 A · 담당자 ①).
 *   화면에서 입력한 값은 이 브라우저(localStorage)에만 남고 어디로도 전송하지 않습니다.
 * · 교무부장(?mode=leader) 전용 — 그 밖의 주소에서는 안내 화면만 보입니다.
 */
(function () {
  "use strict";

  const KEY = "jurye.openpkg.v1";
  const CHK = "jurye.openpkg.check.v1";
  const CHK_ITEMS = "jurye.openpkg.check.items.v1";
  const BOARD_KEY = "jurye.custom.v1";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const WD = "일월화수목금토";

  function load(k, fb) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? fb : v; } catch (e) { return fb; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

  /* ── 기본 틀 (2026 주례중 분장표 뼈대 · 이름 없음) ── */
  function freshData() {
    return {
      schema: 1,
      year: 2027,
      school: "주례중학교",
      workshop: { start: "2027-02-09", end: "2027-02-11", place: "본관 강당" },
      classes: { 1: 3, 2: 3, 3: 2 },
      homeroom: {},
      depts: [
        { name: "교무기획부", rows: [
          { task: "부 장", name: "", home: false, note: "부서 업무 총괄, 교육계획 수립·운영, 교육활동보호, 학교지원장학, 교원복무" },
          { task: "기 획", name: "", home: false, note: "교원실태조사, 인원수급·전보, 교직원 채용, 다면평가, 입학식·졸업식, 학교교육계획서" },
          { task: "NEIS·학적", name: "", home: true, note: "학적관리, 전출입, 학교생활기록부, 정보공시, NEIS, 반 편성" },
          { task: "일과·출결", name: "", home: true, note: "일과운영, 출결통계, 결·보강 처리, 시간표 작성, 개인현장체험학습" },
          { task: "교무실무", name: "", home: false, note: "업무관리시스템, 공문 접수·분류, SMS, 나이스 자료집계, 주간·월중 업무계획" },
        ] },
        { name: "교육과정부", rows: [
          { task: "부 장", name: "", home: false, note: "학교교육과정 편성·운영, 학업성적관리규정, 공교육정상화, 자율장학" },
          { task: "기 획", name: "", home: false, note: "교수학습·수업계획, 수업장학(공개수업), 교육과정위원회, 학교교육과정 설명회" },
          { task: "평 가", name: "", home: true, note: "전학년 평가 관리(고사 원안·수행평가·답안지), 성적처리, 학업성적관리위원회" },
          { task: "자유학기·진로", name: "", home: true, note: "자유학기, 자율동아리, 진로체험, 표준화심리검사, 꿈길" },
          { task: "한국어·다문화", name: "", home: false, note: "한국어학급 운영, 다문화 업무, 한국어교육 지원" },
        ] },
        { name: "생활교육부", rows: [
          { task: "부 장", name: "", home: false, note: "부서 업무 총괄, 학교폭력책임교사, 학생생활규정, 학생자치회" },
          { task: "기 획", name: "", home: true, note: "생활교육 공모사업, 교복, 학업중단숙려제, 학생표창, 배움터지킴이, 급식지도" },
          { task: "선도·폭력", name: "", home: true, note: "학교폭력 전담기구·신고함·설문, 선도위원회, 어울림프로그램, 인성교육" },
          { task: "1학년", name: "", home: true, note: "1학년 학급운영, 등교맞이, 기본생활습관, 신입생 적응교육" },
          { task: "2·3학년", name: "", home: true, note: "2·3학년 학급운영, 현장체험학습 총괄, 진로진학, 졸업·진급 사정" },
        ] },
        { name: "영재교육부", rows: [
          { task: "부 장", name: "", home: false, note: "영재·과학·정보·AI 교육 총괄, 과학 관련 행사·대회" },
          { task: "기 획", name: "", home: false, note: "영재원·영재학급 운영, 발명·메이커 교육, 영재 선발·추천" },
          { task: "정보·과학실", name: "", home: false, note: "정보 기자재, 학내망·웹서버, 과학실 안전교육, 과학기자재·실험실습 준비" },
          { task: "AI·SW", name: "", home: false, note: "정보교육, 코딩·AI 수업 지원, 디지털 교과서, 방송 장비" },
        ] },
        { name: "문화체육교육부", rows: [
          { task: "부 장", name: "", home: false, note: "부서 업무 총괄, 학예제, 학부모회 지원" },
          { task: "체육·PAPS", name: "", home: true, note: "교내 체육행사, PAPS, 학교스포츠클럽, 학생선수, 학교체육소위원회" },
          { task: "예술·동아리", name: "", home: true, note: "음악·미술 교육, 학예제 무대, 동아리 운영, 전문적학습공동체" },
        ] },
        { name: "진로방과후교육부", rows: [
          { task: "부 장", name: "", home: false, note: "방과후·돌봄 교육활동 총괄, 지자체 연계 사업" },
          { task: "진로·진학", name: "", home: true, note: "진로연계학기, 진학설명회, 졸업생 진로지도, 꿈길·진로체험" },
          { task: "방과후·돌봄", name: "", home: false, note: "방과후학교 운영, 자유수강권, 돌봄교실·다함께돌봄 연계" },
        ] },
        { name: "교과 업무", rows: [
          { task: "교과서·연수", name: "", home: false, note: "교과서 업무, 자체연수, 필수연수 관리 및 연수비 지급, 장학금" },
          { task: "도서관", name: "", home: false, note: "도서관 업무, 독서교육, 자료 구입·정리" },
          { task: "보건·상담", name: "", home: false, note: "보건업무, 건강기록부, 감염병 관리, Wee클래스·상담, 생명존중교육" },
        ] },
      ],
      schedule: [
        { date: "2027-02-09", title: "교직원 워크숍 1일차(새학년 함께 준비하는 달)", kind: "워크숍" },
        { date: "2027-02-10", title: "교직원 워크숍 2일차", kind: "워크숍" },
        { date: "2027-02-11", title: "교직원 워크숍 3일차 · 부서별 업무 협의", kind: "워크숍" },
        { date: "2027-03-02", title: "개학식 · 입학식", kind: "행사" },
        { date: "2027-03-04", title: "1학기 방과후학교 시작", kind: "방과후" },
        { date: "2027-03-18", title: "1학기 학교교육과정 설명회", kind: "행사" },
        { date: "2027-04-27", title: "1학기 중간고사", kind: "고사" },
        { date: "2027-05-05", title: "어린이날", kind: "휴업" },
        { date: "2027-05-18", title: "1학기 현장체험학습", kind: "행사" },
        { date: "2027-06-02", title: "1학기 기말고사", kind: "고사" },
        { date: "2027-06-15", title: "1학기 학부모 상담주간", kind: "행사" },
        { date: "2027-07-16", title: "여름방학식", kind: "방학" },
        { date: "2027-08-17", title: "2학기 개학식", kind: "행사" },
        { date: "2027-09-08", title: "2학기 학교교육과정 설명회", kind: "행사" },
        { date: "2027-10-20", title: "2학기 중간고사", kind: "고사" },
        { date: "2027-11-11", title: "학예제 · 학교 축제", kind: "행사" },
        { date: "2027-11-24", title: "2학기 기말고사", kind: "고사" },
        { date: "2027-12-24", title: "겨울방학식", kind: "방학" },
        { date: "2028-01-05", title: "2학기 개학(겨울방학 후)", kind: "행사" },
        { date: "2028-02-04", title: "졸업식 · 종업식", kind: "행사" },
      ],
    };
  }

  /* ── 체크리스트 8단계 (시안 C) ── */
  const STEPS = [
    { id: "s1", title: "2026 자료부터 모으기", tag: "", tagc: "", desc: "분장표 · 워크숍 hwp · 학사일정 · 노션/드라이브에서 한곳으로", date: "12.15 ~ 12.17" },
    { id: "s2", title: "2026 분장표로 틀 만들기", tag: "분장표", tagc: "tagx--doc", desc: "부서 7 · 업무 28 불러옴 · 이름 칸은 비움", date: "1.11 ~ 1.15" },
    { id: "s3", title: "담당 · 담임 채우기", tag: "분장표", tagc: "tagx--doc", desc: "빈 칸을 채우고 담임○ 표시 · 교감·교장 조정분은 나중에 한 번에", date: "1.25 ~ 1.29" },
    { id: "s4", title: "비전자 문서 이관 준비", tag: "", tagc: "", desc: "2.2 ~ 2.5 실행 · 교무부 문서부터", date: "1월 말" },
    { id: "s5", title: "학사일정 초안 확정", tag: "학사일정", tagc: "tagx--cal", desc: "교육청 일정 위에 학교 행사 얹기 · 고사 · 방학 먼저", date: "2.1 ~ 2.5" },
    { id: "s6", title: "워크숍 자료 뽑기 · 인쇄", tag: "워크숍", tagc: "tagx--ws", desc: "2.9(화) 1일차에 배부 · 약 8쪽 책자 · 부서별 취합자료", date: "2.8 ~ 2.12" },
    { id: "s7", title: "부장 · 담임 명단 최종 반영", tag: "", tagc: "", desc: "3종에 같은 이름으로 · 발표 자료까지", date: "2.22 ~ 2.26" },
    { id: "s8", title: "3종 배포", tag: "분장표", tagc: "tagx--doc", desc: "분장표 · 워크숍 요약 · 학사일정을 한 링크로", date: "3.2 ~" },
  ];

  /* ── 상태 ─────────────────────────────────────────── */
  let data = Object.assign(freshData(), load(KEY, {}));
  if (Array.isArray(data.schedule)) data.schedule.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!Array.isArray(data.depts) || !data.depts.length) data.depts = freshData().depts;
  if (!Array.isArray(data.schedule)) data.schedule = [];
  data.classes = Object.assign({ 1: 3, 2: 3, 3: 2 }, data.classes || {});
  data.homeroom = data.homeroom || {};
  data.workshop = Object.assign({ start: "2027-02-09", end: "2027-02-11", place: "본관 강당" }, data.workshop || {});

  let checks = load(CHK, {});
  if (!checks || typeof checks !== "object" || Array.isArray(checks)) checks = {};
  let customSteps = load(CHK_ITEMS, []);
  if (!Array.isArray(customSteps)) customSteps = [];
  let editingStep = null; /* 추가/수정 중인 사용자 할 일 id, "new" */
  let boardMonth = null;   /* 12개월 보드에서 고른 달(3~2), null = 전체 */
  let customTplInfo = null;
  let ptab = "dept";
  let view = "work";
  let openDept = 0;
  let saveTimer = null;

  const allSteps = () => STEPS.concat(customSteps.map((s) => Object.assign({ custom: true, tag: "", tagc: "" }, s)));

  /* ── 파생 값 ─────────────────────────────────────── */
  const rowsAll = () => data.depts.reduce((a, d) => a.concat(d.rows || []), []);
  const totalRows = () => rowsAll().length;
  const namedRows = () => rowsAll().filter((r) => String(r.name || "").trim()).length;
  const homeRows = () => rowsAll().filter((r) => r.home).length;
  const classRows = () => {
    const out = [];
    [1, 2, 3].forEach((g) => {
      const n = Math.max(0, Math.min(15, Number(data.classes[g]) || 0));
      for (let c = 1; c <= n; c++) out.push({ key: `${g}-${c}`, name: data.homeroom[`${g}-${c}`] || "" });
    });
    return out;
  };
  const dday = () => {
    const t = new Date(); t.setHours(0, 0, 0, 0);
    const s = parseISO(data.workshop.start); if (!s) return null;
    return Math.round((s - t) / 86400000);
  };
  function parseISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function md(s) { const d = parseISO(s); return d ? `${d.getMonth() + 1}.${d.getDate()}` : String(s || ""); }
  function fullDate(s) { const d = parseISO(s); return d ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.(${WD[d.getDay()]})` : String(s || ""); }

  /* ── 저장 ─────────────────────────────────────────── */
  function persist(now) {
    clearTimeout(saveTimer);
    const write = () => {
      const ok = save(KEY, data);
      const el = $("#saveState");
      if (el) el.textContent = ok ? `저장됨 · ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}` : "저장 실패(용량 확인)";
    };
    if (now) write(); else saveTimer = setTimeout(write, 400);
  }

  /* ── 화면: 좌측 패널 ─────────────────────────────── */
  function autoGrow() {
    $$("#panelBody .dnote").forEach((t) => {
      t.style.height = "auto";
      t.style.height = Math.min(Math.max(t.scrollHeight, 26), 92) + "px";
    });
  }

  function renderPanel() {
    const host = $("#panelBody");
    if (ptab === "dept") host.innerHTML = panelDept();
    else if (ptab === "people") host.innerHTML = panelPeople();
    else host.innerHTML = panelSched();
    $("#btnAddDept").hidden = ptab !== "dept";
    renderSum();
    autoGrow();
  }

  function panelDept() {
    return data.depts.map((d, di) => {
      const open = di === openDept;
      const rows = (d.rows || []).map((r, ri) => `
        <div class="row" data-di="${di}" data-ri="${ri}">
          <div class="r1">
            <input class="task" type="text" value="${esc(r.task)}" data-f="task" placeholder="업무" aria-label="업무">
            <input class="who" type="text" value="${esc(r.name)}" data-f="name" placeholder="담당 (비움)" aria-label="담당자">
          </div>
          <div class="r2">
            <button class="tog${r.home ? " is-on" : ""}" type="button" data-act="home" aria-pressed="${!!r.home}" title="담임 겸임 표시">담임○</button>
            <button class="xdel" type="button" data-act="delrow" title="이 업무 삭제" aria-label="삭제">✕</button>
          </div>
        </div>
        <textarea class="dnote" rows="1" data-di="${di}" data-ri="${ri}" data-f="note" placeholder="주요업무내용 (선택)">${esc(r.note)}</textarea>`).join("");
      return `
      <div class="dsec${open ? " is-open" : ""}" data-di="${di}">
        <div class="dsec-h">
          <button class="dh-main" type="button" data-act="toggle" data-di="${di}" aria-expanded="${open}">
            <span class="dn">${esc(d.name)}</span><span class="n">${(d.rows || []).length}</span><span class="car">${open ? "▾" : "▸"}</span>
          </button>
          <button class="dh-edit" type="button" data-act="rename" data-di="${di}" title="부서 이름 바꾸기" aria-label="부서 이름 바꾸기">✎</button>
        </div>
        <div class="dsec-b">
          ${rows || `<div class="row"><div class="r1" style="color:#8FA0BA;font-size:calc(11px * var(--fsx))">업무가 없습니다. 아래 ＋ 업무로 추가하세요.</div></div>`}
          <button class="dadd" type="button" data-act="addrow" data-di="${di}">＋ 업무 추가</button>
          ${data.depts.length > 1 ? `<button class="dadd" type="button" data-act="deldept" data-di="${di}" style="border-color:rgba(255,120,120,.4);color:#F19B9B">이 부서 삭제</button>` : ""}
        </div>
      </div>`;
    }).join("");
  }

  function panelPeople() {
    const cls = classRows();
    return `
      <div class="pfield">
        <div class="ph3">학급 수 <span>2027 기준 · 바꾸면 담임 명단표가 따라 바뀝니다</span></div>
        <label>1학년 <input type="number" min="0" max="15" value="${data.classes[1] || 0}" data-cls="1"></label>
        <label>2학년 <input type="number" min="0" max="15" value="${data.classes[2] || 0}" data-cls="2"></label>
        <label>3학년 <input type="number" min="0" max="15" value="${data.classes[3] || 0}" data-cls="3"></label>
      </div>
      <div class="pfield">
        <div class="ph3">워크숍 <span>1일차 날짜 · 장소</span></div>
        <label>시작 <input type="date" value="${esc(data.workshop.start)}" data-ws="start"></label>
        <label>마침 <input type="date" value="${esc(data.workshop.end)}" data-ws="end"></label>
        <label style="display:block">장소 <input type="text" value="${esc(data.workshop.place)}" data-ws="place" style="width:100%;margin-top:2px"></label>
      </div>
      <div class="ph3">학급 담임 <span>${cls.filter((c) => c.name).length} / ${cls.length} 채움</span></div>
      ${cls.map((c) => `<div class="cls-row"><span class="cn">${c.key}</span><input type="text" value="${esc(c.name)}" data-hr="${c.key}" placeholder="담임 (비움)"></div>`).join("")}
      ${cls.length ? "" : `<div class="pfield" style="color:#8FA0BA;font-size:calc(11px * var(--fsx))">학급 수를 먼저 정해 주세요.</div>`}
      <div class="pfield" style="margin-top:8px">
        <div class="ph3">담임○ 겸임 <span>분장표에서 담임○ 표시한 업무 ${homeRows()}건</span></div>
      </div>`;
  }

  function panelSched() {
    return `
      <div class="ph3">2027 학사일정 <span>${data.schedule.length}건 · 날짜순</span></div>
      ${data.schedule.map((e, i) => `
        <div class="sch-row">
          <input type="date" value="${esc(e.date)}" data-sch="${i}" data-f="date" aria-label="날짜">
          <input type="text" value="${esc(e.title)}" data-sch="${i}" data-f="title" aria-label="행사명" placeholder="행사명">
          <button class="xdel" type="button" data-act="delsch" data-i="${i}" aria-label="삭제">✕</button>
        </div>`).join("")}
      <button class="dadd" type="button" data-act="addsch">＋ 일정 추가</button>
      <div class="ph3" style="margin-top:9px">기본값 <span>2027학년도 초안 · 교육청 확정 전</span></div>
      <button class="dadd" type="button" data-act="resetsch">학사일정 초안 되돌리기</button>`;
  }

  function renderSum() {
    const el = $("#panelSum");
    if (!el) return;
    el.innerHTML = `부서 <b>${data.depts.length}</b> · 업무 <b>${totalRows()}</b> · 담임○ <b>${homeRows()}</b>` +
      ` · 이름 <b>${namedRows()}</b>/${totalRows()} · 일정 <b>${data.schedule.length}</b>`;
  }

  /* ── 화면: 우측 3종 ─────────────────────────────── */
  function nameOut(r, withNames) { return withNames ? (r.name || "") : ""; }

  function renderRight() {
    const withNames = $("#optNames").checked;
    /* ① 분장표 썸네일 */
    const rows = [];
    data.depts.forEach((d) => (d.rows || []).forEach((r, i) => rows.push({ d: d.name, first: i === 0, r })));
    const head = `<table><colgroup><col style="width:16%"><col style="width:17%"><col style="width:13%"><col style="width:54%"></colgroup>
      <thead><tr><th>부서</th><th>업무</th><th>담당</th><th>주요업무내용</th></tr></thead><tbody>` +
      rows.map((x) => `<tr><td class="c">${x.first ? esc(x.d) : ""}</td><td>${esc(x.r.task)}</td><td class="c">${x.r.home ? "○ " : ""}${esc(nameOut(x.r, withNames))}</td><td>${esc(x.r.note || "")}</td></tr>`).join("") +
      `</tbody></table>`;
    $("#pvDuty").innerHTML = `<div class="pv-doc"><div class="ttl">${data.year}학년도 업무분장표</div>
      <div class="sub2">${esc(data.school)} · 부서 ${data.depts.length} · 업무 ${rows.length}</div>${head}<div class="fadeout"></div></div>`;
    $("#stDuty").innerHTML = `<b>담당 ${namedRows()}칸</b> ${withNames ? "이름 포함 출력" : "이름 비우고 출력"} · 방금 반영`;

    /* ② 목차 */
    const secs = (window.OPENPKG_HWPX && window.OPENPKG_HWPX.SECTIONS) || [];
    $("#pvToc").innerHTML = secs.map((s) => `<li><em>${esc(s.no)}</em><span>${esc(s.title)}</span><b>${s.page}</b></li>`).join("");
    $("#wsCap").textContent = `${data.year}학년도 「새학년 함께 준비하는 달」`;
    $("#wsFmt").textContent = `hwp · 약 ${secs.length ? secs[secs.length - 1].page : 8}쪽`;
    $("#stWs").innerHTML = `<b>목차 ${secs.length}장</b> 분장표와 같은 이름으로 · ${fullDate(data.workshop.start)} 배부`;

    /* ③ 학사일정 — 12개월 보드에서 달을 눌러 걸러 봅니다 */
    const months = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];
    const byMon = {};
    data.schedule.forEach((e) => { const d = parseISO(e.date); if (d) (byMon[d.getMonth() + 1] = byMon[d.getMonth() + 1] || []).push(e); });
    if (boardMonth != null && !byMon[boardMonth]) { /* 일정 없어도 선택은 유지(추가 버튼 안내) */ }
    $("#calCap").textContent = `${data.year}. 3 ~ ${data.year + 1}. 2 · ${data.schedule.length}건` + (boardMonth != null ? ` · ${boardMonth}월 ${(byMon[boardMonth] || []).length}건` : " · 전체");
    $("#pvCal").innerHTML =
      `<button type="button" class="m cal-all${boardMonth == null ? " is-sel" : ""}" data-month="" aria-pressed="${boardMonth == null}" title="전체 일정 보기">전체</button>` +
      months.map((m) => {
        const n = (byMon[m] || []).length;
        const sel = boardMonth === m;
        return `<button type="button" class="m${n ? " hi" : ""}${sel ? " is-sel" : ""}" data-month="${m}" aria-pressed="${sel}" aria-label="${m}월 ${n}건 보기" title="${m}월 ${n}건">${m}<i style="display:${n ? "block" : "none"}"></i></button>`;
      }).join("");
    const sorted = data.schedule.map((e, i) => ({ e, i })).sort((a, b) => String(a.e.date).localeCompare(String(b.e.date)));
    const list = boardMonth == null ? sorted : sorted.filter((x) => { const d = parseISO(x.e.date); return d && d.getMonth() + 1 === boardMonth; });
    const addLb = boardMonth == null ? "＋ 일정 추가" : `＋ 이 달(${boardMonth}월) 일정 추가`;
    $("#pvEv").innerHTML = (list.length
      ? list.map((x) => `<button type="button" class="ev" data-ev="${x.i}" title="누르면 왼쪽 [일정] 탭의 이 항목으로 이동합니다"><b>${md(x.e.date)}</b><span>${esc(x.e.title || "(제목 없음)")}</span></button>`).join("")
      : `<div class="empty">${boardMonth == null ? "일정이 없습니다. 좌측 [일정] 탭에서 추가하세요." : `${boardMonth}월에 등록된 일정이 없습니다.`}</div>`) +
      `<button type="button" class="ev-add" data-addmonth="${boardMonth == null ? "" : boardMonth}">${esc(addLb)}</button>`;
    $("#stCal").innerHTML = `<b>행사 ${data.schedule.length}건</b> 보드 학사일정에 그대로 얹힙니다`;

    renderStrip();
    renderStats();
  }

  function renderStrip() {
    const vals = [
      [data.depts.length, "부서", false],
      [totalRows(), "업무", false],
      [homeRows(), "담임 칸", false],
      [data.schedule.length, "행사 (학사일정)", false],
      [totalRows() - namedRows(), "이름 칸 비어 있음", true],
    ];
    $("#stripVals").innerHTML = vals.map(([n, l, empty]) => `<div class="v${empty && n > 0 ? " is-empty" : ""}"><b>${n}</b><span>${l}</span></div>`).join("");
    $("#stripFoot").textContent = `3종 모두 최신 · ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 반영 · 이름을 채우면 3종에 동시에 들어갑니다`;
  }

  function renderStats() {
    const t = totalRows() || 1;
    const p1 = Math.round((namedRows() / t) * 100);
    const cls = classRows();
    const p2 = cls.length ? Math.round((cls.filter((c) => c.name).length / cls.length) * 100) : 0;
    const p3 = Math.min(100, Math.round((data.schedule.length / 12) * 100));
    $("#o1st").textContent = p1 >= 100 ? "완료" : `진행 ${p1}%`;
    $("#o1bar").style.width = p1 + "%";
    $("#o1desc").textContent = `부서 ${data.depts.length} · 업무 ${totalRows()} · 담임 ${homeRows()}칸 · 이름 ${namedRows()}/${totalRows()}`;
    $("#o2st").textContent = p2 >= 100 ? "완료" : p2 ? `진행 ${p2}%` : "대기";
    $("#o2bar").style.width = p2 + "%";
    $("#o2desc").textContent = `3일차 운영계획 · 부장·담임 · 분장 · 학사일정 · 시수배정 · 서식·링크 · 복무연수`;
    $("#o3st").textContent = p3 >= 100 ? "완료" : p3 ? `진행 ${p3}%` : "대기";
    $("#o3bar").style.width = p3 + "%";
    $("#o3desc").textContent = `${data.year}. 3 ~ ${data.year + 1}. 2 · 행사 ${data.schedule.length}건 · 보드에 바로 반영`;
    const nxt = [
      `${totalRows() - namedRows()}칸 담당 채우기`,
      `${cls.filter((c) => !c.name).length}학급 담임 정하기`,
      "2027 교육청 학사일정 받기",
    ];
    $("#oNext").innerHTML = nxt.map((s, i) => `<div><b>${i + 1}</b><span>${esc(s)}</span></div>`).join("");
  }

  /* ── 화면: 체크리스트 (기본 8단계 + 내가 추가한 할 일) ── */
  function checkEditForm(step) {
    const v = step || { title: "", desc: "", date: "" };
    return `<div class="chk-edit" data-editid="${step ? esc(step.id) : "new"}">
      <label>제목 <input type="text" name="ctitle" value="${esc(v.title)}" maxlength="60" placeholder="예: 신입생 반 편성표 마감"></label>
      <label>메모 <input type="text" name="cdesc" value="${esc(v.desc || "")}" maxlength="140" placeholder="선택 · 자세한 내용"></label>
      <label>시기 <input type="text" name="cdate" value="${esc(v.date || "")}" maxlength="30" placeholder="예: 1.18 ~ 1.22"></label>
      <div class="chk-edit-btns">
        <button type="button" class="btn btn--sm btn--primary" data-csave>${step ? "수정 저장" : "추가"}</button>
        <button type="button" class="btn btn--sm" data-ccancel>취소</button>
      </div>
    </div>`;
  }

  function renderCheck() {
    const all = allSteps();
    const done = all.filter((s) => checks[s.id]).length;
    $("#pgN").textContent = done;
    const pt = $("#pgTotal"); if (pt) pt.textContent = all.length;
    $("#pgBar").style.width = Math.round((done / Math.max(1, all.length)) * 100) + "%";
    const firstUndone = all.find((s) => !checks[s.id]);
    const rows = all.map((s, i) => {
      if (editingStep === s.id) return `<li class="tl-row"><div class="chk-edit-wrap">${checkEditForm(s)}</div></li>`;
      const isDone = !!checks[s.id];
      const isNow = !isDone && firstUndone && firstUndone.id === s.id;
      const btn = `<button class="tl-item${isDone ? " is-done" : isNow ? " is-now" : ""}" type="button" data-step="${esc(s.id)}" aria-pressed="${isDone}">
        <span class="tl-dot">${isDone ? "✓" : i + 1}</span>
        <span class="tl-t">
          <span class="r1"><b>${esc(s.title)}</b>${s.tag ? `<span class="tagx ${esc(s.tagc || "")}">${esc(s.tag)}</span>` : ""}${s.custom ? `<span class="tagx tagx--my">내가 추가</span>` : ""}${isNow ? `<span class="tagx">지금</span>` : ""}</span>
          <span class="s">${esc(s.desc || "")}</span>
        </span>
        <span class="tl-date">${esc(s.date || "")}</span>
      </button>`;
      if (!s.custom) return `<li class="tl-row">${btn}</li>`;
      return `<li class="tl-row tl-row--custom">${btn}<span class="tl-ctl">
        <button type="button" class="ctlbtn" data-cedit="${esc(s.id)}" title="수정" aria-label="수정">✎</button>
        <button type="button" class="ctlbtn ctlbtn--del" data-cdel="${esc(s.id)}" title="삭제" aria-label="삭제">✕</button>
      </span></li>`;
    }).join("");
    const addForm = editingStep === "new" ? `<li class="tl-row"><div class="chk-edit-wrap">${checkEditForm(null)}</div></li>` : "";
    $("#chkList").innerHTML = rows + addForm;
    if (editingStep) {
      const inp = $("#chkList .chk-edit input[name=ctitle]");
      if (inp) { try { inp.focus(); } catch (e) { /* noop */ } }
    }
  }

  function saveCustomStepFromForm() {
    const box = $("#chkList .chk-edit");
    if (!box) return;
    const ti = box.querySelector("input[name=ctitle]");
    const title = ti ? ti.value.trim() : "";
    if (!title) { toast("제목을 적어 주세요."); if (ti) ti.focus(); return; }
    const desc = (box.querySelector("input[name=cdesc]") || {}).value || "";
    const date = (box.querySelector("input[name=cdate]") || {}).value || "";
    const id = box.dataset.editid;
    if (id === "new") {
      customSteps.push({ id: "c" + Date.now().toString(36) + Math.floor(Math.random() * 1000), title, desc: desc.trim(), date: date.trim() });
    } else {
      const it = customSteps.find((x) => x.id === id);
      if (it) { it.title = title; it.desc = desc.trim(); it.date = date.trim(); }
    }
    editingStep = null;
    save(CHK_ITEMS, customSteps);
    renderCheck();
    toast(id === "new" ? "할 일을 추가했습니다. 이 브라우저에만 저장됩니다." : "할 일을 수정했습니다.");
  }

  function switchView(v) {
    view = v;
    $$(".ops-tab").forEach((b) => { const on = b.dataset.view === v; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", String(on)); });
    $("#viewWork").classList.toggle("is-on", v === "work");
    $("#viewCheck").classList.toggle("is-on", v === "check");
    if (v === "check") renderCheck();
    try { window.scrollTo({ top: 0, behavior: "instant" }); } catch (e) { window.scrollTo(0, 0); }
  }

  /* ── 12개월 보드 → 왼쪽 [일정] 탭 연결 ───────────── */
  function setPanelTab(name) {
    ptab = name;
    $$(".ptab").forEach((x) => { const on = x.dataset.ptab === ptab; x.classList.toggle("is-on", on); x.setAttribute("aria-selected", String(on)); });
    renderPanel();
  }

  function focusSchedule(i) {
    if (!data.schedule[i]) return;
    switchView("work");
    setPanelTab("sched");
    setTimeout(() => {
      const el = $(`#panelBody [data-sch="${i}"][data-f="title"]`);
      if (!el) return;
      try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { try { el.scrollIntoView(); } catch (e2) { /* noop */ } }
      try { el.focus(); el.select(); } catch (e3) { /* noop */ }
    }, 40);
  }

  function addScheduleForMonth(m) {
    let ds;
    if (m != null) {
      const y = m >= 3 ? data.year : data.year + 1;
      ds = `${y}-${pad(m)}-01`;
    } else {
      const last = data.schedule[data.schedule.length - 1];
      const d = last ? parseISO(last.date) : new Date(data.year, 2, 1);
      const nd = d ? new Date(d.getTime() + 604800000) : new Date();
      ds = iso(nd);
    }
    const item = { date: ds, title: "", kind: "행사" };
    data.schedule.push(item);
    data.schedule.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    persist(true); renderPanel(); renderRight(); renderCheck();
    focusSchedule(data.schedule.indexOf(item));
  }

  function renderDday() {
    const d = dday();
    const el = $("#ddLabel"), sub = $("#ddSub");
    if (d == null) { el.textContent = "—"; sub.textContent = "워크숍 날짜를 정하세요"; return; }
    el.textContent = d === 0 ? "D-DAY" : d > 0 ? `D-${d}` : `D+${-d}`;
    const w = parseISO(data.workshop.start);
    sub.textContent = `${w.getMonth() + 1}.${w.getDate()}(${WD[w.getDay()]}) 워크숍 1일차`;
  }

  function renderHeader() {
    const t = new Date();
    $("#opToday").textContent = `${t.getFullYear()}. ${t.getMonth() + 1}. ${t.getDate()}. ${WD[t.getDay()]}`;
    $("#opSub").textContent = `${String(data.school || "주례중학교").replace(/학교$/, "")} · ${data.year}학년도 신학기`;
    $("#opYearChip").textContent = `${data.year - 1} 틀에서 시작`;
  }

  /* ── A4 시트 HTML ─────────────────────────────────── */
  function sheetDuty(withNames) {
    const rows = [];
    data.depts.forEach((d) => (d.rows || []).forEach((r, i) => rows.push({ d: d.name, first: i === 0, r })));
    const cnt = rows.length;
    return `<div class="sheet" data-sheet="duty">
      <h3>${data.year}학년도 업무분장표</h3>
      <div class="sh-sub">${esc(data.school)} · 부서 ${data.depts.length} · 업무 ${cnt} · ${data.year}. 3. 1. 시행</div>
      <table><colgroup><col style="width:12%"><col style="width:15%"><col style="width:11%"><col style="width:7%"><col style="width:55%"></colgroup>
      <thead><tr><th>부서</th><th>업무</th><th>담당</th><th>담임</th><th>주요업무내용</th></tr></thead>
      <tbody>${rows.map((x) => `<tr><td class="c">${x.first ? esc(x.d) : ""}</td><td>${esc(x.r.task)}</td><td class="c">${esc(withNames ? x.r.name || "" : "")}</td><td class="c">${x.r.home ? "○" : ""}</td><td>${esc(x.r.note || "")}</td></tr>`).join("")}</tbody></table>
      <p class="sh-note">※ 담임 칸의 ○는 담임 겸임을 뜻합니다. ${withNames ? "담당자 이름은 화면에서 입력한 값입니다." : "담당자 칸은 비워 두었습니다 — 확정 후 한글에서 채우거나 화면에서 이름을 넣어 다시 내려받으세요."}</p>
    </div>`;
  }

  function sheetCal() {
    const byMon = {};
    data.schedule.forEach((e) => { const d = parseISO(e.date); if (d) (byMon[d.getMonth() + 1] = byMon[d.getMonth() + 1] || []).push(e); });
    const months = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];
    const rows = months.map((m) => {
      const list = (byMon[m] || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      return `<tr><td class="c" style="font-weight:750">${m}월</td><td style="width:12%" class="c">${list.map((e) => md(e.date)).join("<br>")}</td><td>${list.map((e) => esc(e.title)).join("<br>") || ""}</td></tr>`;
    }).join("");
    return `<div class="sheet" data-sheet="cal">
      <h3>${data.year}학년도 연간 학사일정(초안)</h3>
      <div class="sh-sub">${esc(data.school)} · ${data.year}. 3. 1. ~ ${data.year + 1}. 2. 28. · 행사 ${data.schedule.length}건</div>
      <table><colgroup><col style="width:9%"><col style="width:12%"><col style="width:79%"></colgroup>
      <thead><tr><th>월</th><th>일자</th><th>행사</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="sh-note">※ 초안입니다. 교육청 확정 학사일정과 학교운영위원회 심의 결과를 반영해 확정해 주세요. 수업일수·고사 일정은 교육과정부와 함께 확인합니다.</p>
      <span class="page-tag">1 / 1</span>
    </div>`;
  }

  function sheetToc() {
    const secs = (window.OPENPKG_HWPX && window.OPENPKG_HWPX.SECTIONS) || [];
    return `<div class="sheet" data-sheet="toc">
      <h3>${data.year}학년도 교직원 워크숍 자료 — 목차</h3>
      <div class="sh-sub">${esc(data.school)} · ${fullDate(data.workshop.start)} ~ ${fullDate(data.workshop.end)} · ${esc(data.workshop.place)}</div>
      ${secs.map((s) => `<div class="tocline"><span><b style="display:inline;color:#2F5FE0">${esc(s.no)}</b> ${esc(s.title)}</span><b>${s.page}쪽</b></div>`).join("")}
      <p class="sh-note">※ hwpx로 내려받으면 위 순서대로 쪽이 나뉜 배부용 책자가 만들어집니다(이름을 채우면 쪽수가 늘 수 있습니다). 부서·업무·담당·일정은 이 화면에서 고친 값이 그대로 들어갑니다.</p>
      <span class="page-tag">1 / 1</span>
    </div>`;
  }
  function tocInner() {
    return sheetToc().replace(/^<div class="sheet"[^>]*>/, "").replace(/<span class="page-tag">[^<]*<\/span>\s*<\/div>$/, "");
  }

  /* ── A4 쪽수 측정 (210mm 폭 기준) ──────────────── */
  /* 인쇄 본문 폭(A4 210mm - 좌우 여백 12mm×2 = 186mm)으로 그려 실제 쪽 높이를 잽니다.
     A4 한 쪽 본문 높이 = 297mm - 위아래 12mm×2 = 273mm ≈ 1032px */
  const A4_BODY_H = 1032;
  function measureSheet(html) {
    const box = document.createElement("div");
    box.className = "measure-a4";
    box.style.cssText = "position:absolute;left:-9999px;top:0;width:186mm;visibility:hidden";
    box.innerHTML = html;
    document.body.appendChild(box);
    const h = box.scrollHeight;
    box.remove();
    return h;
  }

  /* ── 인쇄 ─────────────────────────────────────────── */
  function printSheet(html, landscape) {
    const area = $("#printArea");
    area.innerHTML = html;
    $("#printStyle").innerHTML = `<style>@page{size:A4 ${landscape ? "landscape" : "portrait"};margin:12mm}</style>`;
    window.print();
  }

  /* ── 모달 ─────────────────────────────────────────── */
  let modalPrint = null;
  function openModal(title, html, printHtml, landscape) {
    $("#pvTitle").textContent = title;
    $("#pvBody").innerHTML = html;
    modalPrint = { html: printHtml || html, landscape: !!landscape };
    $("#pvModal").hidden = false;
    $("#btnPvPrint").hidden = !modalPrint;
  }
  function closeModal() { $("#pvModal").hidden = true; modalPrint = null; }

  /* ── 파일 내려받기 ──────────────────────────────── */
  function download(blob, filename) {
    const a = document.createElement("a");
    const url = URL.createObjectURL(blob);
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function safeName(s) { return String(s).replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim(); }

  function toast(msg, ms) {
    const t = $("#toast");
    t.textContent = msg; t.hidden = false; t.style.opacity = "1";
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }

  function ensureHwpx() {
    if (!window.OPENPKG_HWPX || !window.OPENPKG_HWPX.ready()) {
      toast("한글 부품(hwpx-base.js)을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.", 4200);
      return false;
    }
    return true;
  }

  function dutyHwpx() {
    if (!ensureHwpx()) return;
    try {
      const blob = window.OPENPKG_HWPX.buildDuty(data, { withNames: $("#optNames").checked });
      download(blob, safeName(`${data.year}학년도 업무분장표`) + ".hwpx");
      $("#liveTag").innerHTML = `<i></i>${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 내려받음`;
      toast("업무분장표 hwpx를 내려받았습니다. 한글에서 열어 확인하세요.");
    } catch (e) { toast("hwpx를 만들지 못했습니다: " + (e && e.message ? e.message : e), 4200); }
  }

  async function wsHwpx() {
    if (!ensureHwpx()) return;
    const btn = $("#btnWsHwpx");
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = "만드는 중…"; }
    try {
      const blob = await window.OPENPKG_HWPX.buildWorkshop(data, { withNames: $("#optNames").checked });
      download(blob, safeName(`${data.year}학년도 교직원 워크숍 자료`) + ".hwpx");
      toast(customTplInfo ? "올린 양식 틀로 워크숍 자료 hwpx를 내려받았습니다." : "학교 원본 틀 그대로 워크숍 자료 hwpx를 내려받았습니다(여백·글꼴·표 유지).", 3400);
    } catch (e) { toast("hwpx를 만들지 못했습니다: " + (e && e.message ? e.message : e), 4200); }
    finally { if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || "hwpx 내려받기"; } }
  }

  /* ── 워크숍 양식(.hwpx) : 기본 학교 원본 틀 / 내가 올린 틀 ── */
  function refreshTplUi() {
    const nameEl = $("#tplName"), resetBtn = $("#btnTplReset");
    if (!nameEl) return;
    if (customTplInfo) {
      nameEl.textContent = `올린 양식: ${customTplInfo.name} · 글자·표 자동 치환`;
      resetBtn.hidden = false;
    } else {
      nameEl.textContent = "학교 원본 틀 · 2026 워크숍 양식(실명 0건)";
      resetBtn.hidden = true;
    }
  }
  async function initTemplate() {
    try {
      if (window.OPENPKG_HWPX && window.OPENPKG_HWPX.loadCustomTemplate) {
        const c = await window.OPENPKG_HWPX.loadCustomTemplate();
        customTplInfo = c ? { name: c.name } : null;
      }
    } catch (e) { customTplInfo = null; }
    refreshTplUi();
  }
  async function uploadTemplate(file) {
    try {
      const buf = await file.arrayBuffer();
      const u8 = new Uint8Array(buf.slice(0, 4));
      if (!(u8[0] === 0x50 && u8[1] === 0x4b)) { toast("hwpx(PK zip) 파일이 아닙니다. 한글에서 저장한 .hwpx를 골라 주세요.", 3800); return; }
      if (file.size > 30 * 1024 * 1024) { toast("양식 파일이 너무 큽니다(30MB 이하).", 3600); return; }
      await window.OPENPKG_HWPX.saveCustomTemplate(file.name, buf);
      customTplInfo = { name: file.name };
      refreshTplUi();
      toast("양식을 올렸습니다. 이 브라우저(IndexedDB)에만 저장되고, 워크숍 hwpx를 내려받을 때 이 틀로 바꿔 끼웁니다.", 4200);
    } catch (e) { toast("양식을 저장하지 못했습니다: " + (e && e.message ? e.message : e), 4200); }
  }

  function boardSync() {
    if (!data.schedule.length) { toast("일정이 없습니다. 좌측 [일정] 탭에서 먼저 추가하세요."); return; }
    const cur = load(BOARD_KEY, []);
    const list = Array.isArray(cur) ? cur : [];
    const ids = new Set(list.map((e) => e.id));
    let added = 0, skipped = 0;
    data.schedule.forEach((e, i) => {
      const id = "op7-" + String(e.date).replace(/-/g, "") + "-" + i;
      if (ids.has(id)) { skipped++; return; }
      list.push({ id, start: e.date, end: e.date, title: e.title || "(제목 없음)", dept: ["교무기획부"], owner: "", time: "", place: "", target: "", kind: e.kind || "행사", note: "신학기 오픈 패키지에서 반영", source: "openpkg" });
      ids.add(id); added++;
    });
    const ok = save(BOARD_KEY, list);
    if (!ok) { toast("보드에 저장하지 못했습니다(저장 공간 확인)."); return; }
    toast(added ? `${added}건을 학사일정 보드에 얹었습니다.${skipped ? ` (이미 있던 ${skipped}건은 건너뜀)` : ""}` : `이미 모두 반영되어 있습니다 (${skipped}건).`, 3600);
  }

  /* ── CSV ──────────────────────────────────────────── */
  function csvOf() {
    const q = (v) => {
      const s = String(v == null ? "" : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = ["부서,업무,담당,담임여부,주요업무내용"];
    data.depts.forEach((d) => (d.rows || []).forEach((r) => lines.push([d.name, r.task, r.name || "", r.home ? "○" : "", r.note || ""].map(q).join(","))));
    return "\uFEFF" + lines.join("\r\n");
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell.length || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
    return rows.filter((r) => r.some((v) => String(v).trim() !== ""));
  }

  function importCsv(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let text = "";
      try { text = new TextDecoder("utf-8", { fatal: false }).decode(fr.result); } catch (e) { text = ""; }
      if (!text || text.indexOf("\uFFFD") >= 0) {
        try { text = new TextDecoder("euc-kr").decode(fr.result); } catch (e) { /* noop */ }
      }
      const rows = parseCsv(text.replace(/^\uFEFF/, ""));
      if (!rows.length) { toast("CSV에서 읽을 줄을 찾지 못했습니다."); return; }
      const first = rows[0].map((s) => String(s).trim());
      const hasHead = /부서|업무/.test(first.join(""));
      const body = hasHead ? rows.slice(1) : rows;
      const map = new Map();
      body.forEach((r) => {
        const [dept, task, name, home, note] = [r[0], r[1], r[2], r[3], r[4]];
        const dn = String(dept || "").trim() || "미분류";
        if (!map.has(dn)) map.set(dn, []);
        map.get(dn).push({
          task: String(task || "").trim(),
          name: String(name || "").trim(),
          home: /^(○|o|O|y|Y|담임|true|1)$/.test(String(home || "").trim()),
          note: String(note || "").trim(),
        });
      });
      if (!map.size) { toast("부서·업무 열을 읽지 못했습니다. 열 순서(부서,업무,담당,담임여부,주요업무내용)를 확인해 주세요."); return; }
      if (!confirm(`CSV의 부서 ${map.size}개로 지금 틀을 바꿉니다.\n지금 화면의 편집 내용은 사라집니다. 계속할까요?`)) return;
      data.depts = Array.from(map.entries()).map(([name, rows2]) => ({ name, rows: rows2 }));
      openDept = 0;
      persist(true); renderPanel(); renderRight(); renderCheck(); renderHeader();
      toast(`CSV를 불러왔습니다 — 부서 ${data.depts.length} · 업무 ${totalRows()}건`);
    };
    fr.readAsArrayBuffer(file);
  }

  /* ── 이벤트 ───────────────────────────────────────── */
  function bind() {
    /* 접근 권한 */
    const p = new URLSearchParams(location.search);
    const mode = (p.get("mode") || "").toLowerCase();
    const allowed = mode === "leader" || mode === "admin";
    document.body.dataset.access = allowed ? "leader" : "locked";
    $("#gate").hidden = allowed;
    $("#app").hidden = !allowed;
    if (!allowed) return;

    renderHeader(); renderDday(); renderPanel(); renderRight(); renderCheck();
    initTemplate();

    /* 12개월 보드: 달 선택 + 일정 목록 → 왼쪽 [일정] 탭 연결 */
    $("#pvCal").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-month]");
      if (!b) return;
      const mv = b.dataset.month;
      boardMonth = mv === "" ? null : +mv;
      renderRight();
    });
    $("#pvEv").addEventListener("click", (ev) => {
      const add = ev.target.closest("[data-addmonth]");
      if (add) {
        const mv = add.dataset.addmonth;
        addScheduleForMonth(mv === "" ? null : +mv);
        return;
      }
      const eb = ev.target.closest("[data-ev]");
      if (eb) focusSchedule(+eb.dataset.ev);
    });

    /* 학교 양식(.hwpx) 올리기 / 되돌리기 */
    $("#btnTplUp").addEventListener("click", () => $("#tplFile").click());
    $("#tplFile").addEventListener("change", (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (f) uploadTemplate(f);
      ev.target.value = "";
    });
    $("#btnTplReset").addEventListener("click", async () => {
      if (!confirm("올린 양식을 지우고 학교 원본 기본 양식(실명 0건)으로 되돌립니다.")) return;
      try { await window.OPENPKG_HWPX.clearCustomTemplate(); } catch (e) { /* noop */ }
      customTplInfo = null; refreshTplUi();
      toast("기본 양식으로 되돌렸습니다.");
    });

    /* 화면 전환 */
    $$(".ops-tab").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));

    /* 편집 탭 */
    $$(".ptab").forEach((b) => b.addEventListener("click", () => {
      ptab = b.dataset.ptab;
      $$(".ptab").forEach((x) => { const on = x.dataset.ptab === ptab; x.classList.toggle("is-on", on); x.setAttribute("aria-selected", String(on)); });
      renderPanel();
    }));

    /* 패널 입력 (재렌더 없이 상태만 갱신 → 타이핑 끊김 없음) */
    $("#panelBody").addEventListener("input", (ev) => {
      const t = ev.target;
      if (t.dataset.cls) { data.classes[t.dataset.cls] = Math.max(0, Math.min(15, Number(t.value) || 0)); persist(); renderRight(); renderCheck(); return; }
      if (t.dataset.ws) { data.workshop[t.dataset.ws] = t.value; persist(); renderDday(); renderRight(); renderCheck(); return; }
      if (t.dataset.hr) { data.homeroom[t.dataset.hr] = t.value; persist(); renderRight(); renderCheck(); return; }
      if (t.dataset.sch != null && t.dataset.f) {
        const i = +t.dataset.sch;
        if (!data.schedule[i]) return;
        data.schedule[i][t.dataset.f] = t.value;
        persist(); renderRight(); renderCheck();
        return;
      }
      const host = t.closest("[data-ri]");
      const di = t.dataset.di != null ? t.dataset.di : host ? host.dataset.di : null;
      const ri = t.dataset.ri != null ? t.dataset.ri : host ? host.dataset.ri : null;
      if (di == null) return;
      const dep = data.depts[+di];
      if (!dep) return;
      if (t.dataset.f === "dname") { dep.name = t.value; persist(); renderRight(); renderCheck(); return; }
      if (ri == null) return;
      const r = (dep.rows || [])[+ri];
      if (!r) return;
      r[t.dataset.f] = t.value;
      if (t.dataset.f === "note") autoGrow();
      persist(); renderRight(); renderCheck();
    });

    /* 패널 클릭 */
    $("#panelBody").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-act]");
      if (!b) return;
      const act = b.dataset.act;
      const rowEl = b.closest("[data-ri]") || b.closest("[data-di]");
      const diSrc = b.dataset.di != null ? b.dataset.di : rowEl ? rowEl.dataset.di : null;
      const riSrc = b.dataset.ri != null ? b.dataset.ri : rowEl ? rowEl.dataset.ri : null;
      const di = diSrc != null ? +diSrc : null;
      const ri = riSrc != null && !isNaN(+riSrc) ? +riSrc : null;
      if (act === "toggle") {
        openDept = openDept === di ? -1 : di; renderPanel(); return;
      }
      if (act === "rename") {
        if (di == null || !data.depts[di]) return;
        const nm = prompt("부서 이름", data.depts[di].name);
        if (nm == null) return;
        const v = nm.trim();
        if (!v) { toast("부서 이름을 비울 수 없습니다."); return; }
        data.depts[di].name = v; persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "home") {
        if (di == null || ri == null || !data.depts[di]) return;
        const r = data.depts[di].rows[ri]; if (!r) return;
        r.home = !r.home; persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "delrow") {
        if (di == null || ri == null || !data.depts[di]) return;
        const r = data.depts[di].rows[ri]; if (!r) return;
        data.depts[di].rows.splice(ri, 1); persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "addrow") {
        if (di == null || !data.depts[di]) return;
        (data.depts[di].rows = data.depts[di].rows || []).push({ task: "", name: "", home: false, note: "" });
        openDept = di; persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "deldept") {
        if (di == null || !data.depts[di]) return;
        if (!confirm(`「${data.depts[di].name}」 부서와 그 안의 업무 ${data.depts[di].rows.length}건을 지웁니다.`)) return;
        data.depts.splice(di, 1); if (openDept >= data.depts.length) openDept = data.depts.length - 1;
        persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "addsch") {
        addScheduleForMonth(boardMonth);
        return;
      }
      if (act === "delsch") {
        data.schedule.splice(+b.dataset.i, 1); persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
      if (act === "resetsch") {
        if (!confirm("학사일정을 2027학년도 초안 기본값으로 되돌립니다.")) return;
        data.schedule = freshData().schedule; persist(true); renderPanel(); renderRight(); renderCheck(); return;
      }
    });

    /* 패널 도구 */
    $("#btnAddDept").addEventListener("click", () => {
      const name = prompt("새 부서 이름", "새 부서");
      if (!name) return;
      data.depts.push({ name: name.trim(), rows: [{ task: "부 장", name: "", home: false, note: "" }] });
      openDept = data.depts.length - 1; persist(true); renderPanel(); renderRight(); renderCheck();
    });
    $("#btnFillSample").addEventListener("click", () => {
      let n = 0;
      data.depts.forEach((d) => (d.rows || []).forEach((r) => {
        if (!String(r.name || "").trim()) {
          r.name = /부\s*장/.test(r.task) ? `부장 ${String.fromCharCode(65 + (n++ % 26))}` : `교사 ${String.fromCharCode(65 + (n++ % 26))}`;
        }
      }));
      persist(true); renderPanel(); renderRight(); renderCheck();
      toast("이름 칸을 자리표시자(교사 A, 교사 B …)로 채웠습니다. 실제 이름은 내 PC에서만 입력하세요.");
    });
    $("#btnClearNames").addEventListener("click", () => {
      data.depts.forEach((d) => (d.rows || []).forEach((r) => { r.name = ""; }));
      Object.keys(data.homeroom).forEach((k) => { data.homeroom[k] = ""; });
      persist(true); renderPanel(); renderRight(); renderCheck(); toast("이름 칸을 모두 비웠습니다.");
    });
    $("#btnCsvIn").addEventListener("click", () => $("#csvFile").click());
    $("#csvFile").addEventListener("change", (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (f) importCsv(f);
      ev.target.value = "";
    });
    $("#btnCsvOut").addEventListener("click", () => {
      const csv = csvOf();
      download(new Blob([csv], { type: "text/csv;charset=utf-8" }), safeName(`${data.year}학년도 업무분장`) + ".csv");
      toast("CSV로 내보냈습니다. 엑셀에서 바로 열립니다.");
    });

    $("#btnReset").addEventListener("click", () => {
      if (!confirm("화면의 편집 내용(부서·업무·이름·인원·일정)을 2026 틀 기본값으로 되돌립니다.\n되돌리면 복구할 수 없습니다. 계속할까요?")) return;
      data = freshData(); checks = {};
      persist(true); save(CHK, checks);
      renderHeader(); renderDday(); renderPanel(); renderRight(); renderCheck();
      toast("기본 틀로 되돌렸습니다.");
    });

    /* 3종 동작 */
    $("#optNames").addEventListener("change", renderRight);
    $("#btnDutyHwpx").addEventListener("click", dutyHwpx);
    $("#btnWsHwpx").addEventListener("click", wsHwpx);
    $("#btnDutyA4").addEventListener("click", () => {
      const withNames = $("#optNames").checked;
      const html = sheetDuty(withNames);
      const pages = Math.max(1, Math.ceil(measureSheet(html) / A4_BODY_H));
      openModal(`① 업무분장표 A4 미리보기 · ${pages}쪽`, html, html, false);
    });
    $("#btnWsToc").addEventListener("click", () => {
      const html = `<div class="sheet" style="min-height:auto">${tocInner()}</div>`;
      openModal("② 워크숍 자료 목차 (배부용 8쪽)", html, null, false);
      $("#btnPvPrint").hidden = true;
    });
    $("#btnCalA4").addEventListener("click", () => {
      const html = sheetCal();
      const pages = Math.max(1, Math.ceil(measureSheet(html) / A4_BODY_H));
      openModal(`③ 학사일정 A4 ${pages}장${pages > 1 ? " (내용을 줄이면 1장)" : " · 1장"}`, html, html, false);
    });
    $("#btnBoard").addEventListener("click", boardSync);
    $("#btnAll").addEventListener("click", () => {
      dutyHwpx();
      setTimeout(wsHwpx, 700);
      setTimeout(() => toast("hwpx 2종을 내려받았습니다. 학사일정은 [A4 1장]으로 인쇄하거나 [보드에 반영]하세요.", 3800), 1400);
    });
    $("#btnGoNames").addEventListener("click", () => {
      switchView("work");
      setPanelTab("people");
      $("#panelBody").scrollTop = 0;
    });

    /* 체크리스트 — 기본 8단계 체크 + 내가 추가한 할 일 추가·수정·삭제 */
    $("#chkList").addEventListener("click", (ev) => {
      const eBtn = ev.target.closest("[data-cedit]");
      if (eBtn) { editingStep = eBtn.dataset.cedit; renderCheck(); return; }
      const dBtn = ev.target.closest("[data-cdel]");
      if (dBtn) {
        const id = dBtn.dataset.cdel;
        const it = customSteps.find((x) => x.id === id);
        if (!it) return;
        if (!confirm(`「${it.title || "제목 없음"}」 할 일을 지웁니다.`)) return;
        customSteps = customSteps.filter((x) => x.id !== id);
        delete checks[id];
        if (editingStep === id) editingStep = null;
        save(CHK_ITEMS, customSteps); save(CHK, checks);
        renderCheck();
        toast("할 일을 지웠습니다.");
        return;
      }
      if (ev.target.closest("[data-ccancel]")) { editingStep = null; renderCheck(); return; }
      if (ev.target.closest("[data-csave]")) { saveCustomStepFromForm(); return; }
      const b = ev.target.closest("[data-step]");
      if (!b) return;
      const id = b.dataset.step;
      checks[id] = !checks[id];
      save(CHK, checks); renderCheck();
    });
    $("#chkList").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && ev.target.closest(".chk-edit")) { ev.preventDefault(); saveCustomStepFromForm(); }
      else if (ev.key === "Escape" && ev.target.closest(".chk-edit")) { editingStep = null; renderCheck(); }
    });
    $("#btnChkAdd").addEventListener("click", () => {
      editingStep = "new";
      renderCheck();
      const li = $("#chkList .chk-edit-wrap");
      if (li) { try { li.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) { /* noop */ } }
    });
    $("#btnChkReset").addEventListener("click", () => {
      if (!customSteps.length && !Object.keys(checks).length) { toast("되돌릴 내용이 없습니다."); return; }
      if (!confirm("추가한 할 일과 체크 표시를 모두 지우고 기본 8단계로 되돌립니다.")) return;
      customSteps = []; checks = {}; editingStep = null;
      save(CHK_ITEMS, customSteps); save(CHK, checks);
      renderCheck();
      toast("기본 8단계로 되돌렸습니다.");
    });
    $$("[data-go]").forEach((b) => b.addEventListener("click", () => {
      const go = b.dataset.go;
      if (go === "duty") dutyHwpx();
      else if (go === "dutyA4") $("#btnDutyA4").click();
      else if (go === "ws") wsHwpx();
      else if (go === "toc") $("#btnWsToc").click();
      else if (go === "board") boardSync();
      else if (go === "calA4") $("#btnCalA4").click();
    }));

    /* 모달 */
    $$("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
    $("#btnPvPrint").addEventListener("click", () => { if (modalPrint) printSheet(modalPrint.html, modalPrint.landscape); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#pvModal").hidden) closeModal(); });

    $("#saveState").textContent = "이 브라우저에만 저장";
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
