/* 주례중 교무 오픈 패키지 — 한글(.hwpx) 문서 생성 (openpkg-hwpx.js)
 * · 생성 구조는 grade-helper(결시 처리 도우미)에서 한컴오피스 문서로 검증한 OWPML 부품(hwpx-base.js)을 그대로 씁니다.
 * · ① 업무분장표 ② 2월 교직원 워크숍 자료(10쪽 책자) 두 종을 만듭니다.
 * · 실명은 넣지 않습니다 — 화면에서 사용자가 넣은 값(브라우저 localStorage)만 문서로 나갑니다.
 */
(function (global) {
  "use strict";

  const BASE = global.HWPX_BASE || null;
  const SECPR = (BASE && BASE.SECPR) || "";
  const BODY_W = 53860; /* A4 59528 - 좌우 여백 2834×2 */

  /* ── 공통 유틸 ───────────────────────────────────── */
  function x(t) {
    return String(t == null ? "" : t)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (a) => { let c = 0xFFFFFFFF; for (const b of a) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

  /* 압축 없는 zip — mimetype이 첫 항목이어야 한글이 알아봅니다 */
  function zip(files) {
    const enc = new TextEncoder(), out = [], dir = [];
    let off = 0;
    const u16 = (n) => [n & 255, (n >>> 8) & 255];
    const u32 = (n) => [...u16(n & 65535), ...u16(n >>> 16)];
    files.forEach(([name, text]) => {
      const nm = enc.encode(name), data = enc.encode(text);
      const common = [...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc32(data)), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0)];
      const local = new Uint8Array([...u32(0x04034b50), ...common]);
      out.push(local, nm, data);
      dir.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += local.length + nm.length + data.length;
    });
    const size = dir.reduce((n, a) => n + a.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u32(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(off), ...u16(0)]);
    return new Blob([...out, ...dir, end], { type: "application/hwp+zip" });
  }

  /* ── 문단 ─────────────────────────────────────────── */
  const P = { left: "13", center: "20", justify: "0" };
  const C = { body: "1", small: "2", bold: "10", title: "11", sub: "14", cover: "5", big: "16" };

  function run(text, charPr) {
    return `<hp:run charPrIDRef="${charPr}"><hp:t>${x(text)}</hp:t></hp:run>`;
  }
  function para(text, charPr, paraPr) {
    return `<hp:p paraPrIDRef="${paraPr || P.left}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${run(text, charPr || C.body)}</hp:p>`;
  }
  function lines(text, charPr, paraPr) {
    return String(text == null ? "" : text).split("\n").map((l) => para(l, charPr, paraPr)).join("");
  }
  /* 문서 첫 문단 — secPr(용지 설정)은 반드시 첫 run에 한 번 들어갑니다 */
  function firstPara(text, charPr, paraPr) {
    return `<hp:p paraPrIDRef="${paraPr || P.center}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
      `<hp:run charPrIDRef="${C.body}">${SECPR}</hp:run>${run(text, charPr || C.title)}</hp:p>`;
  }
  function pageBreak() {
    return `<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="1" columnBreak="0" merged="0">${run("", C.body)}</hp:p>`;
  }
  function spacer(n) {
    return Array.from({ length: n || 1 }, () => para("", C.small, P.left)).join("");
  }

  /* ── 표 ───────────────────────────────────────────── */
  function table(opt) {
    const widths = opt.widths || [50, 50];
    const rows = opt.rows || [];
    const cols = widths.length;
    const W = widths.map((w) => Math.round(BODY_W * w / 100));
    const small = opt.small !== false;
    const bodyPr = small ? "2" : "1";
    const headPr = small ? "8" : "10";
    const aligns = opt.aligns || widths.map(() => "l");
    /* 한글 한 글자 폭 ≈ 글자 크기(HWPUNIT). 셀 좌우 여백 200을 빼고 줄 수를 넉넉히 잡습니다
       (줄 수를 적게 잡으면 글이 칸 높이를 넘어 다음 줄을 침범합니다) */
    const perChar = small ? 1050 : 1200;
    const lineH = small ? 1150 : 1450;
    const rowH = rows.map((r) => {
      let need = 1;
      r.forEach((c, ci) => {
        const per = Math.max(3, Math.floor((W[ci] - 200) / perChar));
        const n = String(c == null ? "" : c).split("\n").reduce((a, l) => a + Math.max(1, Math.ceil((l.length || 1) / per)), 0);
        need = Math.max(need, n);
      });
      return need * lineH + (opt.pad != null ? opt.pad : 200);
    });
    const total = rowH.reduce((a, b) => a + b, 0);
    const trs = rows.map((r, ri) => {
      const head = !!opt.header && ri === 0;
      return `<hp:tr>${r.map((c, ci) => {
        /* 표 안은 줄 간격 100%(paraPr 26/33) — 학교 서식처럼 촘촘하게 */
        const al = head ? "c" : (aligns[ci] || "l");
        const pp = head ? "33" : "26";
        return `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="4">` +
          `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="${W[ci]}" textHeight="${rowH[ri]}" hasTextRef="0" hasNumRef="0">` +
          lines(c, head ? headPr : bodyPr, pp) + `</hp:subList>` +
          `<hp:cellAddr colAddr="${ci}" rowAddr="${ri}"/><hp:cellSpan colSpan="1" rowSpan="1"/>` +
          `<hp:cellSz width="${W[ci]}" height="${rowH[ri]}"/><hp:cellMargin left="100" right="100" top="60" bottom="60"/></hp:tc>`;
      }).join("")}</hp:tr>`;
    }).join("");
    return `<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="1">` +
      `<hp:tbl id="0" zOrder="1" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${cols}" cellSpacing="0" borderFillIDRef="4" noAdjust="1">` +
      `<hp:sz width="${BODY_W}" widthRelTo="ABSOLUTE" height="${total}" heightRelTo="ABSOLUTE" protect="0"/>` +
      `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
      `<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>` +
      trs + `</hp:tbl></hp:run></hp:p>`;
  }

  /* ── header.xml: 굵은 글씨용 charPr 2종을 덧붙입니다 ── */
  function headerXml() {
    let h = BASE.HEADER;
    if (h.indexOf('id="20"') < 0) {
      const cp = (id, bold, height) => `<hh:charPr id="${id}" height="${height || 900}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">` +
        `<hh:fontRef hangul="2" latin="2" hanja="2" japanese="2" other="2" symbol="2" user="2"/>` +
        `<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>` +
        `<hh:spacing hangul="-10" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>` +
        `<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>` +
        `<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>` +
        (bold ? "<hh:bold/>" : "") +
        `<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>`;
      h = h.replace("</hh:charProperties>", cp(20, false, 900) + cp(21, true, 900) + "</hh:charProperties>");
      h = h.replace(/<hh:charProperties itemCnt="(\d+)">/, (m, n) => `<hh:charProperties itemCnt="${Number(n) + 2}">`);
    }
    return h;
  }

  /* ── 문서 조립 ────────────────────────────────────── */
  function buildDoc(opt) {
    if (!BASE || !SECPR) throw new Error("hwpx-base.js를 불러오지 못했습니다");
    const blocks = opt.blocks || [];
    let body = "";
    blocks.forEach((b, i) => {
      if (b.type === "page") { body += pageBreak(); return; }
      if (b.type === "table") { body += table(b); return; }
      if (b.type === "space") { body += spacer(b.n || 1); return; }
      const text = b.text || "";
      const cpr = b.role === "cover" ? C.cover : b.role === "title" ? C.title : b.role === "sub" ? C.sub : b.role === "bold" ? C.bold : b.role === "small" ? C.small : C.body;
      const ppr = b.align === "c" ? P.center : b.align === "j" ? P.justify : P.left;
      body += i === 0 ? firstPara(text, cpr, ppr) : lines(text, cpr, ppr);
    });
    if (!body) body = firstPara(opt.title || "문서");
    const sec = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>` +
      `<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">` + body + `</hs:sec>`;
    const hpf = BASE.HPF.replace(/\{\{TITLE\}\}/g, x(opt.title || "교무 오픈 패키지")).replace(/\{\{SCHOOL\}\}/g, x(opt.school || "주례중학교"));
    const prv = String(opt.preview || opt.title || "").slice(0, 3000);
    return zip([
      ["mimetype", "application/hwp+zip"],
      ["version.xml", BASE.VERSION],
      ["settings.xml", BASE.SETTINGS],
      ["META-INF/container.xml", BASE.CONTAINER],
      ["META-INF/container.rdf", BASE.RDF],
      ["META-INF/manifest.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'],
      ["Contents/content.hpf", hpf],
      ["Contents/header.xml", headerXml()],
      ["Contents/section0.xml", sec],
      ["Preview/PrvText.txt", prv],
    ]);
  }

  /* ── ① 업무분장표 ─────────────────────────────────── */
  function dutyRows(data, withNames) {
    const rows = [["부서", "업무", "담당", "담임", "주요업무내용"]];
    (data.depts || []).forEach((d) => {
      (d.rows || []).forEach((r, i) => {
        rows.push([
          i === 0 ? d.name : "",
          r.task || "",
          withNames ? (r.name || "") : "",
          r.home ? "○" : "",
          r.note || "",
        ]);
      });
    });
    return rows;
  }

  function buildDuty(data, opt) {
    opt = opt || {};
    const withNames = !!opt.withNames;
    const year = data.year || 2027;
    const cnt = (data.depts || []).reduce((n, d) => n + (d.rows || []).length, 0);
    const blocks = [
      { text: `${year}학년도 업무분장표`, role: "title", align: "c" },
      { text: `${data.school || "주례중학교"} · 부서 ${(data.depts || []).length} · 업무 ${cnt} · ${year}. 3. 1. 시행`, role: "small", align: "c" },
      { text: withNames
        ? "※ 담임 칸의 ○는 담임 겸임 · 담당자 이름은 화면에서 입력한 값입니다."
        : "※ 담임 칸의 ○는 담임 겸임 · 담당자 칸은 비워 두었습니다(확정 후 한글에서 기재).", role: "small", align: "c" },
      { type: "table", header: true, widths: [15, 15, 11, 7, 52], aligns: ["c", "l", "c", "c", "l"], rows: dutyRows(data, withNames) },
    ];
    return buildDoc({ blocks, title: `${year}학년도 업무분장표`, school: data.school, preview: plainDuty(data, withNames) });
  }

  function plainDuty(data, withNames) {
    const lines2 = [`${data.year || 2027}학년도 업무분장표`, ""];
    (data.depts || []).forEach((d) => {
      lines2.push(`[${d.name}]`);
      (d.rows || []).forEach((r) => lines2.push(`${r.task} | ${withNames ? r.name || "" : ""} | ${r.home ? "담임○" : ""} | ${r.note || ""}`));
    });
    return lines2.join("\n");
  }

  /* ── ② 2월 교직원 워크숍 자료 (다쪽 책자) ─────────── */
  const SECTIONS = [
    { no: "표지", title: "2027학년도 새학년 함께 준비하는 달", page: 1 },
    { no: "Ⅰ", title: "3일차 운영 계획", page: 2 },
    { no: "Ⅱ", title: "부장 · 담임 명단", page: 3 },
    { no: "Ⅲ", title: "부서별 업무분장", page: 4 },
    { no: "Ⅳ", title: "연간 학사일정", page: 5 },
    { no: "Ⅴ", title: "교과별 시수 배정표", page: 6 },
    { no: "Ⅵ", title: "교무실 서식 · 링크 · 내선", page: 7 },
    { no: "Ⅶ", title: "복무상신 · 결재라인 · 법정의무교육", page: 8 },
  ];

  const SESSION_PLAN = [
    ["09:00~09:30", "등록 · 자리 배치", "본관 강당", "교무기획부"],
    ["09:30~10:00", "개회식 · 교장 선생님 말씀", "본관 강당", "교무기획부"],
    ["10:00~10:40", "2027 교육과정 편성 · 운영 안내", "본관 강당", "교육과정부"],
    ["10:40~11:00", "휴식", "—", "—"],
    ["11:00~12:00", "부서별 업무 협의", "부서 지정 교실", "각 부서장"],
    ["12:00~13:00", "점심", "급식실", "—"],
    ["13:00~14:20", "학년 · 담임 협의(학급 운영 계획)", "학년 지정 교실", "각 학년부장"],
    ["14:20~14:40", "휴식", "—", "—"],
    ["14:40~15:20", "연간 학사일정 · 고사 일정 확정 협의", "본관 강당", "교육과정부"],
    ["15:20~16:00", "교무실 서식 · 시스템 안내(나이스 · 업무포털)", "본관 강당", "교무기획부"],
    ["16:00~16:20", "정리 · 폐회", "본관 강당", "교무기획부"],
  ];

  function classList(data) {
    const out = [];
    const r = data.classes || {};
    [1, 2, 3].forEach((g) => {
      const n = Math.max(0, Math.min(15, Number((r[g] || 0)) || 0));
      for (let c = 1; c <= n; c++) {
        const name = ((data.homeroom || {})[`${g}-${c}`]) || "";
        out.push([`${g}-${c}`, name]);
      }
    });
    return out;
  }

  const SERVICES = [
    ["업무분장표", "교무 오픈 패키지 화면 → ① 업무분장표 → hwpx 내려받기", "연 1회 · 학기 중 수정"],
    ["2월 교직원 워크숍 자료", "교무 오픈 패키지 화면 → ② 워크숍 자료 → hwpx 내려받기", "2월 초"],
    ["2027 학사일정 초안", "교무 오픈 패키지 화면 → ③ 학사일정 → A4 1장 / 보드 반영", "2월 초 · 학기 중 갱신"],
    ["주간 학사일정 · 부장회의 요약", "주례중 스마트 교무실 → 오늘 · 학사일정 · 인쇄", "매주"],
    ["결시 인정점 처리", "결시 처리 도우미(grade-helper) → 사안 선택 → 회의록 hwpx", "고사 때마다"],
    ["학업성적관리 규정 · 시행지침", "교육청 자료실 · 학교 규정집(확정본 기준)", "확인 후 반영"],
  ];

  const LINKS = [
    ["업무포털(4세대 나이스)", "https://pen.eduptl.kr", "교내망 · EVPN"],
    ["나이스", "https://pen.neis.go.kr", "교내망 · EVPN"],
    ["K-에듀파인", "https://klef.pen.go.kr", "교내망 · EVPN"],
    ["주례중학교 홈페이지", "http://jurye.ms.kr", "외부 접속 가능"],
    ["주례중 스마트 교무실", "pjk5411.github.io/jurye-board/", "일반 / · 부서장 ?dept= · 교무부장 ?mode=leader"],
  ];

  function buildWorkshopLegacy(data, opt) {
    opt = opt || {};
    const withNames = !!opt.withNames;
    const year = data.year || 2027;
    const school = data.school || "주례중학교";
    const ws = data.workshop || { start: "2027-02-09", end: "2027-02-11", place: "본관 강당" };
    const depts = data.depts || [];
    const blocks = [];

    /* 표지 (1쪽) */
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: `${year}학년도 교직원 워크숍 자료`, role: "sub", align: "c" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: "새학년 함께 준비하는 달", role: "cover", align: "c" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: `${school}`, role: "sub", align: "c" });
    blocks.push({ text: `${fmtDate(ws.start)} ~ ${fmtDate(ws.end)} · ${ws.place || "본관 강당"}`, role: "sub", align: "c" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: "Ⅰ 운영 계획 · Ⅱ 부장·담임 명단 · Ⅲ 업무분장 · Ⅳ 학사일정 · Ⅴ 시수 배정 · Ⅵ 서식·링크 · Ⅶ 복무·연수", role: "small", align: "c" });
    blocks.push({ text: "", role: "small" });
    blocks.push({ text: "※ 이 자료는 학교 틀(양식)입니다. 이름 칸은 확정 후 한글에서 채우거나 화면에서 넣어 다시 내려받으세요.", role: "small", align: "c" });
    blocks.push({ type: "page" });

    /* Ⅰ 운영 계획 (2쪽) */
    blocks.push({ text: "Ⅰ. 3일차 운영 계획", role: "title" });
    blocks.push({ text: `일시 : ${fmtDate(ws.start)} 09:00 ~ 16:20   |   장소 : ${ws.place || "본관 강당"}   |   대상 : 전 교직원`, role: "small" });
    blocks.push({ type: "space", n: 1 });
    blocks.push({
      type: "table", header: true, widths: [20, 44, 18, 18], aligns: ["c", "l", "c", "c"],
      rows: [["시간", "내용", "장소", "담당"]].concat(SESSION_PLAN),
    });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "※ 시간·장소·담당은 학교 확정 후 수정해 주세요. 부서별 협의는 부서장이 진행하고, 협의 결과는 Ⅲ 업무분장에 반영합니다.", role: "small" });
    blocks.push({ type: "page" });

    /* Ⅱ 부장·담임 명단 (3쪽) */
    blocks.push({ text: "Ⅱ. 부장 · 담임 명단", role: "title" });
    blocks.push({ text: "1. 부서장", role: "bold" });
    blocks.push({
      type: "table", header: true, widths: [26, 18, 56], aligns: ["l", "c", "l"],
      rows: [["부서", "부서장", "주요 업무"]].concat(depts.map((d) => {
        const rs = d.rows || [];
        const boss = rs.find((r) => /부\s*장/.test(r.task || "")) || rs[0] || {};
        const note = rs.filter((r) => r.note).slice(0, 1).map((r) => r.note).join("");
        return [d.name, withNames ? (boss.name || "") : "", note];
      })),
    });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "2. 학급 담임", role: "bold" });
    const cls = classList(data);
    const clsRows = [["학급", "담임", "학급", "담임", "학급", "담임"]];
    const half = Math.ceil(cls.length / 2);
    for (let i = 0; i < half; i++) {
      const a = cls[i], b = cls[i + half];
      clsRows.push([a ? a[0] : "", a ? (withNames ? a[1] || "" : "") : "", b ? b[0] : "", b ? (withNames ? b[1] || "" : "") : "", "", ""]);
    }
    blocks.push({ type: "table", header: true, pad: 90, widths: [10, 23, 10, 23, 10, 24], aligns: ["c", "c", "c", "c", "c", "c"], rows: clsRows });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "※ 학급 수와 담임 이름은 화면의 [담임·인원] 탭에서 고칠 수 있습니다.", role: "small" });
    blocks.push({ type: "page" });

    /* Ⅲ 부서별 업무분장 (4~5쪽) */
    blocks.push({ text: "Ⅲ. 부서별 업무분장", role: "title" });
    blocks.push({ text: `${school} · ${year}학년도 · 부서 ${depts.length} · 업무 ${depts.reduce((n, d) => n + (d.rows || []).length, 0)}`, role: "small" });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ type: "table", header: true, pad: 130, widths: [15, 15, 11, 7, 52], aligns: ["c", "l", "c", "c", "l"], rows: dutyRows(data, withNames) });
    blocks.push({ type: "page" });

    /* Ⅳ 연간 학사일정 (6쪽) */
    blocks.push({ text: "Ⅳ. 연간 학사일정", role: "title" });
    blocks.push({ text: `${year}. 2. ~ ${year + 1}. 2. (초안 · 교육청 확정 일정 반영 전)`, role: "small" });
    blocks.push({ type: "space", n: 1 });
    const sch = (data.schedule || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const schRows = [["월", "일자", "행사", "비고"]];
    let lastMonth = "";
    sch.forEach((e) => {
      const d = parseDate(e.date);
      const m = d ? d.month : "";
      schRows.push([m === lastMonth ? "" : `${m}월`, d ? d.short : e.date, e.title || "", e.kind || ""]);
      lastMonth = m;
    });
    blocks.push({ text: "※ 날짜는 초안입니다. 교육청 확정 학사일정과 학교 운영위원회 심의 결과를 반영해 확정해 주세요.", role: "small" });
    blocks.push({ type: "table", header: true, widths: [9, 14, 60, 17], aligns: ["c", "c", "l", "c"], rows: schRows });
    blocks.push({ type: "page" });

    /* Ⅴ 교과별 시수 배정표 (7쪽) */
    blocks.push({ text: "Ⅴ. 교과별 시수 배정표", role: "title" });
    blocks.push({ text: `${year}학년도 · 주당 시수(빈 틀) — 확정 후 손으로 채우거나 나이스 시수 배정 자료로 대체하세요.`, role: "small" });
    const subjects = ["국어", "수학", "영어", "과학", "사회", "역사", "도덕", "기술·가정", "정보", "체육", "음악", "미술", "한문", "창의적 체험활동", "계"];
    blocks.push({ text: "※ 학급 수 : 1학년 " + ((data.classes || {})[1] || 0) + "학급 · 2학년 " + ((data.classes || {})[2] || 0) + "학급 · 3학년 " + ((data.classes || {})[3] || 0) + "학급 (화면 [담임·인원] 탭 기준)", role: "small" });
    blocks.push({
      type: "table", header: true, widths: [24, 14, 14, 14, 14, 20], aligns: ["l", "c", "c", "c", "c", "c"],
      rows: [["교과", "1학년", "2학년", "3학년", "계", "비고"]].concat(subjects.map((s) => [s, "", "", "", "", ""])),
    });
    blocks.push({ type: "page" });

    /* Ⅵ 서식·링크·내선 (8쪽) */
    blocks.push({ text: "Ⅵ. 교무실 서식 · 링크 · 내선 안내", role: "title" });
    blocks.push({ text: "1. 바로 쓰는 서식", role: "bold" });
    blocks.push({ type: "table", header: true, widths: [26, 48, 26], aligns: ["l", "l", "l"], rows: [["문서", "어디서", "비고"]].concat(SERVICES) });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "2. 링크", role: "bold" });
    blocks.push({ type: "table", header: true, widths: [28, 42, 30], aligns: ["l", "l", "l"], rows: [["이름", "주소", "접속"]].concat(LINKS) });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "3. 내선번호", role: "bold" });
    blocks.push({
      type: "table", header: true, widths: [25, 25, 25, 25], aligns: ["l", "c", "l", "c"],
      rows: [["부서", "내선", "부서", "내선"]].concat(pairRows(depts.map((d) => d.name))),
    });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "※ 내선번호는 학교 실정에 맞게 채워 주세요. 교무실·행정실 대표번호는 학교 홈페이지 안내를 따릅니다.", role: "small" });
    blocks.push({ type: "page" });

    /* Ⅶ 복무·결재라인·법정의무교육 (8쪽) */
    blocks.push({ text: "Ⅶ. 복무상신 · 결재라인 · 법정의무교육", role: "title" });
    blocks.push({ text: "1. 복무 상신 순서", role: "bold" });
    blocks.push({ text: "① 업무포털 · K-에듀파인에서 해당 서식(품의서 · 복무신청) 열기 → ② 사유·기간·증빙 입력 → ③ 결재선 지정 → ④ 상신 → ⑤ 승인 후 일과·출결 담당자에게 통보", role: "body" });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "2. 결재라인(예시)", role: "bold" });
    blocks.push({
      type: "table", header: true, widths: [22, 19, 19, 20, 20], aligns: ["c", "c", "c", "c", "c"],
      rows: [["구분", "기안", "검토", "결재", "결재"], ["직위", "담당", "부장", "교감", "교장"], ["성명", "", "", "", ""]],
    });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "3. 법정의무교육 이수 확인표", role: "bold" });
    blocks.push({
      type: "table", header: true, widths: [34, 20, 18, 28], aligns: ["l", "c", "c", "l"],
      rows: [["교육", "대상", "시기", "이수 확인"]]
        .concat([
          ["아동학대 신고의무자 교육", "전 교직원", "", ""],
          ["장애인식개선교육", "전 교직원", "", ""],
          ["성희롱·성폭력 예방교육", "전 교직원", "", ""],
          ["학교안전교육", "전 교직원", "", ""],
          ["개인정보 보호교육", "전 교직원", "", ""],
          ["청렴교육", "전 교직원", "", ""],
        ]),
    });
    blocks.push({ type: "space", n: 1 });
    blocks.push({ text: "※ 교육 항목·대상·이수 시간은 교육청·교육부 안내로 매년 달라집니다. 이 표는 확인용 틀이니, 확정 기준은 교육청 공문과 연수포털에서 확인해 채워 주세요.", role: "small" });

    return buildDoc({ blocks, title: `${year}학년도 교직원 워크숍 자료`, school, preview: plainWorkshop(data, withNames) });
  }

  function pairRows(names) {
    const rows = [];
    for (let i = 0; i < names.length; i += 2) rows.push([names[i] || "", "", names[i + 1] || "", ""]);
    return rows;
  }

  function fmtDate(iso) {
    const d = parseDate(iso);
    return d ? `${d.y}. ${d.m}. ${d.d}.(${"일월화수목금토"[d.wd]})` : String(iso || "");
  }
  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return null;
    const y = +m[1], mo = +m[2], da = +m[3];
    const dt = new Date(y, mo - 1, da);
    return { y, m: mo, month: mo, d: da, wd: dt.getDay(), short: `${mo}. ${da}.` };
  }
  function plainWorkshop(data, withNames) {
    const out = [`${data.year || 2027}학년도 교직원 워크숍 자료 — 새학년 함께 준비하는 달`, ""];
    SECTIONS.forEach((s) => out.push(`${s.no}. ${s.title} (${s.page}쪽)`));
    out.push("");
    (data.depts || []).forEach((d) => {
      out.push(`[${d.name}]`);
      (d.rows || []).forEach((r) => out.push(`${r.task} ${withNames ? r.name || "" : ""} ${r.home ? "담임○" : ""} ${r.note || ""}`.trim()));
    });
    (data.schedule || []).forEach((e) => out.push(`${e.date} ${e.title}`));
    return out.join("\n");
  }

  /* ════════════════════════════════════════════════════════
   *  학교 원본 .hwpx 틀 기반 생성기 (2026-12-17)
   *  · templates/workshop-base.hwpx(실명 0건 기본 양식)를 읽어
   *    학년도·학교명·워크숍 날짜/장소·부서장·담임·업무분장·학사일정만 갈아끼웁니다.
   *  · 사용자가 올린 .hwpx 양식(IndexedDB 저장)도 같은 방식으로 처리합니다.
   * ════════════════════════════════════════════════════════ */
  const TPL_URL = "templates/workshop-base.hwpx?v=20261217a";
  let baseTplPromise = null;

  function encUtf8(s) { return new TextEncoder().encode(s); }
  function decUtf8(u8) { return new TextDecoder("utf-8").decode(u8); }

  async function deflateRaw(u8) {
    const st = new Blob([u8]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  async function inflateRaw2(u8) {
    if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 hwpx 압축 해제를 지원하지 않습니다. 최신 Chrome/Safari로 열어 주세요.");
    const st = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }

  /* zip 읽기 — 중앙목록(EOCD) 파싱 → deflate-raw 해제 */
  async function unzip(ab) {
    const u8 = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("hwpx(zip) 파일을 읽지 못했습니다.");
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = new Map(), order = [], td = new TextDecoder("utf-8");
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("hwpx 파일의 zip 목록이 손상되었습니다.");
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + elen + clen;
      const ln = dv.getUint16(lho + 26, true), le = dv.getUint16(lho + 28, true);
      const ds = lho + 30 + ln + le;
      const comp = u8.subarray(ds, ds + csize);
      let data;
      if (method === 0) data = comp.slice();
      else if (method === 8) data = await inflateRaw2(comp);
      else throw new Error("지원하지 않는 zip 압축 방식(" + method + ")");
      files.set(name, data); order.push(name);
    }
    return { files, order };
  }

  /* zip 쓰기(deflate) — mimetype은 압축 없이 첫 항목 */
  async function zipPacked(files) {
    const td = new TextEncoder(), parts = [], dir = [];
    let off = 0;
    const u16 = (n) => [n & 255, (n >>> 8) & 255];
    const u32 = (n) => [...u16(n & 65535), ...u16((n >>> 16) & 65535)];
    for (const [name, content] of files) {
      const nm = td.encode(name);
      const raw = (content instanceof Uint8Array) ? content : td.encode(content);
      let method = 0, body = raw;
      if (name !== "mimetype" && raw.length > 128 && typeof CompressionStream !== "undefined") {
        try { const z = await deflateRaw(raw); if (z.length < raw.length) { body = z; method = 8; } } catch (e) { /* 그대로 저장 */ }
      }
      const crc = crc32(raw);
      const common = [...u16(20), ...u16(0x800), ...u16(method), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(body.length), ...u32(raw.length), ...u16(nm.length), ...u16(0)];
      const local = new Uint8Array([...u32(0x04034b50), ...common]);
      parts.push(local, nm, body);
      dir.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += local.length + nm.length + body.length;
    }
    const dsize = dir.reduce((n, a) => n + a.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u32(0), ...u16(files.length), ...u16(files.length), ...u32(dsize), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...dir, end], { type: "application/hwp+zip" });
  }

  /* ── 기본 양식 불러오기 ─────────────────────────── */
  function loadBaseBytes() {
    if (!baseTplPromise) {
      baseTplPromise = fetch(TPL_URL).then((r) => {
        if (!r.ok) throw new Error("기본 양식(workshop-base.hwpx)을 불러오지 못했습니다 (" + r.status + ")");
        return r.arrayBuffer();
      }).catch((e) => { baseTplPromise = null; throw e; });
    }
    return baseTplPromise;
  }

  /* ── 올린 양식 저장(IndexedDB, 안 되면 메모리) ───── */
  const IDB_NAME = "jurye-openpkg-tpl", IDB_STORE = "templates";
  let memCustom = null;
  function openIdb() {
    return new Promise((res, rej) => {
      if (!global.indexedDB) return rej(new Error("no-indexeddb"));
      const rq = global.indexedDB.open(IDB_NAME, 1);
      rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains(IDB_STORE)) rq.result.createObjectStore(IDB_STORE); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function saveCustomTemplate(name, bytes) {
    const buf = (bytes instanceof ArrayBuffer) ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    memCustom = { name: name || "내 양식.hwpx", bytes: buf };
    try {
      const db = await openIdb();
      await new Promise((res, rej) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put({ name: memCustom.name, bytes: buf, savedAt: Date.now() }, "custom");
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    } catch (e) { /* IndexedDB 없으면 이번 화면에서만 사용 */ }
    return memCustom;
  }
  async function loadCustomTemplate() {
    if (memCustom) return memCustom;
    try {
      const db = await openIdb();
      const v = await new Promise((res, rej) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const rq = tx.objectStore(IDB_STORE).get("custom");
        rq.onsuccess = () => res(rq.result || null); rq.onerror = () => rej(rq.error);
      });
      if (v && v.bytes) { memCustom = { name: v.name, bytes: v.bytes }; return memCustom; }
    } catch (e) { /* noop */ }
    return null;
  }
  async function clearCustomTemplate() {
    memCustom = null;
    try {
      const db = await openIdb();
      await new Promise((res, rej) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete("custom");
        tx.oncomplete = res; tx.onerror = () => rej(tx.error);
      });
    } catch (e) { /* noop */ }
  }

  /* ── 값 토큰 ─────────────────────────────────────── */
  function p2(n) { return String(n).padStart(2, "0"); }
  function parseD(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return null;
    const dt = new Date(+m[1], +m[2] - 1, +m[3]);
    return { y: +m[1], m: +m[2], d: +m[3], wd: dt.getDay() };
  }
  const WD_K = "일월화수목금토";
  function addDaysIso(iso, n) {
    const p = parseD(iso); if (!p) return "";
    const dt = new Date(p.y, p.m - 1, p.d + n);
    return dt.getFullYear() + "-" + p2(dt.getMonth() + 1) + "-" + p2(dt.getDate());
  }
  function fmtCoverRange(a, b) {
    const s = parseD(a); if (!s) return "";
    const t1 = s.y + ". " + s.m + ". " + s.d + ".(" + WD_K[s.wd] + ")";
    const e = parseD(b);
    if (!e) return t1;
    const t2 = (e.y === s.y) ? (e.m + ". " + e.d + ".(" + WD_K[e.wd] + ")") : (e.y + ". " + e.m + ". " + e.d + ".(" + WD_K[e.wd] + ")");
    return t1 + " ~ " + t2;
  }
  function fmtShortD(iso) { const s = parseD(iso); return s ? (s.m + "." + s.d + "(" + WD_K[s.wd] + ")") : String(iso || ""); }

  function tokenVals(data) {
    const year = String(data.year || 2027);
    const school = data.school || "주례중학교";
    const ws = data.workshop || {};
    const start = ws.start || "2027-02-09";
    return {
      "{{YEAR}}": year,
      "{{SCHOOL_SP}}": Array.from(school).join(" "),
      "{{SCHOOL}}": school,
      "{{WS_DATE}}": fmtCoverRange(start, ws.end || start),
      "{{WS_PLACE}}": ws.place || "본관 강당",
      "{{WS_D1}}": fmtShortD(start),
      "{{WS_D2}}": fmtShortD(addDaysIso(start, 1)),
      "{{WS_D3}}": fmtShortD(addDaysIso(start, 2)),
    };
  }
  function normDept(s) { return String(s || "").replace(/\s+/g, ""); }
  function deptBoss(data, name) {
    const key = normDept(name);
    if (!key) return "";
    const d = (data.depts || []).find((x) => { const n = normDept(x.name); return n && (n === key || n.indexOf(key) === 0 || key.indexOf(n) === 0); });
    if (!d) return "";
    const rs = d.rows || [];
    const r = rs.find((r) => /부\s*장/.test(r.task || "")) || rs[0] || {};
    return String(r.name || "").trim();
  }
  function fillScalars(xml, vals, data, withNames) {
    for (const k in vals) xml = xml.split(k).join(x(vals[k]));
    xml = xml.replace(/\{\{BOSS:([^}]+)\}\}/g, (m, nm) => x(deptBoss(data, nm) || ""));
    xml = xml.replace(/\{\{HR:(\d+)-(\d+)\}\}/g, (m, g, c) => x(withNames ? ((data.homeroom || {})[g + "-" + c] || "") : ""));
    return xml;
  }

  /* ── 표 스켈레톤 재구성 ──────────────────────────── */
  function splitRowsJs(seg) {
    const first = seg.indexOf("<hp:tr>"), last = seg.lastIndexOf("</hp:tr>") + 8;
    if (first < 0 || last < 8) return { head: seg, rows: [], tail: "" };
    return { head: seg.slice(0, first), rows: seg.slice(first, last).match(/<hp:tr>[\s\S]*?<\/hp:tr>/g) || [], tail: seg.slice(last) };
  }
  function firstCellSz(tr) { const m = /<hp:cellSz width="\d+" height="(\d+)"/.exec(tr); return m ? +m[1] : 0; }
  function calcLines(text, width, charW) {
    const per = Math.max(1, Math.floor((width - 282) / (charW || 640)));
    return String(text == null ? "" : text).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((l.length || 0) / per)), 0);
  }
  function removeFirstCell(tr) {
    const m = /<hp:tr>\s*<hp:tc [\s\S]*?<\/hp:tc>/.exec(tr);
    return m ? "<hp:tr>" + tr.slice(m[0].length) : tr;
  }
  function tableAround(xml, pos) {
    const a = xml.lastIndexOf("<hp:tbl ", pos);
    const b = xml.indexOf("</hp:tbl>", pos) + 9;
    return a < 0 || b < 9 ? null : [a, b];
  }
  function reindexRows(rows, head, tail) {
    const all = rows.map((tr, i) => tr.replace(/(<hp:cellAddr colAddr="\d+" rowAddr=")\d+(")/g, "$1" + i + "$2"));
    return { xml: head + all.join("") + tail, all };
  }

  /* 업무분장 표 — 스켈레톤 행 하나를 data.depts 행 수만큼 복제 */
  function rebuildDuty(xml, data, withNames) {
    const pos = xml.indexOf("{{D_DEPT}}");
    if (pos < 0) return xml;
    const sp = tableAround(xml, pos); if (!sp) return xml;
    const seg = xml.slice(sp[0], sp[1]);
    const { head, rows, tail } = splitRowsJs(seg);
    const sk = rows.findIndex((r) => r.indexOf("{{D_TASK}}") >= 0);
    if (sk < 0) return xml;
    const pre = rows.slice(0, sk), post = rows.slice(sk + 1), skel = rows[sk];
    const W = [3072, 4486, 3220, 2652, 37312];
    const out = [];
    (data.depts || []).forEach((dept) => {
      const rs = (dept.rows && dept.rows.length) ? dept.rows : [{ task: "", name: "", home: false, note: "" }];
      rs.forEach((r, ri) => {
        let row = skel;
        row = row.split("{{D_DEPT}}").join(ri === 0 ? x(dept.name || "") : "");
        row = row.split("{{D_TASK}}").join(x(r.task || ""));
        row = row.split("{{D_NAME}}").join(x(withNames ? (r.name || "") : ""));
        row = row.split("{{D_HOME}}").join(x(r.home ? "○" : ""));
        row = row.split("{{D_NOTE}}").join(x(r.note || ""));
        if (ri > 0) row = removeFirstCell(row);
        else row = row.replace(/(<hp:cellSpan colSpan="1" rowSpan=")\d+(")/, "$1" + rs.length + "$2");
        const lines = Math.max(1, calcLines(dept.name || "", W[0]), calcLines(r.task || "", W[1]), calcLines(withNames ? (r.name || "") : "", W[2]), calcLines(r.home ? "○" : "", W[3]), calcLines(r.note || "", W[4]));
        const h = 1082 + (lines - 1) * 800;
        row = row.replace(/(<hp:cellSz width="\d+" height=")\d+(")/g, "$1" + h + "$2");
        out.push(row);
      });
    });
    const { xml: body, all } = reindexRows(pre.concat(out, post), head, tail);
    let ns = body.replace(/rowCnt="\d+"/, 'rowCnt="' + all.length + '"');
    const totalH = all.reduce((n, tr) => n + firstCellSz(tr), 0);
    ns = ns.replace(/(<hp:sz width="\d+" widthRelTo="ABSOLUTE" height=")\d+(")/, "$1" + totalH + "$2");
    return xml.slice(0, sp[0]) + ns + xml.slice(sp[1]);
  }

  /* 연간 학사일정 표 — 일정 수만큼 행 복제 */
  function rebuildSchedule(xml, data) {
    const pos = xml.indexOf("{{S_MONTH}}");
    if (pos < 0) return xml;
    const sp = tableAround(xml, pos); if (!sp) return xml;
    const seg = xml.slice(sp[0], sp[1]);
    const { head, rows, tail } = splitRowsJs(seg);
    const sk = rows.findIndex((r) => r.indexOf("{{S_TITLE}}") >= 0);
    if (sk < 0) return xml;
    const pre = rows.slice(0, sk), post = rows.slice(sk + 1), skel = rows[sk];
    const W = [3200, 5200, 33942, 8400];
    const list = (data.schedule || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const items = list.length ? list : [{ date: "", title: "등록된 일정이 없습니다.", kind: "" }];
    const out = items.map((e) => {
      const p = parseD(e.date);
      const month = p ? (p.m + "월") : "";
      const date = p ? (p.m + "." + p.d + ".(" + WD_K[p.wd] + ")") : String(e.date || "");
      const title = e.title || "", kind = e.kind || "";
      let row = skel;
      row = row.split("{{S_MONTH}}").join(x(month));
      row = row.split("{{S_DATE}}").join(x(date));
      row = row.split("{{S_TITLE}}").join(x(title));
      row = row.split("{{S_KIND}}").join(x(kind));
      const lines = Math.max(1, calcLines(month, W[0]), calcLines(date, W[1]), calcLines(title, W[2]), calcLines(kind, W[3]));
      const h = 1082 + (lines - 1) * 800;
      row = row.replace(/(<hp:cellSz width="\d+" height=")\d+(")/g, "$1" + h + "$2");
      return row;
    });
    const { xml: body, all } = reindexRows(pre.concat(out, post), head, tail);
    let ns = body.replace(/rowCnt="\d+"/, 'rowCnt="' + all.length + '"');
    const totalH = all.reduce((n, tr) => n + firstCellSz(tr), 0);
    ns = ns.replace(/(<hp:sz width="\d+" widthRelTo="ABSOLUTE" height=")\d+(")/, "$1" + totalH + "$2");
    return xml.slice(0, sp[0]) + ns + xml.slice(sp[1]);
  }

  /* 올린 양식(토큰 없는 다른 .hwpx)을 위한 글자 치환 */
  function unxText(t) { return t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"); }
  function mapTextNodeXml(xml, fn) {
    return xml.replace(/<hp:t>([^<]*)<\/hp:t>/g, (m, inner) => { const out = fn(unxText(inner)); return "<hp:t>" + x(out) + "</hp:t>"; });
  }
  function genericSwap(xml, data) {
    const year = String(data.year || 2027);
    const school = data.school || "주례중학교";
    const sp = Array.from(school).join(" ");
    const ws = data.workshop || {};
    const start = ws.start || "2027-02-09", end = ws.end || start;
    const rangeRe = /\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.\s*\([일월화수목금토]\)\s*~\s*(?:\d{4}\.\s*)?\d{1,2}\.\s*\d{1,2}\.\s*\([일월화수목금토]\)/g;
    return mapTextNodeXml(xml, (t) => {
      let s = t.replace(/20\d{2}학년도/g, year + "학년도");
      if (/주\s*례\s*여\s*자\s*중\s*학\s*교/.test(s)) s = s.replace(/주\s*례\s*여\s*자\s*중\s*학\s*교/g, sp);
      s = s.replace(/주례여자중학교|주례중학교|주례여중/g, school);
      if (rangeRe.test(s)) { rangeRe.lastIndex = 0; s = s.replace(rangeRe, fmtCoverRange(start, end)); }
      return s;
    });
  }

  /* ── 양식 기반 문서 조립 ─────────────────────────── */
  async function buildFromTemplate(bytes, data, opts) {
    opts = opts || {};
    const withNames = !!opts.withNames;
    const custom = !!opts.custom;
    const z = await unzip(bytes);
    if (!z.files.has("Contents/section0.xml")) throw new Error("한글(.hwpx) 양식이 아닙니다 — Contents/section0.xml이 없습니다.");
    const vals = tokenVals(data);
    const files = z.order.map((name) => {
      if (name === "Contents/section0.xml" || name === "Contents/section1.xml") {
        let xml = decUtf8(z.files.get(name));
        if (xml.indexOf("{{D_DEPT}}") >= 0) xml = rebuildDuty(xml, data, withNames);
        if (xml.indexOf("{{S_MONTH}}") >= 0) xml = rebuildSchedule(xml, data);
        xml = fillScalars(xml, vals, data, withNames);
        if (custom) xml = genericSwap(xml, data);
        return [name, encUtf8(xml)];
      }
      if (name === "Preview/PrvText.txt") {
        return [name, encUtf8(plainWorkshop(data, withNames).slice(0, 3000))];
      }
      return [name, z.files.get(name)];
    });
    return zipPacked(files);
  }

  async function buildWorkshop(data, opt) {
    opt = opt || {};
    let bytes = opt.template || null;
    let custom = false;
    if (!bytes) {
      const c = await loadCustomTemplate();
      if (c && c.bytes) { bytes = c.bytes; custom = true; }
    } else { custom = true; }
    if (!bytes) bytes = await loadBaseBytes();
    return buildFromTemplate(bytes, data, { withNames: !!opt.withNames, custom });
  }

  global.OPENPKG_HWPX = {
    ready: () => !!(BASE && SECPR),
    buildDuty,
    buildWorkshop,
    buildFromTemplate,
    loadBaseBytes,
    saveCustomTemplate,
    loadCustomTemplate,
    clearCustomTemplate,
    SECTIONS,
    classList,
  };
})(window);
