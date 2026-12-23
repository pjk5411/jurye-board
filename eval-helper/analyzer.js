/* 주례중학교 과정부 평가 도우미 — 실전 교차검증 해석기 (브라우저 로컬 전용)
 *  ① 평가계획 · 수행평가 세부계획 교차검증
 *     - classifyDoc(doc, fileName) : 학년도·학기·학년·과목·문서종류(plan/detail/mixed) 판별
 *     - parsePlan(doc, fileName)   : 가로형(라벨 행) · 세로형(머리글 열) 평가표 모두 인식
 *     - parseDetail(doc, fileName) : 프로젝트(영역)별 반영비율·횟수(단계)·단계별 평가과제·채점기준표(행·배점·최하점)
 *     - crossCheck(plan, detail, target) : 실전 7대 점검 ①~⑦
 *     - buildSummaryRows(results, target) / summaryCsv(rows) : 「지필평가 및 수행평가 계획」 총괄표
 *  ② 고사 원안 4종 세트(시험지·문항정보표·채점기준표·답안지) 점검
 *     - parseExamDoc(doc, fileName) : 종류 판별 + 헤더·문항·배점·난이도·답지·발문 해석
 *     - examSetResult(set)          : 7대 점검(헤더·서답형40%·난이도·역배점·번호·발문답지·표현)
 *  ③ 성적분석 : scoresFromXlsx / scoresFromCsvText / scoresFromHwpxDoc (이름 칸 무시)
 */
(function (global) {
  "use strict";
  var E = global.ENGINE;

  /* ══════════════ 공통 도우미 ══════════════ */
  function clean(s) { return String(s == null ? "" : s).replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim(); }
  function line(s) { return clean(s).replace(/\s*\n\s*/g, " "); }
  function flat(s) { return String(s == null ? "" : s).replace(/[\s\u00a0]+/g, ""); }
  function hdrNorm(s) { return flat(s).replace(/[()[\]{}<>〈〉:：·•・\-–—_,/\\]/g, ""); }
  function normLabel(s) { return flat(s).replace(/[()[\]{}<>〈〉:：·•・\-–—_,/\\]/g, ""); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function numOf(s) { var m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; }
  function trimNum(x) { return String(Math.round(x * 100) / 100); }
  function josa(word, withB, withoutB) {
    var ch = String(word || "").slice(-1); if (!ch) return withB;
    var code = ch.charCodeAt(0); if (code < 0xAC00 || code > 0xD7A3) return withB;
    return ((code - 0xAC00) % 28) ? withB : withoutB;
  }
  function pctsIn(s) {
    var re = /(\d{1,3}(?:\.\d+)?)\s*%/g, out = [], m;
    while ((m = re.exec(String(s || "")))) out.push(parseFloat(m[1]));
    return out;
  }
  function uniq(a) { var seen = {}, out = []; (a || []).forEach(function (x) { if (x != null && !seen[x]) { seen[x] = 1; out.push(x); } }); return out; }

  /* ══════════════ 과목 · 학년 · 학년도 판별 ══════════════ */
  var SUBJ_ALIASES = [
    ["진로와 직업", "진로와직업", "진로"], ["기술·가정", "기술가정", "기가"], ["시사토론", "시사토론"], ["과학", "과학"], ["국어", "국어"], ["수학", "수학"],
    ["영어", "영어"], ["사회", "사회"], ["역사", "역사"], ["도덕", "도덕"], ["정보", "정보"], ["체육", "체육"],
    ["음악", "음악"], ["미술", "미술"], ["한문", "한문"], ["환경", "환경"]
  ];
  var PREFIX_TO_SUBJ = { "국": "국어", "수": "수학", "영": "영어", "사": "사회", "일": "사회", "지": "사회", "역": "역사", "과": "과학", "도": "도덕", "기가": "기술·가정", "정": "정보", "체": "체육", "음": "음악", "미": "미술", "진": "진로와 직업", "시": "시사토론", "한": "한문" };
  var CODE_PREFIX = { "국어": "9국", "수학": "9수", "영어": "9영", "사회": "9사", "역사": "9역", "과학": "9과", "도덕": "9도", "기술·가정": "9기가", "정보": "9정", "체육": "9체", "음악": "9음", "미술": "9미", "진로와 직업": "9진", "시사토론": "9시", "한문": "9한" };

  function validSubject(id) {
    for (var i = 0; i < E.SUBJECTS.length; i++) if (E.SUBJECTS[i].id === id) return id;
    if (id === "기술가정") return "기술·가정";
    if (flat(id) === "진로와직업") return "진로와 직업";
    return "";
  }
  function aliasToSubject(alias) {
    for (var i = 0; i < SUBJ_ALIASES.length; i++) if (SUBJ_ALIASES[i].indexOf(alias) >= 0) return validSubject(SUBJ_ALIASES[i][0]);
    return "";
  }
  function detectSubject(text, fileName) {
    var t = flat(text), f = flat(fileName || "");
    var names = [];
    SUBJ_ALIASES.forEach(function (a) { a.slice(1).forEach(function (x) { names.push(x); }); });
    names.sort(function (a, b) { return b.length - a.length; });
    var alt = names.join("|");
    var m = t.match(new RegExp("(?:과목명?|교과명)[:：]?(" + alt + ")"));
    if (m) { var s1 = aliasToSubject(m[1]); if (s1) return s1; }
    m = t.match(new RegExp("교과[:：](" + alt + ")"));
    if (m) { var s1b = aliasToSubject(m[1]); if (s1b) return s1b; }
    // 제목 "1학년 과학과" · "(과학)" · "과학과"
    m = t.match(new RegExp("([가-힣]{1,8})\\s*과\\s*(?:교수|평가|수행|$)"));
    if (m) { var sm = m[1].match(new RegExp("(" + alt + ")$")); if (sm) { var s1c = aliasToSubject(sm[1]); if (s1c) return s1c; } }
    m = t.match(new RegExp("[\\(\\[](" + alt + ")[\\)\\]]"));
    if (m) { var s2 = aliasToSubject(m[1]); if (s2) return s2; }
    m = t.match(/9(국|수|영|사|일|지|역|과|도|기가|정|체|음|미|진|시|한)\d{2}[-–]\d{2}/);
    if (m) { var s3 = validSubject(PREFIX_TO_SUBJ[m[1]]); if (s3) return s3; }
    for (var i = 0; i < names.length; i++) if (f.indexOf(names[i]) >= 0) { var s4 = aliasToSubject(names[i]); if (s4) return s4; }
    var best = "", bestN = 0;
    SUBJ_ALIASES.forEach(function (a) {
      var nm = a[1], c = 0, idx = 0;
      while ((idx = t.indexOf(nm, idx)) >= 0) { c++; idx += nm.length; }
      if (c > bestN) { bestN = c; best = aliasToSubject(nm); }
    });
    if (bestN >= 2) return validSubject(best);
    return "";
  }
  function detectGrade(text, fileName) {
    var t = flat((text || "") + " " + (fileName || ""));
    var m = t.match(/\(([1-3])\)\s*학년/) || t.match(/(?:^|[^0-9])([1-3])학년(?!도)/);
    return m ? m[1] + "학년" : "";
  }
  function detectExamName(text) {
    var t = flat(text);
    var m = t.match(/(\d{4})학년도.{0,14}?\(?([12])\)?학기.{0,10}?\(?(중간|기말)\)?\s*고사/) || t.match(/(\d{4})학년도.{0,14}?\(?([1-4])\)?학기.{0,10}?\(?(중간|기말)\)?/);
    if (m) return m[1] + "학년도 " + m[2] + "학기 " + m[3] + "고사";
    m = t.match(/(중간|기말)고사/);
    if (m) return m[1] + "고사";
    return "";
  }

  /* ══════════════ 성취기준 코드 ══════════════ */
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function codesIn(text) {
    var s = String(text || ""), out = [];
    // 범위: [9과08-01]~[9과08-04] · 9과08-01~9과08-04
    var reR = /\[?\s*9\s*([가-힣]{1,2})\s*(\d{2})\s*[-–]\s*(\d{2})\s*\]?\s*[~〜]\s*\[?\s*9\s*([가-힣]{1,2})\s*(\d{2})\s*[-–]\s*(\d{2})\s*\]?/g, m;
    while ((m = reR.exec(s))) {
      if (m[1] === m[4] && m[2] === m[5]) {
        var a = parseInt(m[3], 10), b = parseInt(m[6], 10);
        if (b >= a && b - a <= 30) for (var i = a; i <= b; i++) out.push("9" + m[1] + m[2] + "-" + pad2(i));
      }
    }
    var stripped = s.replace(reR, " ");
    var re = /\[?\s*9\s*([가-힣]{1,2})\s*(\d{2})\s*[-–]\s*(\d{2})\s*\]?/g;
    while ((m = re.exec(stripped))) out.push("9" + m[1] + m[2] + "-" + m[3]);
    return uniq(out);
  }
  function validCodeFormat(code, subject) {
    var m = String(code || "").match(/^9([가-힣]{1,2})(\d{2})-(\d{2})$/);
    if (!m) return { ok: false, why: "형식 아님" };
    if (subject) {
      var pref = CODE_PREFIX[subject];
      if (pref && ("9" + m[1]) !== pref) return { ok: false, why: subject + " 접두(" + pref + ")와 다름" };
    }
    return { ok: true };
  }

  /* ══════════════ 문서 분류 (탭 ①) ══════════════ */
  function metaCounts(text) {
    var years = {}, semesters = {}, grades = {};
    var re = /(20\d{2})\s*학년도/g, m;
    while ((m = re.exec(text))) years[m[1]] = (years[m[1]] || 0) + 1;
    re = /([1-4])\s*학기/g;
    while ((m = re.exec(text))) { var k = m[1] + "학기"; semesters[k] = (semesters[k] || 0) + 1; }
    re = /([1-3])\s*학년(?!도)/g;
    while ((m = re.exec(text))) { var g = m[1] + "학년"; grades[g] = (grades[g] || 0) + 1; }
    return { years: years, semesters: semesters, grades: grades };
  }
  function topKey(obj) {
    var best = "", n = -1;
    Object.keys(obj || {}).forEach(function (k) { if (obj[k] > n) { n = obj[k]; best = k; } });
    return best;
  }
  function findTitleLine(doc) {
    var cands = [];
    var blocks = (doc.blocks || []).slice(0, 16);
    blocks.forEach(function (b, i) {
      if (b.type === "p") cands.push({ t: b.text, order: i });
      else { var tb = doc.tables[b.table]; if (tb) tb.rowTexts.slice(0, 4).forEach(function (rt) { cands.push({ t: rt, order: i }); }); }
    });
    if (!cands.length) {
      doc.tables.slice(0, 2).forEach(function (t) { t.rowTexts.slice(0, 4).forEach(function (rt) { cands.push({ t: rt, order: 99 }); }); });
    }
    var best = null, bestScore = -1;
    cands.forEach(function (c) {
      var s = line(c.t); if (!s) return;
      var sc = 0;
      if (/교수\s*[·ㆍ]?\s*학습.*평가\s*계획|수행평가\s*세부\s*계획|수행평가\s*세부계획/.test(s)) sc += 8;
      if (/학년도/.test(s)) sc += 3;
      if (/[1-3]\s*학년/.test(s) && /[1-4]\s*학기/.test(s)) sc += 3;
      if (/이원목적분류표|문항정보표|채점기준표|서답형\s*답안지|시험지|고사원안/.test(s)) sc += 5;
      if (c.order <= 3) sc += 2;
      if (s.length > 140) sc -= 6;
      if (/^[가-하]\s*[.)]/.test(s)) sc -= 8;
      if (/^(정답\s*및|채점기준표|평가\s*개요|평가\s*방법)$/.test(flat(s))) sc -= 4;
      if (sc > bestScore) { bestScore = sc; best = s; }
    });
    return best || line(cands[0] && cands[0].t) || "";
  }
  function classifyDoc(doc, fileName) {
    var fn = String(fileName || "");
    var text = doc.text || "";
    var title = findTitleLine(doc);
    var mc = metaCounts(text);
    var fileYear = (fn.match(/(20\d{2})\s*학년도/) || [])[1] || "";
    var fileSem = (fn.match(/([1-4])\s*학기/) || [])[1] || "";
    var fileGrade = (fn.match(/([1-3])\s*학년/) || [])[1] || "";
    var titleYear = topKey(mc.years) || "";
    var titleSem = (title.match(/([1-4])\s*학기/) || [])[1] || topKey(mc.semesters) || "";
    var titleGrade = (title.match(/([1-3])\s*학년/) || [])[1] || topKey(mc.grades) || "";
    var subject = detectSubject(text, fn);

    var isDetail = /수행평가\s*세부\s*계획|수행평가\s*세부계획|수행평가\s*세부/.test(flat(title)) || (/채점기준표/.test(flat(text)) && /단계별\s*평가과제|평가\s*개요/.test(flat(text)));
    var planTables = 0, detailTables = 0;
    doc.tables.forEach(function (tbl) {
      var rl = readRowLabelTable(tbl), ch = rl ? null : readColumnHeaderTable(tbl);
      if (rl || ch) planTables++;
      var rb = parseRubricTable(tbl);
      if (rb) detailTables++;
    });
    if (!isDetail && detailTables > 0 && /채점기준표|수행평가/.test(flat(doc.text))) isDetail = true;
    var isPlan = /교수\s*[·ㆍ]?\s*학습.*평가\s*계획|교수학습\s*및\s*평가계획|교수학습-평가|평가\s*계획/.test(flat(title)) || /평가의\s*종류와\s*반영\s*비율|교수학습\s*[-·]?\s*평가\s*방법/.test(flat(text));
    if (!isPlan && planTables > 0 && !(isDetail && detailTables > 0 && planTables === 0)) {
      if (/반영비율|평가\s*영역|교수\s*[·ㆍ]?\s*학습/.test(flat(text))) isPlan = true;
    }
    if (isDetail && !isPlan && planTables > 0 && /평가의\s*종류와\s*반영\s*비율|교수\s*[·ㆍ]?\s*학습\s*[-·]?\s*평가\s*방법|교수학습\s*및\s*평가\s*계획/.test(flat(text))) isPlan = true;
    var kind = (isPlan && isDetail) ? "mixed" : isDetail ? "detail" : isPlan ? "plan" : "unknown";
    return {
      kind: kind, title: title, subject: subject,
      fileMeta: { year: fileYear, semester: fileSem ? fileSem + "학기" : "", grade: fileGrade ? fileGrade + "학년" : "" },
      textMeta: { year: titleYear, semester: titleSem ? titleSem + "학기" : "", grade: titleGrade ? titleGrade + "학년" : "" },
      year: fileYear || titleYear, semester: (fileSem ? fileSem + "학기" : "") || (titleSem ? titleSem + "학기" : ""), grade: (fileGrade ? fileGrade + "학년" : "") || (titleGrade ? titleGrade + "학년" : ""),
      yearsFound: mc.years, semestersFound: mc.semesters, gradesFound: mc.grades
    };
  }
  function tableLen(tbl) { return tbl ? tbl.rows : 0; }

  /* ══════════════ 평가표(가로형/세로형) 읽기 ══════════════ */
  function labelKind(s) {
    var t = normLabel(s);
    if (!t || t.length > 16) return "";
    if (/^(구분|평가구분|평가종류|종류|영역구분)$/.test(t)) return "kind";
    if (/^(영역|평가영역|평가영역명|세부영역|평가명|평가과제|과제명)$/.test(t)) return "area";
    if (/^(반영비율|반영률|비율|비중|반영비중|백분율)$/.test(t)) return "weight";
    if (/^(방법|평가방법)$/.test(t)) return "method";
    if (/^(배점)$/.test(t)) return "points";
    if (/^(시기|평가시기|실시시기)$/.test(t)) return "when";
    if (/^(횟수|평가횟수)$/.test(t)) return "count";
    if (/^(성취기준|교육과정성취기준|평가내용교육과정성취기준|교육과정성취기준및평가기준)$/.test(t)) return "codes";
    if (/^(대단원내용|단원|단원명|대단원|평가요소단원명)$/.test(t)) return "unit";
    if (/^(총합|합계|계|총계)$/.test(t)) return "total";
    if (/^(서논술형비율|서술형비율|논술형비율|서답형비율)$/.test(t)) return "essay";
    return "";
  }

  /* 가로형(첫째 열이 라벨): 구분/영역/반영비율/방법/배점/성취기준 … */
  function readRowLabelTable(tbl) {
    var labelRows = {};
    for (var r = 0; r < tbl.rows; r++) {
      var c0 = tbl.cellAt(r, 0);
      if (!c0 || c0.c !== 0) continue;
      var lk = labelKind(c0.text);
      if (!lk) continue;
      (labelRows[lk] = labelRows[lk] || []).push(r);
    }
    var hasArea = !!labelRows.area, hasW = !!labelRows.weight, hasK = !!labelRows.kind, hasM = !!labelRows.method, hasC = !!labelRows.codes, hasP = !!labelRows.points;
    if (!(hasArea && (hasW || hasK || hasM || hasC || hasP))) return null;
    var areaRow = labelRows.area[0], kindRow = labelRows.kind ? labelRows.kind[0] : -1;
    function cellLine(r, c) { var cl = r >= 0 ? tbl.cellAt(r, c) : null; return cl ? line(cl.text) : ""; }
    var areas = [];
    for (var c = 1; c < tbl.cols; c++) {
      var nmCell = tbl.cellAt(areaRow, c);
      if (!nmCell || nmCell.c !== c) continue;
      var nm = line(nmCell.text);
      if (!nm || /^(총합|합계|계|총계)$/.test(normLabel(nm))) continue;
      var catTxt = kindRow >= 0 ? cellLine(kindRow, c) : "";
      var cat = /지필|필기/.test(catTxt) ? "exam" : /수행/.test(catTxt) ? "perf" : "";
      if (!cat) cat = /중간|기말|고사/.test(nm) ? "exam" : "perf";
      var wtxt = labelRows.weight ? cellLine(labelRows.weight[0], c) : "";
      var w = numOf(wtxt); if (!isFinite(w) || w < 0 || w > 100) w = NaN;
      var methods = (labelRows.method || []).map(function (rr) { return cellLine(rr, c); }).filter(Boolean);
      var ptsTxt = labelRows.points ? cellLine(labelRows.points[0], c) : "";
      var whenTxt = labelRows.when ? cellLine(labelRows.when[0], c) : "";
      var countTxt = labelRows.count ? cellLine(labelRows.count[0], c) : "";
      var codesTxt = (labelRows.codes || []).map(function (rr) { return line((tbl.cellAt(rr, c) || {}).text || ""); }).join(" ");
      var unitTxt = (labelRows.unit || []).map(function (rr) { return cellLine(rr, c); }).filter(Boolean).join(" / ");
      areas.push({
        name: nm, cat: cat, weight: w, weightText: wtxt,
        method: methods.join(" / "), points: numOf(ptsTxt), pointsText: ptsTxt,
        when: whenTxt, count: countTxt, codes: codesIn(codesTxt), unit: unitTxt,
        col: c
      });
    }
    if (!areas.length) return null;
    return { orientation: "row", areas: areas, tableIndex: tbl.index, totalText: labelRows.total ? cellLine(labelRows.total[0], tbl.cols - 1) : "" };
  }

  /* 세로형(머리글이 열 이름): 구분 | 평가 영역 | … | 반영비율 */
  function readColumnHeaderTable(tbl) {
    var rows = [];
    for (var r = 0; r < tbl.rows; r++) {
      var rowCells = tbl.rowCells[r] || [];
      if (!rowCells.length) continue;
      var cols = { kind: -1, name: -1, weight: -1, weightType: "", method: -1, points: -1, when: -1, count: -1, codes: -1, essay: -1, kindScore: 0, nameScore: 0, wScore: 0 };
      rowCells.forEach(function (c) {
        var n = normLabel(c.text); if (!n) return;
        var isEssayCol = /서논술|논술형|서술형/.test(clean(c.text));
        if (isEssayCol) { if (cols.essay < 0) cols.essay = c.c; return; }
        var isW = 0, wType = "";
        if (/반영비율|반영률|비율|비중|백분율/.test(n) && !/^비율합계$/.test(n)) { isW = 3; wType = "pct"; }
        else if (/배점|점수/.test(n) && !/만점/.test(n)) { isW = 1; wType = "score"; }
        if (isW > cols.wScore) { cols.wScore = isW; cols.weight = c.c; cols.weightType = wType; }
        var isK = /구분|평가종류|종류|평가구분/.test(n) ? 3 : 0;
        if (isK > cols.kindScore) { cols.kindScore = isK; cols.kind = c.c; }
        var isN = 0;
        if (/평가영역|영역명|평가명|과제명|평가요소|세부영역/.test(n)) isN = 3;
        else if (/영역|과제|평가내용/.test(n)) isN = 2;
        if (isN > cols.nameScore) { cols.nameScore = isN; cols.name = c.c; }
        if (/방법/.test(n) && cols.method < 0) cols.method = c.c;
        if (/배점/.test(n) && cols.points < 0) cols.points = c.c;
        if (/시기/.test(n) && cols.when < 0) cols.when = c.c;
        if (/횟수/.test(n) && cols.count < 0) cols.count = c.c;
        if (/성취기준/.test(n) && cols.codes < 0) cols.codes = c.c;
      });
      if (cols.wScore >= 1 && (cols.kindScore >= 2 || cols.nameScore >= 2)) {
        var rubricLike = rowCells.some(function (c) { var nn = normLabel(c.text); return nn === "단계" || /채점기준|평가기준|소문항/.test(nn); });
        var wcell0 = tbl.cellAt(r, cols.weight);
        var dataLike = wcell0 && /^\s*\d+(?:\.\d+)?\s*%?\s*$/.test(clean(wcell0.text));
        if (!rubricLike && !dataLike && (cols.weightType === "pct" || cols.kind >= 0)) rows.push({ header: cols, r: r });
      }
    }
    if (!rows.length) return null;
    var hdRow = rows[0].r, hd = rows[0].header;
    var areas = [], totalText = "";
    for (var r2 = hdRow + 1; r2 < tbl.rows; r2++) {
      var rt = tbl.rowTexts[r2] || "";
      if (!rt) continue;
      var h2 = rowHeaderAgain(tbl, r2);
      if (h2) continue;
      if (/^(합계|계|총계|소계)(\s*\||\s*$)/.test(rt)) { var tc = tbl.cellAt(r2, hd.weight); if (tc) totalText = line(tc.text); continue; }
      var kindTxt = hd.kind >= 0 ? line((tbl.cellAt(r2, hd.kind) || {}).text || "") : "";
      var cat = /지필|필기/.test(kindTxt) ? "exam" : /수행/.test(kindTxt) ? "perf" : "";
      if (!cat) { if (/지필/.test(rt) && !/수행/.test(rt)) cat = "exam"; else if (/수행/.test(rt) && !/지필/.test(rt)) cat = "perf"; }
      if (!cat) continue;
      var wcell = tbl.cellAt(r2, hd.weight); if (!wcell) continue;
      var wtxt = line(wcell.text); var w = numOf(wtxt);
      if (!isFinite(w) || w < 0 || w > 100) continue;
      var name = hd.name >= 0 ? line((tbl.cellAt(r2, hd.name) || {}).text || "") : "";
      if (!name && hd.kind !== hd.name) name = kindTxt;
      if (/^(합계|계|총계|소계)$/.test(name)) continue;
      var codesTxt = hd.codes >= 0 ? line((tbl.cellAt(r2, hd.codes) || {}).text || "") : "";
      areas.push({
        name: name, cat: cat, weight: w, weightText: wtxt,
        method: hd.method >= 0 ? line((tbl.cellAt(r2, hd.method) || {}).text || "") : "",
        points: hd.points >= 0 ? numOf((tbl.cellAt(r2, hd.points) || {}).text) : NaN,
        when: hd.when >= 0 ? line((tbl.cellAt(r2, hd.when) || {}).text || "") : "",
        count: hd.count >= 0 ? line((tbl.cellAt(r2, hd.count) || {}).text || "") : "",
        codes: codesIn(codesTxt), unit: "", col: -1
      });
    }
    if (!areas.length) return null;
    return { orientation: "column", areas: areas, tableIndex: tbl.index, totalText: totalText };
  }
  function rowHeaderAgain(tbl, r) {
    var rowCells = tbl.rowCells[r] || [], score = 0;
    rowCells.forEach(function (c) { var n = normLabel(c.text); if (/반영비율|구분|평가영역|난이도/.test(n)) score++; });
    return score >= 2;
  }

  function extractEvalTable(doc) {
    var best = null;
    doc.tables.forEach(function (tbl) {
      var rl = readRowLabelTable(tbl);
      if (rl && (!best || rl.areas.length > best.areas.length)) best = rl;
    });
    if (best) return best;
    doc.tables.forEach(function (tbl) {
      var ch = readColumnHeaderTable(tbl);
      if (ch && (!best || ch.areas.length > best.areas.length)) best = ch;
    });
    return best;
  }

  function essayFromMethod(method, points) {
    var t = flat(method || "");
    if (!t) return NaN;
    var m = t.match(/(?:서답형|서술형|논술형|서논술형)(?:문항)?[:：]?(\d{1,3})(점|%)?/);
    if (!m) return NaN;
    var n = parseFloat(m[1]);
    var unit = m[2] || "";
    if (unit === "%" || /%/.test(t.slice(m.index, m.index + m[0].length + 1))) return Math.min(100, n);
    if (unit === "점" || isFinite(points)) {
      if (isFinite(points) && points > 0) return Math.min(100, Math.round(n / points * 1000) / 10);
    }
    return NaN;
  }

  /* 간단한 표 기반 서·논술형 비율(옛 양식·문서 서술) 추출 */
  function extractEssayCandidates(doc) {
    var out = [];
    doc.tables.forEach(function (tbl) {
      tbl.cells.forEach(function (c) {
        var t = clean(c.text);
        if (!t || t.length > 60 || !/서\s*[·ㆍ・.]?\s*논술|논술형|서술형/.test(t)) return;
        var below = tbl.cellAt(c.r + c.rs, c.c);
        if (below && below !== c) {
          var bt = clean(below.text); var v = numOf(bt);
          if (isFinite(v) && v >= 0 && v <= 100 && /%|^\s*\d+(\.\d+)?\s*$/.test(bt)) out.push({ value: v, weight: 4 });
        }
        var right = tbl.cellAt(c.r, c.c + c.cs);
        if (right && right !== c) {
          var v2 = numOf(right.text);
          if (isFinite(v2) && v2 >= 0 && v2 <= 100 && /%|^\s*\d+(\.\d+)?\s*$/.test(clean(right.text))) out.push({ value: v2, weight: 3 });
        }
      });
      tbl.rowTexts.forEach(function (rt) {
        if (!/서\s*[·ㆍ・.]?\s*논술|논술형|서술형/.test(rt)) return;
        pctsIn(rt).forEach(function (v) { if (v >= 0 && v <= 100) out.push({ value: v, weight: 3 }); });
      });
    });
    var m = (doc.text || "").match(/(?:서\s*[·ㆍ・.]?\s*논술(?:형)?|논술형|서술형)[^\d%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/);
    if (m) out.push({ value: parseFloat(m[1]), weight: 4 });
    return out;
  }
  function bestValue(cands) {
    if (!cands || !cands.length) return null;
    var byVal = {};
    cands.forEach(function (c) { var k = String(c.value); if (!byVal[k] || byVal[k].weight < c.weight) byVal[k] = c; });
    var list = Object.keys(byVal).map(function (k) { return byVal[k]; });
    list.sort(function (a, b) { return b.weight - a.weight; });
    return list[0];
  }

  /* ══════════════ ① 평가계획서 해석 ══════════════ */
  function parsePlan(doc, fileName) {
    var cls = classifyDoc(doc, fileName);
    var et = extractEvalTable(doc);
    var areas = et ? et.areas : [];
    var examAreas = areas.filter(function (a) { return a.cat === "exam"; });
    var perfAreas = areas.filter(function (a) { return a.cat === "perf"; });
    function sumW(arr) { var s = 0, n = 0; arr.forEach(function (a) { if (isFinite(a.weight)) { s += a.weight; n++; } }); return n ? s : NaN; }
    var examTotal = sumW(examAreas), perfTotal = sumW(perfAreas);
    var examCount = examAreas.length;

    /* 서·논술형 */
    var essayC = [];
    examAreas.forEach(function (a) {
      var e = essayFromMethod(a.method, a.points);
      if (isFinite(e)) essayC.push({ value: e, weight: 6 });
    });
    extractEssayCandidates(doc).forEach(function (x) { essayC.push(x); });
    var be = bestValue(essayC);
    var essay = be ? be.value : NaN;

    /* 성취기준 */
    var codesPerf = uniq(perfAreas.reduce(function (acc, a) { return acc.concat(a.codes || []); }, []));
    var codesAll = codesIn(doc.text || "");

    /* 미제출자 기본점수 (계획서 본문) */
    var defs = [];
    (doc.paragraphs || []).forEach(function (ln) {
      if (!/미제출|미\s*참여/.test(ln)) return;
      var re = /(\d{1,3})\s*점/g, mm;
      while ((mm = re.exec(ln))) { var v = parseFloat(mm[1]); if (v >= 0 && v <= 100) defs.push(v); }
    });
    var defaultScore = defs.length ? defs[0] : NaN;

    var hasWeights = areas.some(function (a) { return isFinite(a.weight); });
    var parsed = {
      kind: "plan", mixed: cls.kind === "mixed", fileName: fileName || "평가계획.hwpx",
      year: cls.year, semester: cls.semester, grade: cls.grade, subject: cls.subject, title: cls.title,
      fileMeta: cls.fileMeta, textMeta: cls.textMeta,
      yearsFound: cls.yearsFound, semestersFound: cls.semestersFound, gradesFound: cls.gradesFound,
      orientation: et ? et.orientation : "", tableIndex: et ? et.tableIndex : -1,
      areas: areas, examAreas: examAreas, perfAreas: perfAreas,
      examTotal: examTotal, perfTotal: perfTotal, examCount: examCount, totalWeight: (isFinite(examTotal) && isFinite(perfTotal)) ? examTotal + perfTotal : (isFinite(examTotal) ? examTotal : perfTotal),
      hasWeights: hasWeights,
      essay: essay, essayFrom: isFinite(essay) ? "auto" : "",
      totalText: et ? et.totalText : "",
      codesPerf: codesPerf, codesAll: codesAll,
      defaultScore: defaultScore, defaultsFound: defs,
      text: doc.text || "", _loc: docLocIndex(doc)
    };
    parsed.missing = {
      table: !et,
      weights: !hasWeights,
      essay: !isFinite(essay),
      codes: codesPerf.length === 0,
      defaultScore: !isFinite(defaultScore)
    };
    return parsed;
  }

  /* ══════════════ 수행평가 세부계획 해석 ══════════════ */
  function parseStepsText(txt) {
    var out = [];
    String(txt || "").split(/\n|(?=∘)/).forEach(function (ln) {
      var m = ln.match(/^\s*[∘○ㅇ•\-\s]*(\d{1,2})\s*단계/);
      if (m) out.push(parseInt(m[1], 10));
    });
    return uniq(out).sort(function (a, b) { return a - b; });
  }
  function parseStepDecl(str) {
    var t = flat(str || "");
    var m = t.match(/(\d{1,2})회\((\d{1,2})단계\)/) || t.match(/\((\d{1,2})단계\)/);
    if (m) {
      if (m.length >= 3 && m[2] != null) return { rounds: parseInt(m[1], 10), steps: parseInt(m[2], 10) };
      return { rounds: NaN, steps: parseInt(m[1], 10) };
    }
    m = t.match(/(\d{1,2})단계/);
    return m ? { rounds: NaN, steps: parseInt(m[1], 10) } : { rounds: NaN, steps: NaN };
  }
  function parseRubricTable(tbl) {
    // 머리글 행 찾기: '단계' + (평가과제 | 채점기준/평가기준)
    var hdr = null;
    for (var r = 0; r < Math.min(tbl.rows, 8); r++) {
      var rowCells = tbl.rowCells[r] || [];
      var hasStep = false, hasTask = false, hasCrit = false;
      rowCells.forEach(function (c) { var n = normLabel(c.text); if (n === "단계") hasStep = true; if (/평가과제/.test(n)) hasTask = true; if (/채점기준|평가기준/.test(n)) hasCrit = true; });
      if (hasStep && (hasTask || hasCrit)) { hdr = r; break; }
    }
    if (hdr == null) return null;
    var stepCol = 0, taskCol = -1, ptsCol = -1, elemCol = -1;
    // 머리글 2행(단계 | 평가과제 | 평가요소 | 상 | 중 | 하)까지 합쳐서 열 위치 결정
    for (var hr = hdr; hr < Math.min(tbl.rows, hdr + 3); hr++) {
      (tbl.rowCells[hr] || []).forEach(function (c) {
        var n = normLabel(c.text);
        if (n === "단계" && stepCol < 0) stepCol = c.c;
        if (/평가과제/.test(n) && taskCol < 0) taskCol = c.c;
        if (n === "배점" && ptsCol < 0) ptsCol = c.c;
        if (/평가요소/.test(n) && elemCol < 0) elemCol = c.c;
      });
    }
    if (stepCol < 0) stepCol = 0;
    var critStart = (elemCol >= 0) ? elemCol + 1 : (ptsCol >= 0 ? ptsCol + 1 : 3);
    if (taskCol >= 0 && ptsCol >= 0 && elemCol < 0) critStart = ptsCol + 1;
    if (taskCol >= 0 && ptsCol < 0 && elemCol < 0) critStart = Math.max(taskCol + 1, 2);
    var critCols = []; for (var c2 = critStart; c2 < tbl.cols; c2++) critCols.push(c2);
    var levels = {};
    for (var r2 = hdr + 1; r2 < tbl.rows; r2++) {
      var rawStep = clean((tbl.cellAt(r2, stepCol) || {}).text || "");
      var mStep = rawStep.match(/^\s*(\d{1,2})\s*$/);
      if (!mStep) {
        // 머리글 둘째 줄(상/중/하)이나 빈 행은 건너뜀
        continue;
      }
      var stepNo = parseInt(mStep[1], 10);
      var ptsTxt = ptsCol >= 0 ? clean((tbl.cellAt(r2, ptsCol) || {}).text || "") : "";
      var pts = numOf(ptsTxt);
      var elem = elemCol >= 0 ? line((tbl.cellAt(r2, elemCol) || {}).text || "") : "";
      var vals = critCols.map(function (cc) { return clean((tbl.cellAt(r2, cc) || {}).text || ""); });
      var nums = [], allNumeric = true, nonEmpty = 0;
      vals.forEach(function (v) {
        if (!v) return; nonEmpty++;
        var vv = v.replace(/\s|점/g, "");
        if (/^\d+(?:\.\d+)?$/.test(vv)) nums.push(parseFloat(vv));
        else allNumeric = false;
      });
      var isScoreRow = nums.length >= 2 && (allNumeric || nums.length >= 3);
      if (!levels[stepNo]) levels[stepNo] = { step: stepNo, pts: NaN, ptsText: "", elements: [], rows: 0 };
      var st = levels[stepNo];
      st.rows++;
      if (isFinite(pts) && !isFinite(st.pts)) { st.pts = pts; st.ptsText = ptsTxt; }
      if (isScoreRow) {
        var mx = Math.max.apply(null, nums), mn = Math.min.apply(null, nums);
        st.elements.push({ elem: elem, max: mx, min: mn, values: nums });
      }
    }
    var steps = Object.keys(levels).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
      var st = levels[k];
      var elemMaxSum = st.elements.length ? st.elements.reduce(function (a, e) { return a + e.max; }, 0) : NaN;
      var elemMinSum = st.elements.length ? st.elements.reduce(function (a, e) { return a + e.min; }, 0) : NaN;
      var stepMax = isFinite(st.pts) ? st.pts : elemMaxSum;
      return { step: st.step, pts: st.pts, elemMaxSum: elemMaxSum, elemMinSum: elemMinSum, stepMax: stepMax, elements: st.elements, hasScores: st.elements.length > 0 };
    });
    return { headerRow: hdr, steps: steps, rubricSteps: steps.length, hasScores: steps.some(function (s) { return s.hasScores; }) };
  }

  function parseOverview(tbl) {
    var info = { ratio: NaN, ratioText: "", rounds: NaN, declaredSteps: NaN, hours: "", codes: [], taskSteps: [], tasksText: "", when: "", labelCells: [] };
    tbl.cells.forEach(function (c) {
      var t = line(c.text); var n = normLabel(t);
      if (!n) return;
      function valRightBelow() {
        var right = tbl.cellAt(c.r, c.c + c.cs);
        if (right && right !== c && line(right.text)) return line(right.text);
        var below = tbl.cellAt(c.r + c.rs, c.c);
        if (below && below !== c && line(below.text)) return line(below.text);
        return "";
      }
      if (/^반영비율$/.test(n) && !isFinite(info.ratio)) { var rt = valRightBelow(); var v = numOf(rt); if (isFinite(v)) { info.ratio = v; info.ratioText = rt; } }
      else if (/^횟수/.test(n) && !isFinite(info.declaredSteps)) {
        var ht = valRightBelow(); var sd = parseStepDecl(ht);
        if (isFinite(sd.steps)) { info.declaredSteps = sd.steps; info.rounds = sd.rounds; info.countText = ht; }
      }
      else if (/^총차시$/.test(n) && !info.hours) { info.hours = valRightBelow(); }
      else if (/^평가시기$/.test(n) && !info.when) { info.when = valRightBelow(); }
      else if (/^단계별/.test(n)) {
        var tt = valRightBelow();
        if (tt) { info.tasksText = tt; info.taskSteps = parseStepsText(tt); }
      }
    });
    if (!info.codes.length) {
      var cc = codesIn(tbl.cells.map(function (c) { return c.text; }).join("\n"));
      info.codes = cc;
    }
    return info;
  }

  function parseDetail(doc, fileName) {
    var cls = classifyDoc(doc, fileName);
    var blocks = doc.blocks || [];
    var secs = [];
    var cur = null;
    blocks.forEach(function (b, i) {
      if (b.type === "p") {
        var t = line(b.text);
        var m = t.match(/^(\d{1,2})\s*[.)]\s*(.+)$/);
        if (m && !/^(평가의|평가\s*방침|평가\s*기준|평가\s*결과|기준\s*성취율)/.test(m[2])) {
          // 다음 1~2 블록에 '평가 개요' 또는 개요성 표가 있으면 새 프로젝트
          var nxt = blocks.slice(i + 1, i + 4);
          var isProj = nxt.some(function (x) { return (x.type === "p" && /평가\s*개요/.test(line(x.text))) || (x.type === "tbl" && /단계별|성취기준|반영비율/.test((doc.tables[x.table] || {}).rowTexts ? doc.tables[x.table].rowTexts.join(" ") : "")); });
          if (isProj) {
            cur = { name: clean(m[2]), tables: [], paras: [] };
            secs.push(cur);
          }
        }
        if (cur) cur.paras.push(b.text);
      } else if (b.type === "tbl") {
        var tb = doc.tables[b.table];
        if (!tb) return;
        if (!cur) {
          var jt = tb.rowTexts.join(" ");
          if (!(/단계별|반영비율|횟수\(단계\)|성취기준|채점기준/.test(jt))) return;
          cur = { name: "(영역 이름 미상)", tables: [], paras: [] }; secs.push(cur);
        }
        cur.tables.push(tb);
      }
    });
    var projects = secs.map(function (s) {
      var overview = null, rubricTbl = null;
      s.tables.forEach(function (t) {
        var joined = t.rowTexts.join(" ");
        if (!overview && (/단계별|반영비율|횟수\(단계\)|교육과정\s*성취기준|성취기준/.test(joined) && !/(^|\|)\s*단계\s*\|/.test("| " + (t.rowTexts[0] || "")))) overview = t;
        if (!rubricTbl && /채점기준|평가기준/.test(joined) && t.rows > 1) {
          var rr = parseRubricTable(t);
          if (rr) rubricTbl = { tbl: t, parsed: rr };
        }
      });
      if (!overview) overview = s.tables[0] || null;
      if (!rubricTbl) {
        for (var i = 0; i < s.tables.length; i++) { var p2 = parseRubricTable(s.tables[i]); if (p2) { rubricTbl = { tbl: s.tables[i], parsed: p2 }; break; } }
      }
      var ov = overview ? parseOverview(overview) : { ratio: NaN, rounds: NaN, declaredSteps: NaN, codes: [], taskSteps: [], tasksText: "", when: "", hours: "" };
      var rub = rubricTbl ? rubricTbl.parsed : null;
      var steps = rub ? rub.steps : [];
      var withPoints = steps.filter(function (x) { return isFinite(x.stepMax); });
      var stepMaxSum = steps.length && withPoints.length === steps.length ? steps.reduce(function (a, x) { return a + x.stepMax; }, 0) : NaN;
      var elemMaxOk = steps.every(function (x) { return !isFinite(x.pts) || !isFinite(x.elemMaxSum) || Math.abs(x.pts - x.elemMaxSum) < 0.01; });
      var defaultMin = NaN;
      if (steps.length && steps.some(function (x) { return x.hasScores; })) {
        defaultMin = steps.reduce(function (a, x) { return a + (isFinite(x.elemMinSum) ? x.elemMinSum : 0); }, 0);
      }
      var codes = ov.codes && ov.codes.length ? ov.codes : codesIn(s.tables.map(function (t) { return t.cells.map(function (c) { return c.text; }).join("\n"); }).join("\n"));
      var declared = ov.declaredSteps;
      return {
        name: s.name, ratio: ov.ratio, ratioText: ov.ratioText,
        rounds: ov.rounds, declaredSteps: isFinite(declared) ? declared : NaN,
        taskSteps: ov.taskSteps, tasksText: ov.tasksText,
        when: ov.when, hours: ov.hours, codes: codes,
        hasRubric: !!rub,
        rubricSteps: rub ? rub.rubricSteps : NaN,
        steps: steps.map(function (x) { return { step: x.step, pts: x.pts, elemMaxSum: x.elemMaxSum, elemMinSum: x.elemMinSum, stepMax: x.stepMax, hasScores: x.hasScores }; }),
        stepMaxSum: stepMaxSum, elemMaxOk: elemMaxOk, defaultMin: defaultMin,
        hasPoints: isFinite(stepMaxSum)
      };
    });
    /* 본문 미제출 기본점수 */
    var stated = [];
    (doc.paragraphs || []).forEach(function (ln) {
      if (!/미제출|미참여/.test(ln)) return;
      var re = /(\d{1,3})\s*점/g, mm;
      while ((mm = re.exec(ln))) { var v = parseFloat(mm[1]); if (v >= 0 && v <= 100) stated.push(v); }
    });
    var ratios = projects.map(function (p) { return p.ratio; }).filter(isFinite);
    var parsed = {
      kind: "detail", mixed: cls.kind === "mixed", fileName: fileName || "수행평가_세부계획.hwpx",
      year: cls.year, semester: cls.semester, grade: cls.grade, subject: cls.subject, title: cls.title,
      fileMeta: cls.fileMeta, textMeta: cls.textMeta,
      yearsFound: cls.yearsFound, semestersFound: cls.semestersFound, gradesFound: cls.gradesFound,
      projects: projects, projectCount: projects.length,
      ratioTotal: ratios.length ? ratios.reduce(function (a, b) { return a + b; }, 0) : NaN,
      codes: uniq(projects.reduce(function (a, p) { return a.concat(p.codes || []); }, [])),
      statedDefaults: stated, statedDefault: stated.length ? stated[0] : NaN,
      text: doc.text || "", _loc: docLocIndex(doc)
    };
    parsed.missing = {
      projects: projects.length === 0,
      codes: parsed.codes.length === 0,
      steps: !projects.some(function (p) { return p.hasRubric; }),
      points: !projects.some(function (p) { return p.hasPoints; }),
      defaultScore: !isFinite(parsed.statedDefault)
    };
    return parsed;
  }

  /* ══════════════ ① 교차검증 (실전 7대 점검) ══════════════ */
  /* ── 오류 위치 표시 도우미 ──
     loc = { role: "시험지"|"평가계획서"|"채점기준표"…, page: "약 7쪽"|"p.2"|"사진 1", where: "[서답형8] 머리말"|"표 4행", excerpt: "원문 발췌" } */
  function exOf(s, n) {
    var t = clean(String(s == null ? "" : s).replace(/\n/g, " ").replace(/\s*\|\s*/g, " · "));
    n = n || 76; return t.length > n ? t.slice(0, n - 1) + "…" : t;
  }
  function mkLoc(role, pageText, where, excerptText) {
    return { role: role || "", page: pageText || "", where: where || "", excerpt: exOf(excerptText, 76) };
  }
  function locLine(l) {
    var head = [l.role, l.page, l.where].filter(Boolean).join(" · ");
    return head + (l.excerpt ? " — \"" + l.excerpt + "\"" : "");
  }
  function locsDedupe(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (l) { if (!l) return; var k = locLine(l); if (k && !seen[k]) { seen[k] = 1; out.push(l); } });
    return out;
  }
  function locCopyLines(locs) { return (locs || []).map(function (l) { return "   위치: " + locLine(l); }); }
  function escRe(s) { return String(s == null ? "" : s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  /* 문서 블록 → 찾기용 색인(문단 P · 표 행 R, 쪽 표기 포함) */
  function docLocIndex(doc) {
    if (!doc) return { P: [], R: [] };
    if (doc._locIdx) return doc._locIdx;
    var P = [], R = [];
    (doc.blocks || []).forEach(function (b, bi) {
      if (b.type === "p") {
        String(b.text || "").split("\n").forEach(function (l) { var t = clean(l); if (t) P.push({ text: t, page: b.pageText || "", block: bi }); });
      } else if (b.type === "tbl") {
        var tb = (doc.tables || [])[b.table]; if (!tb) return;
        (tb.rowTexts || []).forEach(function (rt, ri) { if (rt) R.push({ text: rt.replace(/\s*\|\s*/g, " · "), page: b.pageText || "", block: bi, row: ri }); });
      }
    });
    var idx = { P: P, R: R };
    try { doc._locIdx = idx; } catch (e) { /* 무시 */ }
    return idx;
  }
  /* 색인에서 정규식에 맞는 첫 위치를 찾는다. opt.order: "p"(문단 먼저) | "r"(표 먼저, 기본) */
  function locFromIdx(idx, role, re, opt) {
    if (!idx) return null;
    opt = opt || {};
    function hitP() {
      for (var i = 0; i < idx.P.length; i++) if (re.test(idx.P[i].text)) return mkLoc(role, idx.P[i].page, opt.where || "", idx.P[i].text);
      return null;
    }
    function hitR() {
      for (var i = 0; i < idx.R.length; i++) if (re.test(idx.R[i].text)) return mkLoc(role, idx.R[i].page, (opt.tableName || "표") + " " + (idx.R[i].row + 1) + "행", idx.R[i].text);
      return null;
    }
    if (opt.order === "p") return hitP() || hitR();
    return hitR() || hitP();
  }
  function locFromDoc(doc, role, re, opt) { return locFromIdx(docLocIndex(doc), role, re, opt); }
  function locFirstIdx(idx, role, res, opt) {
    for (var i = 0; i < res.length; i++) { var l = locFromIdx(idx, role, res[i], opt); if (l) return l; }
    return null;
  }

  function mkCheck(id, label, status, value, detail, opt) {
    opt = opt || {};
    return {
      id: id, label: label, ok: status === "pass", unknown: status === "check", status: status,
      value: value || "", detail: detail || "", short: opt.short || "", guide: opt.guide || "", tag: opt.tag || "", source: opt.source || "",
      locations: locsDedupe(opt.locations || [])
    };
  }
  /* 요약 줄에 같은 사유 태그가 여러 번 이어 붙지 않도록 순서를 유지한 채 중복을 제거합니다. */
  function summaryTags(list) {
    var seen = {}, out = [];
    list.forEach(function (c) { var t = c.tag || c.label; if (t && !seen[t]) { seen[t] = 1; out.push(t); } });
    return out.join(" · ");
  }
  var SUBJECT_RULE_NAME = { "과학": "실험 관련 수행평가", "국어": "한 학기 한 권 읽기", "영어": "영어듣기능력평가" };
  function areaExperiment(area, proj) {
    if (/실험|실습/.test(area.name || "")) return "영역명";
    if (/실험|실습/.test(area.method || "")) return "평가 방법";
    if (proj) {
      var txt = [proj.name, proj.tasksText || "", (proj.steps || []).map(function (s) { return (s.elements || []).map(function (e) { return e.elem || ""; }).join(" "); }).join(" ")].join(" ");
      if (/실험|실습|탐구\s?활동|관찰하기|측정\s?실험/.test(txt)) return "세부 단계";
    }
    return "";
  }
  function projectText(proj) {
    return [proj.name, proj.tasksText || ""].join(" ");
  }

  function crossCheck(plan, detail, target) {
    plan = plan || null; detail = detail || null;
    target = target || { year: "2027", semester: "1학기" };
    var ty = String(target.year).replace(/[^0-9]/g, "");
    var ts = target.semester;
    var base = plan || detail || {};
    var grade = (plan && plan.grade) || (detail && detail.grade) || "";
    var subject = (plan && plan.subject) || (detail && detail.subject) || "";
    var semester = (plan && plan.semester) || (detail && detail.semester) || "";
    var year = (plan && plan.year) || (detail && detail.year) || "";

    /* ① 학년도·학기·타학년 혼입 */
    function checkPeriod() {
      var issues = [], unknowns = [], info = [], locs = [];
      function Lp(d, nm, re, opt) { var l = locFromIdx(d && d._loc, nm === "평가계획서" ? "평가계획서" : "세부계획", re, opt || { order: "p" }); if (l) locs.push(l); return l; }
      [[plan, "평가계획서"], [detail, "수행평가 세부계획"]].forEach(function (pair) {
        var d = pair[0], nm = pair[1]; if (!d) return;
        if (!d.year) { unknowns.push(nm + ": 학년도 표기 없음"); Lp(d, nm, /20\d{2}\s*학년도|학년도/, { order: "p", where: "문서 제목" }); }
        else if (String(d.year) !== ty) { issues.push(nm + " " + d.year + "학년도 → 기준 " + ty + "학년도 (다른 연도 복붙 오기재 의심)"); Lp(d, nm, new RegExp(escRe(d.year) + "\\s*학년도"), { order: "p", where: "문서 제목" }); }
        if (!d.semester) unknowns.push(nm + ": 학기 표기 없음");
        else if (d.semester !== ts) { issues.push(nm + " " + d.semester + " → 기준 " + ts); Lp(d, nm, new RegExp(escRe(d.semester)), { order: "p" }); }
        if (!d.grade) unknowns.push(nm + ": 학년 표기 없음");
        var fm = d.fileMeta || {}, tm = d.textMeta || {};
        if (fm.year && tm.year && fm.year !== tm.year) { issues.push(nm + ": 파일명 " + fm.year + "학년도 ↔ 문서 제목 " + tm.year + "학년도 불일치"); Lp(d, nm, new RegExp(escRe(tm.year) + "\\s*학년도"), { order: "p", where: "문서 제목" }); }
        if (fm.grade && tm.grade && fm.grade !== tm.grade) { issues.push(nm + ": 파일명 " + fm.grade + " ↔ 문서 제목 " + tm.grade + " 불일치 (타학년 혼입 의심)"); Lp(d, nm, new RegExp(escRe(tm.grade)), { order: "p", where: "문서 제목" }); }
        if (fm.semester && tm.semester && fm.semester !== tm.semester) { issues.push(nm + ": 파일명 " + fm.semester + " ↔ 문서 제목 " + tm.semester + " 불일치"); Lp(d, nm, new RegExp(escRe(tm.semester)), { order: "p", where: "문서 제목" }); }
        var gf = d.gradesFound || {};
        Object.keys(gf).forEach(function (g) { if (g !== d.grade && gf[g] > 0) { issues.push(nm + ": 문서 안에 타학년(" + g + ") " + gf[g] + "회 혼입"); Lp(d, nm, new RegExp(escRe(g)), { order: "p" }); } });
        var sf = d.semestersFound || {};
        Object.keys(sf).forEach(function (s) { if (s !== d.semester && sf[s] > 0) { issues.push(nm + ": 문서 안에 다른 학기(" + s + ") " + sf[s] + "회 혼입"); Lp(d, nm, new RegExp(escRe(s)), { order: "p" }); } });
        var yf = d.yearsFound || {};
        Object.keys(yf).forEach(function (y) { if (String(y) !== String(d.year) && yf[y] > 0) { issues.push(nm + ": 문서 안에 다른 학년도(" + y + "학년도) " + yf[y] + "회"); Lp(d, nm, new RegExp(escRe(String(y)) + "\\s*학년도"), { order: "p" }); } });
        info.push(nm + ": " + (d.year || "?") + "학년도 " + (d.semester || "?") + " " + (d.grade || "?") + " " + (d.subject || "?"));
      });
      if (plan && detail) {
        if (plan.grade && detail.grade && plan.grade !== detail.grade) { issues.push("평가계획서(" + plan.grade + ") ↔ 세부계획(" + detail.grade + ") 학년 불일치 — 타학년 세부계획 혼입 의심"); Lp(plan, "평가계획서", new RegExp(escRe(plan.grade)), { order: "p" }); Lp(detail, "수행평가 세부계획", new RegExp(escRe(detail.grade)), { order: "p" }); }
        if (plan.semester && detail.semester && plan.semester !== detail.semester) { issues.push("평가계획서(" + plan.semester + ") ↔ 세부계획(" + detail.semester + ") 학기 불일치"); Lp(plan, "평가계획서", new RegExp(escRe(plan.semester)), { order: "p" }); Lp(detail, "수행평가 세부계획", new RegExp(escRe(detail.semester)), { order: "p" }); }
        if (plan.year && detail.year && String(plan.year) !== String(detail.year)) { issues.push("평가계획서(" + plan.year + ") ↔ 세부계획(" + detail.year + ") 학년도 불일치"); Lp(plan, "평가계획서", new RegExp(escRe(plan.year) + "\\s*학년도"), { order: "p" }); Lp(detail, "수행평가 세부계획", new RegExp(escRe(detail.year) + "\\s*학년도"), { order: "p" }); }
        if (plan.subject && detail.subject && plan.subject !== detail.subject) { issues.push("평가계획서(" + plan.subject + ") ↔ 세부계획(" + detail.subject + ") 과목 불일치"); Lp(plan, "평가계획서", new RegExp(escRe(plan.subject)), { order: "p" }); Lp(detail, "수행평가 세부계획", new RegExp(escRe(detail.subject)), { order: "p" }); }
      }
      if ((plan && plan.mixed) || (detail && detail.mixed)) { issues.push("한 파일에 평가계획과 수행평가 세부계획이 함께 들어 있음 — 두 문서로 분리해 주세요"); locs.push(locFromIdx((plan || detail)._loc, "평가계획서", /평가\s*개요|수행평가\s*세부\s*계획|교수\s*[·ㆍ]?\s*학습|평가계획/, { order: "p" })); }
      issues = uniq(issues); unknowns = uniq(unknowns);
      var val = "기준 " + ty + "학년도 " + ts + " · " + info.join(" / ");
      var ptag = "";
      if (issues.some(function (x) { return /학년도/.test(x) && /→ 기준/.test(x); })) { var fy = (plan && plan.year) || (detail && detail.year) || "?"; ptag = "학년도 불일치(" + fy + "→" + ty + ")"; }
      else if (issues.some(function (x) { return /학기/.test(x) && /→ 기준/.test(x); })) ptag = "학기 불일치";
      else if (issues.some(function (x) { return /타학년|학년 불일치/.test(x); })) ptag = "타학년 혼입";
      else if (issues.length) ptag = issues[0].length > 24 ? issues[0].slice(0, 24) + "…" : issues[0];
      if (issues.length) return mkCheck("period", "① 학년도·학기·타학년 혼입", "fail", val, issues.join(" · "),
        { short: "학년도·학기·타학년 표기를 기준(" + ty + "학년도 " + ts + ")에 맞춰 주세요.", tag: ptag, locations: locs,
          guide: "검토 기준은 " + ty + "학년도 " + ts + "인데 문서에서 다음이 확인되었습니다 — " + issues.join(" / ") + ". 문서의 학년도·학기·학년을 기준에 맞게 고쳐 주세요(다른 학년도 파일을 복사해 두고 연도만 남긴 경우 오기재로 잡힙니다).",
          source: "검토 기준 설정 · 문서 제목/파일명 대조" });
      if (unknowns.length) return mkCheck("period", "① 학년도·학기·타학년 혼입", "check", val, "자동으로 확인하지 못한 표기: " + unknowns.join(" · "),
        { short: "학년도·학기·학년 표기를 직접 확인해 주세요.", tag: "표기 확인 필요", locations: locs, guide: "문서에서 학년도·학기·학년 표기를 일부 찾지 못했습니다 — " + unknowns.join(", ") + ". 값 직접 확인·수정에서 채워 주세요.", source: "검토 기준 설정" });
      return mkCheck("period", "① 학년도·학기·타학년 혼입", "pass", val, "기준 학년도·학기와 일치하고 다른 학년·학기 혼입이 없습니다.",
        { source: "검토 기준 설정 · 문서 제목/파일명 대조" });
    }

    /* ② 지필 횟수 예외 & 비율 분기 */
    function checkRatio() {
      var label = "② 지필 횟수·비율 분기";
      if (!plan) return mkCheck("ratio", label, "check", "평가계획서 없음", "평가계획서가 함께 올라오지 않아 지필 횟수·비율을 확인할 수 없습니다.",
        { short: "평가계획서 .hwpx를 함께 올려 주세요.", tag: "평가계획서 없음", guide: "수행평가 세부계획만 올라와 지필 횟수·비율을 확인할 수 없습니다. 같은 학년·과목의 평가계획서 .hwpx를 함께 올려 주세요.", source: "시행지침 2.평가방법 다.7)" });
      var hasW = plan.hasWeights;
      var examCount = plan.examCount || 0;
      var examTotal = plan.examTotal, perfTotal = plan.perfTotal;
      var subj = validSubject(subject) || subject;
      var noExamList = E.NO_EXAM_SUBJECTS || [];
      var isNoExamSubj = noExamList.indexOf(subj) >= 0;
      var isEssaySubj = !!(E.getSubject(subj) && E.getSubject(subj).essay);
      var areasCount = plan.areas.length;
      var perfAreaCount = plan.perfAreas.length;
      var ratioBaseLoc = locFromIdx(plan._loc, "평가계획서", /지필\s*평가|수행\s*평가|반영\s*비율|평가\s*영역/, { tableName: "평가표" });
      var essayLoc = locFromIdx(plan._loc, "평가계획서", /서\s*[·ㆍ]?\s*논술/, { tableName: "평가표" }) || locFromIdx(plan._loc, "평가계획서", /서\s*[·ㆍ]?\s*논술/, { order: "p" });
      var perfAreaLoc = locFromIdx(plan._loc, "평가계획서", new RegExp(escRe((plan.perfAreas[0] || {}).name || "수행")), { tableName: "평가표" });

      // 자유학기제
      if (examCount === 0 && !hasW) {
        if (grade === "1학년" && semester === "1학기") {
          var cc = perfAreaCount || areasCount;
          if (cc < 1) return mkCheck("ratio", label, "check", "자유학기제 · 수행 영역 없음", "자유학기제로 인식했지만 평가 영역을 찾지 못했습니다.",
            { short: "평가 영역을 직접 확인해 주세요.", tag: "평가 영역 없음", guide: "1학년 1학기 자유학기제 문서로 인식했지만 수행평가 영역을 찾지 못했습니다. 값 직접 확인·수정에서 수행 영역을 입력해 주세요.", source: "자유학기제 자동 인식" });
          return mkCheck("ratio", label, "pass", "자유학기제 — 지필 없음 · 반영비율 없음 · 수행 " + cc + "영역",
            "1학년 1학기 자유학기제로 자동 인식했습니다. 지필평가·반영비율·서·논술형 기준은 적용하지 않습니다.",
            { source: "시행지침 5. 자유학기(학교별 평가 방안) · 자동 인식" });
        }
        // 지필 0회
        if (hasW === false) {
          return mkCheck("ratio", label, "check", "지필 0회 · 반영비율 없음", "지필평가 없이 수행평가만 편성된 문서지만 반영비율(수행 100%)을 찾지 못했습니다.",
            { short: "수행평가 100%·영역 2개 이상인지 직접 확인해 주세요.", tag: "비율 없음", guide: "지필 0회(수행만 산출) 과목은 수행평가 100%, 최소 2개 영역 이상이어야 합니다. 값 직접 확인·수정에서 수행 비율·영역을 채워 주세요.", source: "시행지침 2.평가방법 다.11)" });
        }
      }
      if (examCount === 0 && hasW) {
        var ok0 = Math.abs(perfTotal - 100) < 0.01 && perfAreaCount >= 2;
        var why0 = [];
        if (Math.abs(perfTotal - 100) >= 0.01) why0.push("수행 합계 " + trimNum(perfTotal) + "% (100%가 아님)");
        if (perfAreaCount < 2) why0.push("수행 영역 " + perfAreaCount + "개 (2개 이상 필요)");
        var val0 = "지필 0회 · 수행 " + (isFinite(perfTotal) ? trimNum(perfTotal) + "%" : "?") + " · 영역 " + perfAreaCount + "개" + (isNoExamSubj ? " · 지필 0회 과목(" + subj + ")" : "");
        if (ok0) return mkCheck("ratio", label, "pass", val0, (isNoExamSubj ? "지필 0회 과목(" + subj + ")으로 수행 100%·영역 2개 이상 기준을 충족합니다." : "지필 없이 수행만으로 산출하며 수행 100%·영역 2개 이상을 충족합니다."),
          { source: "시행지침 2.평가방법 다.11) · 지필 0회 과목" });
        return mkCheck("ratio", label, "fail", val0, why0.join(" · "),
          { short: "지필 0회 과목은 수행평가 100%·최소 2개 영역 이상으로 편성해 주세요.", tag: why0[0], locations: [ratioBaseLoc, perfAreaLoc], guide: "지필 0회(수행만 산출) 기준에서 " + why0.join(", ") + "입니다. 수행평가 100%, 최소 2개 영역 이상으로 편성해 주세요(도덕·기술·가정·정보·체육·음악·미술·시사토론·진로).", source: "시행지침 2.평가방법 다.11)" });
      }
      // 지필 1회
      if (examCount === 1) {
        var exName = (plan.examAreas[0] || {}).name || "";
        var eT = isFinite(examTotal) ? examTotal : NaN, pT = isFinite(perfTotal) ? perfTotal : NaN;
        var tot = (isFinite(eT) ? eT : 0) + (isFinite(pT) ? pT : 0);
        var fails = [], warns = [];
        if (!isFinite(eT) || !isFinite(pT)) fails.push("지필·수행 비율 일부를 읽지 못함");
        else {
          if (Math.abs(tot - 100) >= 0.01) fails.push("지필+수행 합계 " + trimNum(tot) + "% (100%가 아님)");
          if (eT > 40 + 0.01) fails.push("지필 1회 비율 " + trimNum(eT) + "% (기준 40% 이하)");
          if (pT < 60 - 0.01) fails.push("수행 비율 " + trimNum(pT) + "% (기준 60% 이상)");
        }
        if (exName && !/기말/.test(exName)) warns.push("1회 지필 영역명이 '기말'이 아님(" + exName + ")");
        var essay = plan.essay;
        if (isEssaySubj) {
          if (!isFinite(essay)) fails.push("서·논술형 비율을 읽지 못함");
          else if (essay < 40 - 0.01) fails.push("서·논술형 " + trimNum(essay) + "% (기준 40% 이상)");
        }
        var val1 = "지필 1회(" + (exName || "기말") + ") " + (isFinite(eT) ? trimNum(eT) : "?") + "% + 수행 " + (isFinite(pT) ? trimNum(pT) : "?") + "% = " + trimNum(tot) + "%" + (isEssaySubj ? " · 서·논술형 " + (isFinite(essay) ? trimNum(essay) + "%" : "?") : "");
        if (fails.length) return mkCheck("ratio", label, "fail", val1, fails.concat(warns).join(" · "),
          { short: "지필 1회 학기는 지필 40% 이하 + 수행 60% 이상으로 편성해 주세요.", tag: fails[0], locations: [ratioBaseLoc, exName ? locFromIdx(plan._loc, "평가계획서", new RegExp(escRe(exName)), { tableName: "평가표" }) : null, essayLoc], guide: "지필 1회 학기 기준에서 " + fails.join(", ") + "입니다. 지필평가를 1회만 실시하는 경우 지필 반영 비율은 40% 이하(수행 60% 이상)를 권장하며," + (isEssaySubj ? " 지필 만점의 40% 이상은 서·논술형으로 출제해야 합니다." : " 해당 교과의 기준을 적용합니다."), source: "시행지침 2.평가방법 다.7) · Q5(지필 1회 시 지필 40% 이하 권장)" });
        if (warns.length) return mkCheck("ratio", label, "check", val1, warns.join(" · "),
          { short: warns[0], tag: warns[0], locations: [ratioBaseLoc, exName ? locFromIdx(plan._loc, "평가계획서", new RegExp(escRe(exName)), { tableName: "평가표" }) : null], guide: "지필 1회 학기의 비율은 기준에 맞지만 " + warns.join(", ") + ". 값 직접 확인·수정에서 영역명을 확인해 주세요.", source: "시행지침 Q5" });
        return mkCheck("ratio", label, "pass", val1, "지필 1회 학기 기준(지필 40% 이하·수행 60% 이상" + (isEssaySubj ? "·서·논술형 40% 이상" : "") + ")을 충족합니다.",
          { source: "시행지침 2.평가방법 다.7) · Q5" });
      }
      // 일반 (지필 2회 이상)
      var e2 = examTotal, p2 = perfTotal;
      var tot2 = (isFinite(e2) ? e2 : 0) + (isFinite(p2) ? p2 : 0);
      var f2 = [];
      if (!isFinite(e2) || !isFinite(p2)) f2.push("지필·수행 비율을 일부 읽지 못함");
      else {
        if (Math.abs(tot2 - 100) >= 0.01) f2.push("지필 " + trimNum(e2) + "% + 수행 " + trimNum(p2) + "% = " + trimNum(tot2) + "% (100% 아님)");
        if (p2 < 40 - 0.01) f2.push("수행 " + trimNum(p2) + "% (기준 40% 이상)");
      }
      var es2 = plan.essay;
      if (isEssaySubj) {
        if (!isFinite(es2)) f2.push("서·논술형 비율을 읽지 못함");
        else if (es2 < 40 - 0.01) f2.push("서·논술형 " + trimNum(es2) + "% (기준 40% 이상)");
      }
      var examNames = plan.examAreas.map(function (a) { return a.name; }).join("·");
      var val2 = "지필 " + examCount + "회(" + examNames + ") " + (isFinite(e2) ? trimNum(e2) : "?") + "% + 수행 " + (isFinite(p2) ? trimNum(p2) : "?") + "% = " + trimNum(tot2) + "%" + (isEssaySubj ? " · 서·논술형 " + (isFinite(es2) ? trimNum(es2) + "%" : "?") : (isFinite(es2) ? " · 서·논술형 " + trimNum(es2) + "%" : ""));
      if (f2.length) return mkCheck("ratio", label, "fail", val2, f2.join(" · "),
        { short: "지필+수행 100%, 수행 40% 이상" + (isEssaySubj ? ", 서·논술형 40% 이상" : "") + "으로 맞춰 주세요.", tag: f2[0], locations: [ratioBaseLoc, essayLoc], guide: "일반 과목 기준에서 " + f2.join(", ") + "입니다. 지필+수행 합계 100%, 수행평가 한 학기 환산점 100점 중 40점 이상" + (isEssaySubj ? ", 지필 만점의 40% 이상 서·논술형 출제" : "") + " 기준을 맞춰 주세요.", source: "시행지침 2.평가방법 다.7) · 나.1)" });
      return mkCheck("ratio", label, "pass", val2, "일반 기준(지필+수행 100%·수행 40% 이상" + (isEssaySubj ? "·서·논술형 40% 이상" : "") + ")을 충족합니다.",
        { source: "시행지침 2.평가방법 다.7) · 나.1)" });
    }

    /* ③ 교과별 필수 비율 */
    function checkSpecial() {
      var label = "③ 교과별 필수 비율";
      var subj = validSubject(subject) || subject;
      var nm = SUBJECT_RULE_NAME[subj];
      if (!nm) return mkCheck("special", label, "pass", subj ? subj + " · 과목별 추가 기준 없음" : "과목 미상", "시행지침상 국어·영어·과학 외에는 과목별 추가 비율 기준이 없어 공통 기준만 적용합니다.",
        { source: "시행지침 2.평가방법 다.7) 가)~다)" });
      if (!plan) return mkCheck("special", label, "check", "평가계획서 없음", "평가계획서가 없어 " + nm + " 비중을 계산할 수 없습니다.",
        { short: "평가계획서를 함께 올려 주세요.", tag: "평가계획서 없음", guide: "평가계획서가 없어 " + subj + "과 필수 기준(" + nm + ")을 확인할 수 없습니다. 평가계획서 .hwpx를 함께 올려 주세요.", source: "시행지침 2.평가방법 다.7)" });
      var perf = plan.perfAreas || [];
      var pT = plan.perfTotal;
      function SL(re) { return locFromIdx(plan._loc, "평가계획서", re, { tableName: "평가표" }) || locFromIdx(plan._loc, "평가계획서", re, { order: "p" }); }
      var perf0Re = new RegExp(escRe((perf[0] || {}).name || "수행"));
      if (!perf.length || !isFinite(pT) || pT <= 0) {
        if (subj === "과학" && !plan.hasWeights) {
          // 자유학기제 등 비율 없음 → 단계/이름으로 실험 여부만 안내
          var anyExp = perf.some(function (a) { return /실험|실습/.test(a.name); });
          return mkCheck("special", label, "check", nm + " 비중 계산 불가(자유학기제·반영비율 없음)",
            "반영비율이 없는 문서(자유학기제 등)라 " + nm + " 50% 기준을 계산할 수 없습니다. 평가 영역 이름에는 '실험'이 " + (anyExp ? "있습니다" : "없습니다") + ".",
            { short: "자유학기제는 실험 관련 수행평가 비중 기준을 적용하지 않거나 직접 확인합니다 — 세부계획 단계별 평가과제에서 실험·탐구 활동 여부를 확인해 주세요.", tag: "실험 비중 확인 필요", locations: [SL(perf0Re)], guide: "자유학기제(반영비율 없음)라 " + nm + " 비중을 자동 계산하지 못했습니다. 세부계획의 단계별 평가과제에 실험·탐구 활동이 있는지 직접 확인해 주세요.", source: "시행지침 2.평가방법 다.7) 가)" });
        }
        return mkCheck("special", label, "check", nm + " 비중 계산 불가", "수행평가 영역의 반영비율을 찾지 못해 " + nm + " 비중을 계산할 수 없습니다.",
          { short: "수행 영역별 비율을 직접 확인해 주세요.", tag: nm + " 비중 확인 필요", guide: subj + "과는 " + nm + " 비중 기준이 있습니다. 값 직접 확인·수정에서 수행 영역(이름:비중)을 채워 주세요.", source: "시행지침 2.평가방법 다.7)" });
      }
      var detailProjs = detail ? detail.projects : [];
      if (subj === "과학") {
        var expW = 0, found = [], expNames = [];
        perf.forEach(function (a, i) {
          var proj = detailProjs.length === perf.length ? detailProjs[i] : null;
          var why = areaExperiment(a, proj);
          if (why) { expW += (isFinite(a.weight) ? a.weight : 0); found.push(a.name + "(" + trimNum(a.weight) + "%, " + why + ")"); }
        });
        var ratio = Math.round(expW / pT * 1000) / 10;
        var val = "실험 관련 수행 " + trimNum(expW) + "% / 수행 " + trimNum(pT) + "% = " + trimNum(ratio) + "% (기준 50% 이상)" + (found.length ? " · " + found.join(", ") : "");
        if (ratio >= 50 - 0.01) return mkCheck("special", label, "pass", val, "과학과 실험 관련 수행평가 비중이 전체 수행평가의 50% 이상입니다.",
          { source: "시행지침 2.평가방법 다.7) 가)" });
        return mkCheck("special", label, "fail", val, "실험 관련 수행평가 비중이 " + trimNum(ratio) + "%로 기준(50% 이상)보다 " + trimNum(50 - ratio) + "%p 부족합니다.",
          { short: "실험 관련 수행평가를 전체 수행평가의 50% 이상으로 편성해 주세요.", tag: "실험 수행 " + trimNum(ratio) + "%", locations: [SL(perf0Re)], guide: "과학과는 실험 관련 수행평가를 전체 수행평가의 50% 이상 반드시 포함해야 합니다. 현재 " + trimNum(ratio) + "%입니다. 실험을 주제로 한 영역(예: 실험 수행·탐구 보고서) 비중을 50% 이상으로 높이거나 영역 이름·평가 방법에 실험·실습을 명시해 주세요.", source: "시행지침 2.평가방법 다.7) 가)" });
      }
      if (subj === "국어") {
        var kw = perf.filter(function (a) { return /한\s*권\s*읽기|독서|책\s*읽기/.test(a.name); });
        var kwW = kw.reduce(function (s, a) { return s + (isFinite(a.weight) ? a.weight : 0); }, 0);
        var statement = (plan.text || "").match(/(?:한\s*권\s*읽기|독서\s*활동)[^.\n]{0,30}?(\d{1,3}(?:\.\d+)?)\s*%/);
        if (!kwW && statement) kwW = parseFloat(statement[1]) / 100 * pT;
        var kr = Math.round(kwW / pT * 1000) / 10;
        var kval = "한 학기 한 권 읽기 " + trimNum(kwW) + "% / 수행 " + trimNum(pT) + "% = " + trimNum(kr) + "% (기준 25% 이상)" + (kw.length ? " · " + kw.map(function (a) { return a.name + "(" + trimNum(a.weight) + "%)"; }).join(", ") : "");
        if (kr >= 25 - 0.01) return mkCheck("special", label, "pass", kval, "국어과 한 학기 한 권 읽기 독서활동 비중이 전체 수행평가의 25% 이상입니다.",
          { source: "시행지침 2.평가방법 다.7) 다)" });
        return mkCheck("special", label, "fail", kval, "한 학기 한 권 읽기 독서활동 비중이 " + trimNum(kr) + "%로 기준(25% 이상)보다 " + trimNum(25 - kr) + "%p 부족합니다.",
          { short: "한 학기 한 권 읽기 독서활동을 전체 수행평가의 25% 이상 포함해 주세요.", tag: "한 권 읽기 " + trimNum(kr) + "%", locations: [SL(/한\s*권\s*읽기|독서|책\s*읽기/) || SL(perf0Re)], guide: "국어과는 한 학기 한 권 읽기 독서활동을 전체 수행평가의 25% 이상 반드시 포함해야 합니다. 현재 " + trimNum(kr) + "%입니다. 한 학기 한 권 읽기 영역 비중을 25% 이상으로 편성해 주세요(동일 시간 학년 전체 일제식 서답형 평가는 수행평가에서 제외).", source: "시행지침 2.평가방법 다.7) 다)" });
      }
      if (subj === "영어") {
        var dl = perf.filter(function (a) { return /듣기/.test(a.name); });
        var dW = dl.reduce(function (s, a) { return s + (isFinite(a.weight) ? a.weight : 0); }, 0);
        var dr = Math.round(dW / pT * 1000) / 10;
        var dval = "영어듣기능력평가 " + trimNum(dW) + "% / 수행 " + trimNum(pT) + "% = " + trimNum(dr) + "% (기준 25% 이내)" + (dl.length ? " · " + dl.map(function (a) { return a.name + "(" + trimNum(a.weight) + "%)"; }).join(", ") : " · 듣기 영역 없음(0%)");
        if (dr <= 25 + 0.01) return mkCheck("special", label, "pass", dval, dr === 0 ? "수행평가에 영어듣기능력평가가 포함되어 있지 않습니다(0% — 포함하지 않아도 됩니다)." : "영어듣기능력평가 비중이 전체 수행평가의 25% 이내입니다.",
          { source: "시행지침 2.평가방법 다.7) 나)" });
        return mkCheck("special", label, "fail", dval, "영어듣기능력평가 비중이 " + trimNum(dr) + "%로 기준(25% 이내)을 " + trimNum(dr - 25) + "%p 초과했습니다.",
          { short: "영어듣기능력평가 비중을 전체 수행평가의 25% 이내로 낮춰 주세요.", tag: "듣기 " + trimNum(dr) + "%", locations: [SL(/듣기/) || SL(perf0Re)], guide: "영어과는 영어듣기능력평가를 전체 수행평가의 25% 이내로 포함할 수 있습니다(미포함 0% 가능). 현재 " + trimNum(dr) + "%로 기준을 초과했습니다. 비중을 25% 이내로 조정해 주세요.", source: "시행지침 2.평가방법 다.7) 나)" });
      }
    }

    /* ④ 성취기준 일치 & 2022 개정 */
    function checkCodes() {
      var label = "④ 성취기준 일치·2022 개정";
      var pCodes = plan ? (plan.codesPerf.length ? plan.codesPerf : (plan.codesAll || [])) : [];
      var dCodes = detail ? (detail.codes || []) : [];
      var subj = validSubject(subject) || subject;
      if (!plan) return mkCheck("codes", label, "check", "평가계획서 없음", "평가계획서가 없어 성취기준을 대조할 수 없습니다.",
        { short: "평가계획서를 함께 올려 주세요.", tag: "성취기준 대조 필요", guide: "평가계획서가 함께 올라오지 않아 성취기준을 대조하지 못했습니다. 같은 학년·과목의 평가계획서 .hwpx를 함께 올려 주세요.", source: "2022 개정 성취기준 · 평가계획↔세부계획" });
      if (!pCodes.length) return mkCheck("codes", label, "check", "평가계획서 성취기준 없음", "평가계획서 평가표에서 성취기준 코드를 찾지 못했습니다.",
        { short: "성취기준 코드를 직접 확인해 주세요.", tag: "성취기준 없음", guide: "평가계획서 평가표에서 성취기준 코드를 찾지 못했습니다. 값 직접 확인·수정에서 성취기준 코드를 채워 주세요.", source: "2022 개정 성취기준" });
      if (!detail) return mkCheck("codes", label, "check", "평가계획 수행 성취기준 " + pCodes.length + "개 · 세부계획 없음", "수행평가 세부계획을 함께 올리면 평가계획↔세부계획 성취기준을 대조합니다.",
        { short: "수행평가 세부계획을 함께 올려 주세요.", tag: "세부계획 없음", guide: "평가계획서의 수행평가 성취기준 " + pCodes.length + "개를 확인했습니다. 수행평가 세부계획 .hwpx를 함께 올리면 두 문서의 성취기준 일치를 대조합니다.", source: "평가계획↔세부계획" });
      var bad = [], missing = [], extra = [];
      pCodes.forEach(function (c) { var f = validCodeFormat(c, subj); if (!f.ok) bad.push(c + "(" + f.why + ")"); });
      dCodes.forEach(function (c) { var f = validCodeFormat(c, subj); if (!f.ok) bad.push(c + "(" + f.why + ")"); });
      if (!dCodes.length) missing = ["세부계획에서 성취기준을 찾지 못함"];
      pCodes.forEach(function (c) { if (dCodes.indexOf(c) < 0) missing.push("세부계획 누락 " + c); });
      dCodes.forEach(function (c) { if (pCodes.indexOf(c) < 0) extra.push("평가계획에 없는 " + c); });
      var val = "평가계획 수행 " + pCodes.length + "개 ↔ 세부계획 " + dCodes.length + "개" + (missing.length || extra.length ? " · 불일치 " + (missing.length + extra.length) + "건" : " 일치");
      var cLocs = [];
      if (bad.length) {
        pCodes.concat(dCodes).forEach(function (c) {
          if (validCodeFormat(c, subj).ok) return;
          var l = locFromIdx(plan._loc, "평가계획서", new RegExp(escRe(c)), { order: "p" }) || locFromIdx(detail && detail._loc, "세부계획", new RegExp(escRe(c)), { order: "p" });
          if (l) cLocs.push(l);
        });
      }
      if (missing.length || extra.length) {
        missing.forEach(function (m) { var c = (m.match(/9[가-힣]{1,2}\d{1,2}-\d{1,2}/) || [])[0]; if (c) { var l = locFromIdx(plan._loc, "평가계획서", new RegExp(escRe(c)), { order: "p" }) || locFromIdx(detail && detail._loc, "세부계획", new RegExp(escRe(c)), { order: "p" }); if (l) cLocs.push(l); } });
        extra.forEach(function (m) { var c = (m.match(/9[가-힣]{1,2}\d{1,2}-\d{1,2}/) || [])[0]; if (c) { var l = locFromIdx(detail._loc, "세부계획", new RegExp(escRe(c)), { order: "p" }); if (l) cLocs.push(l); } });
      }
      if (bad.length) return mkCheck("codes", label, "fail", val, "형식·과목 접두 오류: " + uniq(bad).join(", "),
        { short: "2022 개정 성취기준 코드 형식([" + (CODE_PREFIX[subj] || "9과") + "01-01])으로 적어 주세요.", tag: "성취기준 형식 오류", locations: cLocs, guide: "성취기준 코드 " + uniq(bad).join(", ") + "의 형식이 2022 개정 코드([" + (CODE_PREFIX[subj] || "9과") + "01-01] 형식, " + subj + " 접두)와 맞지 않습니다.", source: "2022 개정 성취기준" });
      if (missing.length || extra.length) return mkCheck("codes", label, "fail", val, missing.concat(extra).join(" · "),
        { short: "평가계획서와 수행평가 세부계획의 성취기준을 같게 맞춰 주세요.", tag: "성취기준 불일치 " + (missing.length + extra.length) + "건", locations: cLocs, guide: "평가계획서 수행평가 성취기준과 세부계획 성취기준이 다릅니다 — " + missing.concat(extra).join(", ") + ". 두 문서의 성취기준을 같게 맞춰 주세요.", source: "평가계획↔세부계획 성취기준 대조" });
      return mkCheck("codes", label, "pass", val, "평가계획서 수행평가 성취기준과 세부계획 성취기준이 모두 일치하며 2022 개정 코드 형식입니다.",
        { source: "2022 개정 성취기준 · 평가계획↔세부계획" });
    }

    /* ⑤ 단계 수 ↔ 채점기준표 행 일치 */
    function checkSteps() {
      var label = "⑤ 단계 수 ↔ 채점기준표 행";
      if (!detail) return mkCheck("steps", label, "check", "세부계획 없음", "수행평가 세부계획 파일이 함께 올라오지 않아 단계 수를 대조할 수 없습니다.",
        { short: "수행평가 세부계획을 함께 올려 주세요.", tag: "세부계획 없음", guide: "수행평가 세부계획 .hwpx를 함께 올리면 '횟수(단계)·단계별 평가과제' 수와 채점기준표 단계 행 수를 대조합니다.", source: "수행평가 세부계획(횟수(단계)·채점기준표)" });
      if (!detail.projects.length) return mkCheck("steps", label, "check", "프로젝트를 찾지 못함", "세부계획에서 평가 영역(프로젝트)과 채점기준표를 찾지 못했습니다.",
        { short: "세부계획 형식을 직접 확인해 주세요.", tag: "단계 확인 필요", guide: "수행평가 세부계획에서 채점기준표를 찾지 못했습니다. 문서 형식을 확인해 주세요.", source: "수행평가 세부계획" });
      var bad = [], parts = [], unknown = [];
      detail.projects.forEach(function (p) {
        if (!p.hasRubric || !isFinite(p.rubricSteps)) { unknown.push(p.name + ": 채점기준표 없음"); return; }
        var decl = isFinite(p.declaredSteps) ? p.declaredSteps : NaN;
        var task = p.taskSteps ? p.taskSteps.length : 0;
        parts.push(p.name + " " + (isFinite(decl) ? decl : (task || "?")) + "단계 ↔ 채점표 " + p.rubricSteps + "행");
        if (isFinite(decl) && decl !== p.rubricSteps) bad.push(p.name + ": 횟수(단계) " + decl + "단계 ≠ 채점기준표 " + p.rubricSteps + "행");
        if (task && task !== p.rubricSteps) bad.push(p.name + ": 단계별 평가과제 " + task + "개 ≠ 채점기준표 " + p.rubricSteps + "행");
        if (isFinite(decl) && task && decl !== task) bad.push(p.name + ": 횟수(단계) " + decl + "단계 ≠ 단계별 평가과제 " + task + "개");
      });
      if (plan && plan.perfAreas.length && plan.perfAreas.length !== detail.projects.length) bad.push("평가계획 수행 영역 " + plan.perfAreas.length + "개 ↔ 세부계획 프로젝트 " + detail.projects.length + "개");
      var val = parts.join(" · ") || "단계 수 확인 불가";
      var stLocs = [];
      bad.forEach(function (msg) {
        var pn = msg.split(":")[0];
        var l = locFromIdx(detail._loc, "세부계획", new RegExp(escRe(pn)), { order: "p" }) || locFromIdx(detail._loc, "세부계획", /단계|채점\s*기준/, { tableName: "채점표" });
        if (l) stLocs.push(l);
      });
      if (bad.some(function (x) { return /평가계획 수행 영역/.test(x); }) && plan) { var pl = locFromIdx(plan._loc, "평가계획서", /수행\s*평가|평가\s*영역/, { tableName: "평가표" }); if (pl) stLocs.push(pl); }
      if (bad.length) return mkCheck("steps", label, "fail", val, bad.join(" · "),
        { short: "횟수(단계)·단계별 평가과제 수와 채점기준표 단계 행 수를 맞춰 주세요.", tag: "단계 수 불일치", locations: stLocs, guide: "단계 수가 서로 맞지 않습니다 — " + bad.join(", ") + ". 횟수(단계), 단계별 평가과제, 채점기준표의 단계 행 수를 같게 맞춰 주세요.", source: "수행평가 세부계획(횟수(단계)·채점기준표)" });
      if (unknown.length) return mkCheck("steps", label, "check", val, unknown.join(" · "),
        { short: "채점기준표 단계 행을 직접 확인해 주세요.", tag: "채점기준표 확인 필요", locations: [locFromIdx(detail._loc, "세부계획", /채점\s*기준|단계|평가\s*과제/, { tableName: "채점표" })], guide: "다음 프로젝트에서 채점기준표를 찾지 못했습니다 — " + unknown.join(", "), source: "수행평가 세부계획" });
      return mkCheck("steps", label, "pass", val, "모든 프로젝트의 단계 수와 채점기준표 행 수가 일치합니다.",
        { source: "수행평가 세부계획(횟수(단계)·채점기준표)" });
    }

    /* ⑥ 배점 합계 100점 & 미제출자 기본점수 대조 */
    function checkPoints() {
      var label = "⑥ 배점 합계 100점·미제출 기본점수";
      if (!detail) return mkCheck("points", label, "check", "세부계획 없음", "수행평가 세부계획 파일이 함께 올라오지 않아 배점 합계·미제출자 기본점수를 대조할 수 없습니다.",
        { short: "수행평가 세부계획을 함께 올려 주세요.", tag: "세부계획 없음", guide: "수행평가 세부계획 .hwpx를 함께 올리면 영역별 단계 배점 합계 100점과 채점기준표 최하점 합계(미제출 기본점수)를 대조합니다.", source: "수행평가 세부계획(배점·채점기준표)" });
      if (!detail.projects.length) return mkCheck("points", label, "check", "프로젝트를 찾지 못함", "세부계획에서 평가 영역(프로젝트)을 찾지 못했습니다.",
        { short: "세부계획 형식을 직접 확인해 주세요.", tag: "배점 확인 필요", guide: "수행평가 세부계획에서 배점을 찾지 못했습니다.", source: "수행평가 세부계획" });
      var withPts = detail.projects.filter(function (p) { return p.hasPoints; });
      if (!withPts.length) {
        var stated0 = detail.statedDefault;
        if (isFinite(stated0)) return mkCheck("points", label, "fail", "배점 없음 · 본문 기본점수 " + trimNum(stated0) + "점", "채점기준표에 배점이 없는데 본문에 미제출 기본점수 " + trimNum(stated0) + "점이 적혀 있습니다.",
          { short: "배점 기준과 기본점수를 확인해 주세요.", tag: "기본점수 확인 필요", guide: "채점기준표에 배점이 없는데 본문에 미제출 기본점수 " + trimNum(stated0) + "점이 적혀 있습니다. 자유학기제라면 미제출 항목은 기재하지 않는다고 적어 주세요.", source: "수행평가 세부계획(채점기준표)" });
        return mkCheck("points", label, "pass", "자유학기제 — 배점 없음(상/중/하 루브릭) · 미제출 항목은 기재하지 않음", "배점·미제출 기본점수 기준이 없는 문서(자유학기제 등)로 자동 인식했습니다.",
          { source: "자유학기제 자동 인식" });
      }
      var bad = [], parts = [], unknown = [];
      var stated = detail.statedDefault;
      withPts.forEach(function (p) {
        var sums = isFinite(p.stepMaxSum) ? trimNum(p.stepMaxSum) : "?";
        parts.push(p.name + " 배점 합 " + sums + "점" + (isFinite(p.defaultMin) ? " · 최하점 합 " + trimNum(p.defaultMin) + "점" : ""));
        if (!isFinite(p.stepMaxSum) || Math.abs(p.stepMaxSum - 100) >= 0.01) bad.push(p.name + ": 단계 배점 합계 " + sums + "점 (100점 아님)");
        if (isFinite(p.pts) || true) { /* per-step */ }
        if (p.elemMaxOk === false) bad.push(p.name + ": 배점(" + trimNum(p.steps[0].pts) + ")과 평가요소 만점 합이 다름");
        if (isFinite(stated) && isFinite(p.defaultMin) && Math.abs(p.defaultMin - stated) >= 0.01) bad.push(p.name + ": 채점기준표 최하점 합 " + trimNum(p.defaultMin) + "점 ≠ 본문 기본점수 " + trimNum(stated) + "점");
      });
      if (isFinite(stated) && !withPts.some(function (p) { return isFinite(p.defaultMin); })) unknown.push("채점기준표에서 최하점(미제출/미참여) 점수를 찾지 못함");
      if (!isFinite(stated)) unknown.push("본문에서 미제출자 기본점수 표기를 찾지 못함");
      if (plan && isFinite(plan.defaultScore)) {
        var rubMin = withPts.length ? withPts[0].defaultMin : NaN;
        if (isFinite(rubMin) && Math.abs(plan.defaultScore - rubMin) >= 0.01) bad.push("평가계획서 기본점수 " + trimNum(plan.defaultScore) + "점 ≠ 채점기준표 최하점 합 " + trimNum(rubMin) + "점");
      }
      var val = parts.join(" · ") + (isFinite(stated) ? " = 본문 " + trimNum(stated) + "점" : "");
      var ptLocs = [];
      if (bad.length) {
        ptLocs.push(locFromIdx(detail._loc, "세부계획", /미제출|미\s*참여/, { tableName: "채점표" }));
        ptLocs.push(locFromIdx(detail._loc, "세부계획", /미제출|미\s*참여|기본\s*점수/, { order: "p" }));
        if (plan) ptLocs.push(locFromIdx(plan._loc, "평가계획서", /기본\s*점수|미제출|미\s*참여/, { order: "p" }));
      }
      if (bad.length) return mkCheck("points", label, "fail", val, bad.join(" · "),
        { short: "영역별 배점 합 100점·미제출 최하점 합 = 본문 기본점수로 맞춰 주세요.", tag: bad[0].length > 26 ? bad[0].slice(0, 26) + "…" : bad[0], locations: ptLocs, guide: "배점·기본점수 대조에서 " + bad.join(", ") + "입니다. 영역별 단계 배점 합계는 100점, 채점기준표 맨 오른쪽 미제출/미참여 최하점 합계는 본문에 적은 기본점수와 같아야 합니다.", source: "수행평가 세부계획(배점·채점기준표·미제출 기본점수)" });
      if (unknown.length) return mkCheck("points", label, "check", val, unknown.join(" · "),
        { short: "미제출 기본점수를 직접 확인해 주세요.", tag: "기본점수 확인 필요", locations: [locFromIdx(detail._loc, "세부계획", /미제출|미\s*참여|기본\s*점수/, { order: "p" }), plan ? locFromIdx(plan._loc, "평가계획서", /기본\s*점수|미제출|미\s*참여/, { order: "p" }) : null], guide: "배점 합계는 100점이지만 " + unknown.join(", ") + ". 값 직접 확인·수정에서 기본점수를 채워 주세요.", source: "수행평가 세부계획(미제출 기본점수)" });
      return mkCheck("points", label, "pass", val, "영역별 배점 합계가 100점이고, 채점기준표 최하점 합계가 본문 미제출자 기본점수와 같습니다.",
        { source: "수행평가 세부계획(배점·채점기준표·미제출 기본점수)" });
    }

    /* ⑦ 총괄표 반영 */
    function checkSummary() {
      var label = "⑦ 총괄표 반영";
      if (!plan) return mkCheck("summary", label, "check", "평가계획서 없음", "평가계획서가 없어 총괄표에 학기 지필·수행 비율을 채우지 못했습니다.",
        { short: "평가계획서를 함께 올려 주세요.", tag: "총괄표 미반영", guide: "평가계획서가 없으면 총괄표의 지필·수행 칸을 채울 수 없습니다. 평가계획서를 올려 주세요.", source: "「지필평가 및 수행평가 계획」 총괄표" });
      var row = summaryRowOf(plan, detail);
      var bits = [];
      if (row.freeSemester) bits.push("자유학기제(지필 없음)");
      ["m1", "f1", "m2", "f2"].forEach(function (k) { if (row[k]) bits.push(row[k + "Label"] + " " + row[k]); });
      var perfTxt = row.perf.map(function (a) { return a.name + (a.weight ? "(" + trimNum(a.weight) + "%)" : ""); }).join(", ");
      var val = "총괄표 반영 — " + bits.join(" · ") + (perfTxt ? " · 수행 " + perfTxt : "");
      return mkCheck("summary", label, "pass", val, "전 과목 「지필평가 및 수행평가 계획」 총괄표(아래 표)에 이 과목의 지필·수행 계획이 들어갔습니다. CSV·복사로 내보낼 수 있습니다.",
        { source: "「지필평가 및 수행평가 계획」 총괄표" });
    }

    var checks = [checkPeriod(), checkRatio(), checkSpecial(), checkCodes(), checkSteps(), checkPoints(), checkSummary()];
    var failed = checks.filter(function (c) { return c.status === "fail"; });
    var unknown = checks.filter(function (c) { return c.status === "check"; });
    var passed = checks.filter(function (c) { return c.ok; }).length;
    var status = failed.length ? "fail" : unknown.length ? "check" : "pass";
    var summary = status === "pass" ? checks.length + "항목 모두 통과" : summaryTags(failed.concat(unknown));
    var key = (grade || "?") + "|" + (subject || "?") + "|" + (semester || "?");
    return {
      key: key, type: "plan", year: year, grade: grade, subject: subject, semester: semester,
      plan: plan, detail: detail, checks: checks, total: checks.length, passed: passed,
      failed: failed, unknown: unknown, status: status, summary: summary,
      paired: !!(plan && detail), hasPlan: !!plan, hasDetail: !!detail
    };
  }

  /* ══════════════ ⑦ 총괄표 ══════════════ */
  function examColOf(name) {
    if (/중간/.test(name)) return "m";
    if (/기말/.test(name)) return "f";
    return "";
  }
  function summaryRowOf(plan, detail) {
    var subject = plan.subject || (detail && detail.subject) || "과목 미상";
    var grade = plan.grade || (detail && detail.grade) || "학년 미상";
    var sem = plan.semester || "1학기";
    var semN = sem === "2학기" ? "2" : "1";
    var row = {
      subject: subject, grade: grade, key: subject + "|" + grade,
      m1: "", f1: "", m2: "", f2: "", m1Label: "1학기 중간", f1Label: "1학기 기말", m2Label: "2학기 중간", f2Label: "2학기 기말",
      perf: [], freeSemester: false, semesters: {}
    };
    if (!plan) return row;
    if (plan.examCount === 0 && !plan.hasWeights) row.freeSemester = true;
    plan.examAreas.forEach(function (a) {
      var col = examColOf(a.name);
      if (col && isFinite(a.weight)) {
        var k = col + semN;
        row[k] = trimNum(a.weight) + "%";
        row[k + "Label"] = semN + "학기 " + (col === "m" ? "중간" : "기말");
      }
    });
    plan.perfAreas.forEach(function (a) {
      row.perf.push({ name: a.name, weight: isFinite(a.weight) ? a.weight : 0, semester: sem });
    });
    if (!row.perf.length && detail && detail.projects.length) {
      detail.projects.forEach(function (p) { row.perf.push({ name: p.name, weight: isFinite(p.ratio) ? p.ratio : 0, semester: sem }); });
    }
    row.semesters[semN] = true;
    row.sem = sem;
    return row;
  }
  function buildSummaryRows(results) {
    var byKey = {}, order = [];
    (results || []).forEach(function (r) {
      var row = summaryRowOf(r.plan, r.detail);
      var k = row.key;
      if (!byKey[k]) { byKey[k] = row; byKey[k].results = []; order.push(k); }
      var t = byKey[k];
      ["m1", "f1", "m2", "f2"].forEach(function (c) { if (row[c] && !t[c]) { t[c] = row[c]; t[c + "Label"] = row[c + "Label"]; } });
      row.perf.forEach(function (a) {
        if (!t.perf.some(function (x) { return x.name === a.name && x.semester === a.semester; })) t.perf.push(a);
      });
      if (row.freeSemester) t.freeSemester = true;
      t.results.push(r);
      // 상태: 가장 나쁜 값
      var rank = { pass: 0, check: 1, fail: 2 };
      if (!t.status || rank[r.status] > rank[t.status]) { t.status = r.status; t.summary = r.summary; }
    });
    return order.map(function (k) { return byKey[k]; });
  }
  function statusLabel(s) { return s === "pass" ? "통과" : s === "fail" ? "주의" : "확인 필요"; }
  function summaryTableText(rows) {
    var head = ["교과", "학년", "1학기 중간", "1학기 기말", "2학기 중간", "2학기 기말", "과정중심수행평가 영역(%)", "점검상태"];
    var lines = [head.join("\t")];
    rows.forEach(function (r) {
      var perf = r.perf.map(function (a) { return a.name + (a.weight ? "(" + trimNum(a.weight) + "%)" : ""); }).join(", ");
      if (r.freeSemester) perf = "자유학기제 — " + perf;
      lines.push([r.subject, r.grade, r.m1 || "-", r.f1 || "-", r.m2 || "-", r.f2 || "-", perf || "-", statusLabel(r.status || "check") + (r.status && r.status !== "pass" && r.summary ? " (" + r.summary + ")" : "")].join("\t"));
    });
    return lines.join("\n");
  }
  function csvCell(s) { s = String(s == null ? "" : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function summaryCsv(rows) {
    var head = ["교과", "학년", "1학기 중간", "1학기 기말", "2학기 중간", "2학기 기말", "과정중심수행평가 영역(%)", "점검상태"];
    var out = [head.map(csvCell).join(",")];
    rows.forEach(function (r) {
      var perf = r.perf.map(function (a) { return a.name + (a.weight ? "(" + trimNum(a.weight) + "%)" : ""); }).join(", ");
      if (r.freeSemester) perf = "자유학기제 — " + perf;
      out.push([r.subject, r.grade, r.m1 || "-", r.f1 || "-", r.m2 || "-", r.f2 || "-", perf || "-", statusLabel(r.status || "check")].map(csvCell).join(","));
    });
    return "\ufeff" + out.join("\r\n");
  }

  /* ══════════════ ① 교사 안내 문구 ══════════════ */
  function planGuide(res) {
    var p = res.plan || {}, d = res.detail || {};
    var title = (res.grade || "학년 미상") + " " + (res.subject || "과목 미상") + " (" + (res.year || "?") + "학년도 " + (res.semester || "?") + ")";
    var lines = [];
    lines.push("[평가계획·수행평가 세부계획 교차검증] " + title);
    lines.push("파일: " + [(p.fileName || ""), (d.fileName || "")].filter(Boolean).join(" / "));
    lines.push("");
    if (res.status === "pass") {
      lines.push("실전 점검 " + res.total + "항목을 모두 통과했습니다. 평가계획·수행평가 세부계획 제출을 진행해 주세요.");
      return lines.join("\n");
    }
    if (res.failed.length) {
      lines.push("수정이 필요한 항목 " + res.failed.length + "건 (전체 " + res.total + "항목 중 " + res.passed + "항목 통과)");
      res.failed.forEach(function (c, i) {
        lines.push((i + 1) + ") " + c.label + " — " + c.value);
        lines.push("   → " + c.guide);
        locCopyLines(c.locations).forEach(function (l) { lines.push(l); });
      });
    }
    if (res.unknown.length) {
      if (res.failed.length) lines.push("");
      lines.push("확인 필요(직접 확인) " + res.unknown.length + "건: " + res.unknown.map(function (c) { return c.label; }).join(", "));
      res.unknown.forEach(function (c) { lines.push("   - " + c.label + ": " + c.detail); if (c.guide) lines.push("     → " + c.guide); locCopyLines(c.locations).forEach(function (l) { lines.push("  " + l); }); });
    }
    lines.push("");
    lines.push("확인 완료: " + res.checks.filter(function (c) { return c.ok; }).map(function (c) { return c.label; }).join(", "));
    lines.push("※ 이 문구는 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    lines.push("근거: 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침 · 2022 개정 교육과정");
    return lines.join("\n");
  }

  /* ══════════════ ② 고사 원안 — 헤더·종류 판별 (문서 내용 우선) ══════════════ */
  var EXAM_SUBJECT_CODES = { "국어": "01", "사회": "03", "역사": "04", "수학": "05", "과학": "06", "영어": "08" };
  function codeToSubject(code) {
    if (!code) return "";
    var out = "";
    Object.keys(EXAM_SUBJECT_CODES).forEach(function (k) { if (EXAM_SUBJECT_CODES[k] === String(code)) out = k; });
    return out;
  }
  /* 표 머리글 한 줄에서 고사 문서 구조 특징을 뽑는다 */
  function examTableSignals(tbl) {
    var sig = { blueprint: false, rubric: false, answer: false, id: false };
    for (var r = 0; r < Math.min(tbl.rows, 8); r++) {
      var has = {};
      var cells = tbl.rowCells[r] || [];
      cells.forEach(function (c) {
        var raw = String(c.text || "");
        var n = normLabel(raw);
        if (!n) return;
        if (/문항번호|^번호$|^문항$/.test(n)) has.no = 1;
        if (/난이도|곤란도/.test(n)) has.diff = 1;
        if (/배점|만점/.test(n)) has.pts = 1;
        if (/성취기준|평가요소|문항유형|평가내용/.test(n)) has.blue = 1;
        if (/채점기준|모범답안|예시답안|부분점수|인정답안|감점기준|오답기준/.test(n)) has.rub = 1;
        if (/^정답$|^답$|^정답란$|정답및예시답안/.test(n)) has.ans = 1;
        if (/해설|오답풀이/.test(n)) has.explain = 1;
        if (/^점수$|^득점$|^점수란$/.test(n)) has.score = 1;
        if (/학번|성명|이름|감독교사/.test(n)) has.id = 1;
      });
      if (has.no && has.diff && has.pts) sig.blueprint = true;
      if (has.no && has.pts && has.rub) sig.rubric = true;
      if (has.no && has.pts && !has.rub && (has.score || (has.ans && !has.explain && !has.blue))) sig.answer = true;
      if (has.id) sig.id = true;
    }
    return sig;
  }
  function examKindOf(doc, fileName) {
    var raw = String(doc.text || "");
    var t = flat(raw);
    var fn = String(fileName || "");
    var sig = { blueprint: false, rubric: false, answer: false, id: false };
    (doc.tables || []).forEach(function (tbl) {
      var s = examTableSignals(tbl);
      Object.keys(sig).forEach(function (k) { if (s[k]) sig[k] = true; });
    });
    // ── 1) 문서 내용(표 구조·본문)으로 먼저 판별 — 학교마다 파일 이름 규칙이 달라도 인식
    var title = "";
    (doc.blocks || []).slice(0, 8).forEach(function (b) { if (b.type === "p" && clean(b.text)) title += " " + line(b.text); });
    if (!title) title = raw.slice(0, 400);
    var ftitle = flat(title);
    var hasBlueprintWord = /이원목적분류표|문항정보표/.test(t);
    var hasRubricWord = /채점기준표|채점기준\s*표/.test(raw) || /채점기준표/.test(ftitle);
    var hasAnswerWord = /답안지/.test(raw);
    var hasIdWord = /학번|성명|이름|감독교사/.test(flat(raw));
    var serangMarkers = (raw.match(/\[\s*서답형\s*\d+\s*\]/g) || []).length;
    var subMarkers = (raw.match(/\d{1,2}\s*[-–]\s*\d{1,2}\s*[.)]\s/g) || []).length;
    var hasChoiceMarks = /[①②③④⑤]/.test(raw);
    var summaryPaper = /총\s*\(?\s*\d{1,2}\s*\)?\s*문항\s*(?:=+>|-+>|→|⇒)?\s*\d{1,3}\s*점|문항\s*배점|총\s*점\s*배점/.test(t);
    // 문항정보표(이원목적분류표): 문항번호·난이도·배점 열 구조
    if (sig.blueprint) return "spec";
    // 채점기준표: 문항·배점·채점기준(모범답안/부분점수) 표 구조 또는 제목
    if (sig.rubric) return "rubric";
    if (hasRubricWord && !sig.answer && !(serangMarkers && summaryPaper)) return "rubric";
    // ── 시험지(원안) 본문 신호 — 학번·성명·‘서답형 답안지에 작성하시오’ 안내 문구가 있어도 원안이 우선
    var totalBracket = /\[\s*총\s*\d{1,3}\s*점\s*\]/.test(raw);              // [총15점] — 원안 대문항 표지 (학생용 답안지는 (15점) 괄호)
    var serangStemInline = 0;                                                   // [서답형 N] 뒤 같은 줄에 실제 발문·자료가 있는 원안 표지
    (raw.match(/\[\s*서답형\s*\d+\s*\][^\n]*/g) || []).forEach(function (ln) {
      var rest = ln.replace(/\[\s*서답형\s*\d+\s*\]/, "").replace(/\(\s*총?\s*\d{1,3}\s*점\s*\)/g, "").replace(/\[\s*(?:총\s*)?\d{1,3}\s*점\s*\]/g, "").trim();
      if (rest.length >= 4) serangStemInline++;
    });
    var hasPassageQ = /(?:그림|표|대화|자료)\s*(?:와|과)\s*같이|다음은|다음\s*글|다음\s*표|제시문|\[\s*자료\s*\]/.test(raw);
    var paperBody = (serangMarkers >= 1 && (subMarkers >= 1 || /\[\s*(?:총\s*)?\d{1,3}\s*점\s*\]/.test(raw) || summaryPaper)) || (serangMarkers >= 3 && totalBracket);
    var paperChoice = hasChoiceMarks && /\d{1,2}\s*[.)]\s+/.test(raw);
    var paperTitle = /고사\s*원안|시험지|문제지|원안/.test(ftitle) && !/답안지|채점기준표/.test(ftitle);
    // ── 진짜 학생용 답안지는 엄격히 한정: (1) 문항번호·정답·배점·점수 표 구조,
    //    (2) 제목(첫머리 8줄)이 답안지이고 본문에 선택형 보기(①~⑤)·문항 지문([서답형 N] 발문·요약줄·[총N점])이 없는 경우
    var answerTitle = /답안지/.test(ftitle) && !hasChoiceMarks && !summaryPaper && !totalBracket && !serangStemInline && !hasPassageQ && !/고사\s*원안|시험지|문제지|원안/.test(ftitle);
    if (sig.answer) return "answer";
    if (answerTitle) return "answer";
    if (paperBody || paperChoice || paperTitle) return "paper";
    // (보조) 학번/이름 표 + 답안지 문구 — 위에서 원안 본문이 아님이 확인된 문서에만 적용
    if ((sig.id || hasIdWord) && hasAnswerWord) return "answer";
    if (hasBlueprintWord) return "spec";
    // ── 2) 마지막 보조: 파일 이름 규칙 (내용 구조가 느슨한 문서에만)
    if (/이원목적분류표|문항정보표|문항정보/.test(fn)) return "spec";
    if (/채점기준표|채점기준/.test(fn)) return "rubric";
    if (/답안지/.test(fn)) return "answer";
    if (/시험지|고사원안|문제지|원안|지필평가|기말고사|중간고사|1차고사|2차고사|기출/.test(fn)) return "paper";
    return "unknown";
  }
  /* 문서 첫머리(헤더 영역)를 한 줄 글처럼 — 꼬리말/쪽수는 제외 */
  function headerRegionText(doc) {
    var parts = [], tbls = 0, i;
    var blocks = doc.blocks || [];
    for (i = 0; i < blocks.length && i < 40; i++) {
      var b = blocks[i];
      if (b.type === "p") {
        var tx = line(b.text || "");
        if (!tx) continue;
        if (/^\[\s*서답형\s*\d+\s*\]/.test(tx) || /^\d{1,2}\s*[.)]\s+\S/.test(tx)) break;
        parts.push(tx);
      } else if (b.type === "tbl") {
        var tb = doc.tables[b.table]; tbls++;
        if (tb) tb.rowTexts.slice(0, 8).forEach(function (rt) { if (rt) parts.push(rt.replace(/\|/g, " ")); });
        if (tbls >= 4) break;
      }
    }
    if (!parts.length) parts.push(String(doc.text || "").replace(/\|/g, " "));
    return parts.join("\n");
  }
  function dateFromRaw(s) {
    var str = String(s || "");
    var y = str.match(/(20\d{2})/);
    if (!y) return "";
    var rest = str.slice(y.index + y[0].length);
    var nums = [], re = /(\d{1,2})/g, mm;
    while ((mm = re.exec(rest))) nums.push(parseInt(mm[1], 10));
    if (nums.length < 2) return "";
    var mo = nums[0], dd = nums[1];
    if (mo < 1 || mo > 12 || dd < 1 || dd > 31) return "";
    return y[1] + "-" + pad2(mo) + "-" + pad2(dd);
  }
  function parseExamHeader(doc) {
    var raw = String(doc.text || "");
    var reg = headerRegionText(doc);
    var t = reg.replace(/\|/g, " ").replace(/\s+/g, " ");
    var tAll = raw.replace(/\|/g, " ").replace(/\s+/g, " ");
    var out = { year: "", grade: "", semester: "", exam: "", subject: "", subjectCode: "", date: "", dateRaw: "", period: "", school: "", pageMarks: [] };
    var m = t.match(/(20\d{2})\s*학년도/) || tAll.match(/(20\d{2})\s*학년도/); if (m) out.year = m[1];
    m = t.match(/\(\s*([1-3])\s*\)\s*학년/) || t.match(/(?:^|\s)([1-3])\s*학년/) || tAll.match(/\(\s*([1-3])\s*\)\s*학년/); if (m) out.grade = m[1] + "학년";
    m = t.match(/\(\s*([1-4])\s*\)\s*학기/) || t.match(/(?:^|\s)([1-4])\s*학기/) || tAll.match(/\(\s*([1-4])\s*\)\s*학기/); if (m) out.semester = m[1] + "학기";
    m = t.match(/\(\s*(중간|기말|1차|2차)\s*\)\s*고사/) || t.match(/(중간|기말|1차|2차)\s*고사/) || tAll.match(/\(\s*(중간|기말|1차|2차)\s*\)\s*고사/) || t.match(/(중간|기말|1차|2차)/);
    if (m) { var ex = m[1]; out.exam = /고사$/.test(ex) ? ex : ex + "고사"; }
    out.subject = detectSubject(reg, "") || detectSubject(raw, "");
    m = t.match(/\(\s*(과학|국어|수학|영어|사회|역사|도덕|기술[·ㆍ]?가정|정보|체육|음악|미술|한문|진로와\s?직업|시사토론)\s*\)/);
    if (m) { var sj = aliasToSubject(m[1]) || m[1]; if (sj) out.subject = sj; }
    // 과목코드: 헤더 표의 "과목코드" 칸 아래/오른쪽
    doc.tables.forEach(function (tbl) {
      tbl.cells.forEach(function (c) {
        if (normLabel(c.text) !== "과목코드") return;
        /* 아래 칸이 우선이지만, 정확히 두 자리 숫자인 칸(아래 또는 오른쪽)을 먼저 고른다 */
        var cands = [tbl.cellAt(c.r + c.rs, c.c), tbl.cellAt(c.r, c.c + c.cs)];
        var picked = "";
        for (var ci = 0; ci < cands.length; ci++) { if (cands[ci] && /^\d{2}$/.test(clean(cands[ci].text))) { picked = clean(cands[ci].text); break; } }
        if (!picked) for (ci = 0; ci < cands.length; ci++) { if (cands[ci]) { var mm = clean(cands[ci].text).match(/\d{2}/); if (mm) { picked = mm[0]; break; } } }
        if (picked) out.subjectCode = picked;
      });
    });
    if (!out.subjectCode) {
      m = t.match(/과목\s*코드\s*:?\s*(\d{2})/) || t.match(/고사\s*\([^)]{1,8}\)\s*(\d{2})/) || t.match(/과목코드\s*(\d{2})/);
      if (m) out.subjectCode = m[1];
    }
    if (!out.subject && out.subjectCode) out.subject = codeToSubject(out.subjectCode);
    // 시행일시 — "2025년 (10)월 (1)일(수) (2)교시", "2025. (10). (1). (2)교시" 모두
    m = t.match(/시행\s*일시\s*:?\s*(.*?)\s*\(\s*(\d{1,2})\s*\)\s*교시/) || tAll.match(/시행\s*일시\s*:?\s*(.*?)\s*\(\s*(\d{1,2})\s*\)\s*교시/);
    if (m) {
      out.dateRaw = clean(m[1]);
      out.period = m[2] + "교시";
      out.date = dateFromRaw(out.dateRaw);
    } else {
      m = t.match(/시행\s*일시\s*:?\s*(.*?)(?:주례|[가-힣]{2,10}\s*중학교|$)/);
      if (m) { out.dateRaw = clean(m[1]); out.date = dateFromRaw(out.dateRaw); }
      m = t.match(/(\d{1,2})\s*교시/); if (m && !out.period) out.period = m[1] + "교시";
    }
    if (!out.date) out.date = dateFromRaw(out.dateRaw);
    // 학교명 (띄어 쓴 "주 례 여 자 중 학 교"도 인식)
    m = t.match(/([가-힣]{2,10}중학교)/);
    if (!m) { var tn = t.replace(/\s+/g, ""); m = tn.match(/([가-힣]{2,10}중학교)/); }
    if (m) out.school = m[1];
    // 하단 쪽수: 꼬리말의 자동 쪽수 필드(‹PAGE›/5) · 정적 "1/8"
    var pageSrc = (doc.footers || []).join("\n");
    [pageSrc, raw].forEach(function (src) {
      if (!src) return;
      var re1 = /\u2039PAGE\u203A\s*\/\s*(\d{1,2})/g, m1;
      while ((m1 = re1.exec(src))) out.pageMarks.push("1/" + m1[1]);
      var re2 = /(\d{1,2})\s*\/\s*\u2039PAGE\u203A/g, m2;
      while ((m2 = re2.exec(src))) out.pageMarks.push(m2[1] + "/1");
      var reP = /(?:^|\n|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?=\s|$|\n)/g, pm;
      while ((pm = reP.exec(src))) out.pageMarks.push(pm[1] + "/" + pm[2]);
    });
    out.pageMarks = uniq(out.pageMarks);
    // 시험지 요약줄: "총 ( 8 )문항 ==> 100점" · "--> 100점" · "→ 100점"
    m = t.match(/총\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*(?:=+>|-+>|→|⇒|:)?\s*(\d{1,3})\s*점/) || tAll.match(/총\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*(?:=+>|-+>|→|⇒|:)?\s*(\d{1,3})\s*점/);
    if (m) { out.declaredCount = parseInt(m[1], 10); out.declaredTotal = parseInt(m[2], 10); }
    m = t.match(/(?:객관식|선택형)\s*:?\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*\(?\s*(\d{1,3})\s*점/) || tAll.match(/(?:객관식|선택형)\s*:?\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*\(?\s*(\d{1,3})\s*점/);
    if (m) { out.choiceCount = parseInt(m[1], 10); out.choicePoints = parseInt(m[2], 10); }
    m = t.match(/서답형\s*:?\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*\(?\s*(\d{1,3})\s*점/) || tAll.match(/서답형\s*:?\s*\(?\s*(\d{1,2})\s*\)?\s*문항\s*\(?\s*(\d{1,3})\s*점/);
    if (m) { out.essayCount = parseInt(m[1], 10); out.essayPoints = parseInt(m[2], 10); }
    return out;
  }

  /* 이원목적분류표(문항정보표) 읽기 */
  function diffLevelOf(s) {
    var t = flat(s).replace(/[()[\]]/g, "");
    if (!t) return null;
    if (/^(하|쉬움|쉬운|낮음|easy|low|E)$/i.test(t)) return "e";
    if (/^(중|보통|중간|normal|medium|N|M)$/i.test(t)) return "n";
    if (/^(상|어려움|어려운|높음|hard|high|H)$/i.test(t)) return "h";
    if (/쉬움|쉬운|낮음/.test(t)) return "e";
    if (/어려움|어려운|높음/.test(t)) return "h";
    if (/보통|중간/.test(t)) return "n";
    return null;
  }
  function detectBlueprintHeader(tbl, r) {
    var rowCells = tbl.rowCells[r] || [];
    var cols = { no: -1, unit: -1, code: -1, elem: -1, diff: -1, pts: -1, type: -1, answer: -1, ratio: -1 };
    rowCells.forEach(function (c) {
      var n = normLabel(c.text); if (!n) return;
      if (/난이도|곤란도/.test(n)) { if (cols.diff < 0) cols.diff = c.c; return; }
      if (/배점|만점/.test(n)) { if (cols.pts < 0) cols.pts = c.c; return; }
      if (/비율|백분율|%/.test(n)) { if (cols.ratio < 0) cols.ratio = c.c; return; }
      if (/문항유형|유형|형태/.test(n)) { if (cols.type < 0) cols.type = c.c; return; }
      if (/성취기준/.test(n)) { if (cols.code < 0) cols.code = c.c; return; }
      if (/평가요소/.test(n)) { if (cols.elem < 0) cols.elem = c.c; return; }
      if (/단원|영역/.test(n)) { if (cols.unit < 0) cols.unit = c.c; return; }
      if (/정답|답지/.test(n)) { if (cols.answer < 0) cols.answer = c.c; return; }
      if (/문항번호|번호|문항/.test(n)) { if (cols.no < 0) cols.no = c.c; return; }
    });
    if (cols.diff >= 0 && cols.pts >= 0) return cols;
    return null;
  }
  function parseSpecTables(doc) {
    var items = [], seen = {}, tables = 0, ratioSum = 0, ratioCnt = 0, totalRowPts = NaN;
    doc.tables.forEach(function (tbl) {
      var hd = null;
      for (var r = 0; r < tbl.rows; r++) {
        var h = detectBlueprintHeader(tbl, r);
        if (h) { hd = h; tables++; continue; }
        if (!hd) continue;
        var rt = tbl.rowTexts[r] || "";
        if (/^(합계|계|총계|소계)(\s*\||\s*$)/.test(rt)) {
          if (hd.pts >= 0) { var tp = numOf((tbl.cellAt(r, hd.pts) || {}).text); if (isFinite(tp)) totalRowPts = tp; }
          continue;
        }
        var noCell = hd.no >= 0 ? tbl.cellAt(r, hd.no) : null;
        var noText = clean(noCell ? noCell.text : "");
        var noDigits = noText.match(/\d+/);
        var no;
        if (noDigits && !/합계|평균|계/.test(noText)) no = parseInt(noDigits[0], 10);
        else if (hd.no < 0) no = items.length + 1;
        else continue;
        if (seen[no]) continue;
        var diffCell = tbl.cellAt(r, hd.diff);
        var lvl = diffCell ? diffLevelOf(diffCell.text) : null;
        var ptsCell = tbl.cellAt(r, hd.pts);
        var pts = ptsCell ? numOf(ptsCell.text) : NaN;
        if (!lvl || !isFinite(pts) || pts <= 0 || pts > 100) continue;
        seen[no] = 1;
        var typeTxt = hd.type >= 0 ? clean((tbl.cellAt(r, hd.type) || {}).text || "") : "";
        var type = /선택|객관/.test(typeTxt) ? "choice" : /서답|서술|논술/.test(typeTxt) ? "essay" : "";
        var code = hd.code >= 0 ? clean((tbl.cellAt(r, hd.code) || {}).text || "") : "";
        var answer = hd.answer >= 0 ? clean((tbl.cellAt(r, hd.answer) || {}).text || "") : "";
        var elem = hd.elem >= 0 ? clean((tbl.cellAt(r, hd.elem) || {}).text || "") : "";
        var unit = hd.unit >= 0 ? clean((tbl.cellAt(r, hd.unit) || {}).text || "") : "";
        if (hd.ratio >= 0) { var rv = numOf((tbl.cellAt(r, hd.ratio) || {}).text); if (isFinite(rv)) { ratioSum += rv; ratioCnt++; } }
        items.push({ no: no, p: pts, lvl: lvl, type: type, code: code, answer: answer, elem: elem, unit: unit, pageText: tbl.pageText || "", row: r, rawRow: tbl.rowTexts[r] || "" });
      }
    });
    items.sort(function (a, b) { return a.no - b.no; });
    return { items: items, tables: tables, totalRowPts: totalRowPts, ratioSum: ratioCnt ? ratioSum : NaN, ratioCnt: ratioCnt };
  }

  /* 시험지(고사원안) 읽기 */
  var CHOICE_MARKS = ["①", "②", "③", "④", "⑤", "⑥"];
  function splitChoices(text) {
    var s = String(text || "");
    var idx = [];
    for (var i = 0; i < CHOICE_MARKS.length; i++) {
      var p = s.indexOf(CHOICE_MARKS[i]);
      if (p >= 0) idx.push({ i: i, p: p });
    }
    idx.sort(function (a, b) { return a.p - b.p; });
    if (!idx.length) return { choices: [], rest: s, order: [], dup: [] };
    var order = idx.map(function (x) { return x.i; });
    var choices = idx.map(function (x, k) {
      var end = k + 1 < idx.length ? idx[k + 1].p : s.length;
      return clean(s.slice(x.p + 1, end)).replace(/\n/g, " ");
    });
    var dup = order.filter(function (v, i, a) { return a.indexOf(v) !== i; });
    return { choices: choices, rest: clean(s.slice(0, idx[0].p)).replace(/\n/g, " "), order: order, dup: dup };
  }
  /* 배점 표기 읽기 — "[총11점]", "[4점, 각2점]", "(4점)"처럼 쉼표·각점 표기가 붙어도 첫 숫자를 문항 배점으로 읽는다. */
  function pointFromText(s) {
    var t = String(s || "");
    var m = t.match(/\[\s*(?:총\s*)?(\d{1,3})\s*점(?:\s*[,，·/]\s*[^\]]*)?\]/) || t.match(/\(\s*(?:총\s*)?(\d{1,3})\s*점(?:\s*[,，·/]\s*[^)]*)?\)/);
    return m ? parseFloat(m[1]) : NaN;
  }
  function stripPointNotation(s) {
    return clean(String(s || "")
      .replace(/\[\s*(?:총\s*)?\d{1,3}\s*점(?:\s*[,，·/]\s*[^\]]*)?\]/g, " ")
      .replace(/\(\s*(?:총\s*)?\d{1,3}\s*점(?:\s*[,，·/]\s*[^)]*)?\)/g, " ")
      .replace(/\s+/g, " "));
  }
  function parsePaper(doc) {
    /* 문단 블록을 줄 단위로 — 쪽 표기(pageText)와 블록 번호를 함께 남겨 오류 위치에 씁니다.
       PDF·OCR 문서에서 표로 재구성된 행(inTable)은 본문 문항 줄에서 뺍니다. */
    var lines = [];
    (doc.blocks || []).forEach(function (b, bi) {
      if (b.type === "p" && !b.inTable) b.text.split("\n").forEach(function (l) { if (clean(l)) lines.push({ raw: l, pageText: b.pageText || "", block: bi }); });
    });
    var paras = (doc.blocks || []).filter(function (b) { return b.type === "p" && !b.inTable; });
    var qs = [], cur = null, pendingMat = [], matBuf = [];
    var paraByText = {};
    paras.forEach(function (p) { paraByText[clean(p.text).replace(/\n/g, " ")] = p; });
    var total = 0, stopped = false;
    lines.forEach(function (L) {
      var raw = L.raw, ln = clean(raw), pgText = L.pageText, blk = L.block;
      if (!ln || stopped) return;
      // [서답형 N] ... (N점) — "[총11점]", "[4점, 각2점]" 모두
      var m = ln.match(/^\[\s*서답형\s*(\d+)\s*\]\s*(.*)$/);
      if (m) {
        var pts = pointFromText(m[2]);
        if (!isFinite(pts)) { var pr = m[2].match(/\/\s*총?\s*(\d{1,3})\s*점/); if (pr) pts = parseFloat(pr[1]); }
        cur = { no: parseInt(m[1], 10), kind: "essay", stem: stripPointNotation(m[2]), points: pts, subs: [], choices: [], hasMaterial: matBuf.length > 0 || /그림|표|대화|다음|다음은|제시|아래/.test(m[2]), material: matBuf.join(" "), pageText: pgText, block: blk, rawLine: ln };
        qs.push(cur); matBuf = []; return;
      }
      // 소문항 1-1. ... [4점] · [4점, 각2점]
      var ms = ln.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s*[.)]\s*(.*)$/);
      if (ms && cur && cur.kind === "essay") {
        var sp = pointFromText(ms[3]);
        cur.subs.push({ label: ms[1] + "-" + ms[2], no: parseInt(ms[1], 10) * 100 + parseInt(ms[2], 10), stem: stripPointNotation(ms[3]), points: sp, pageText: pgText, block: blk, rawLine: ln });
        return;
      }
      // 배점만 따로 적힌 줄(예: "11-1. …서술하시오." 다음 줄 "[4점]") — 바로 앞 소문항(또는 문항) 배점으로 붙인다
      if (cur && cur.kind === "essay" && /^[\[(]\s*(?:총\s*)?\d{1,3}\s*점(?:\s*[,，·/]\s*[^\])]*)?[\])]$/.test(ln)) {
        var lp = pointFromText(ln);
        if (isFinite(lp)) {
          if (cur.subs.length) { var lastSub = cur.subs[cur.subs.length - 1]; if (!isFinite(lastSub.points)) lastSub.points = lp; }
          else if (!isFinite(cur.points)) cur.points = lp;
        }
        return;
      }
      // 문항 N. ...
      var mq = ln.match(/^(\d{1,2})\s*[.)]\s+(.*)$/);
      if (mq) {
        var body = mq[2];
        // 선택지가 같은 줄에 있을 수 있음
        var sc = splitChoices(body);
        var pts2 = pointFromText(sc.rest);
        var stemTxt = stripPointNotation(sc.rest);
        var kind = sc.choices.length >= 2 ? "choice" : (/(하시오|쓰시오|구하시오|서술하시오|고르시오|적으시오|나타내시오|설명하시오)\s*\.?\s*$/.test(stemTxt) ? "essay" : "choice");
        cur = { no: parseInt(mq[1], 10), kind: kind, stem: stemTxt, points: pts2, subs: [], choices: sc.choices, choiceOrder: sc.order, choiceDup: sc.dup, hasMaterial: matBuf.length > 0, material: matBuf.join(" "), pageText: pgText, block: blk, rawLine: ln };
        if (isNaN(pts2)) { var pn = body.match(/(\d{1,3})\s*점/); if (pn) cur.points = parseFloat(pn[1]); }
        qs.push(cur); matBuf = []; return;
      }
      // 선택지 줄
      if (cur && /^[①②③④⑤⑥]/.test(ln)) {
        var sc2 = splitChoices(ln);
        sc2.choices.forEach(function (ch) { if (ch) cur.choices.push(ch); });
        if (sc2.order.length) cur.choiceOrder = (cur.choiceOrder || []).concat(sc2.order);
        if (cur.choices.length && cur.kind !== "choice" && cur.kind === "essay" && !cur.subs.length) cur.kind = "choice";
        return;
      }
      // 정답 및 해설 이후는 문항 파싱 중단
      if (/^정답\s*및\s*해설/.test(ln)) { cur = null; matBuf = []; stopped = true; return; }
      if (cur && cur.kind === "essay" && /^\d{1,2}\s*-\s*\d{1,2}\s*[.)]/.test(ln)) return;
      // 자료(그림·표 등) 누적 — 답안 작성란(•), 문항 부기(※)는 제외
      if (/^[•·※◦○]/.test(ln)) return;
      matBuf.push(ln);
      if (matBuf.length > 6) matBuf.shift();
      if (cur && cur.kind === "choice" && cur.choices.length) {
        // 선택지 다음에 나오는 줄은 다음 문항의 자료일 수 있음
      }
    });
    // 소문항 배점 합과 문항 머리 표기를 맞춰 본다 — 소문항 전부에 배점이 있으면 그 합을 문항 배점으로 삼고,
    // 머리 표기와 다르면 pointIssues에 남긴다(예: 서답형8 총14점 ↔ 소문항 4+6=10점).
    var pointIssues = [], pointIssueLocs = [];
    qs.forEach(function (q) {
      if (q.kind === "essay") {
        var s = 0, n = 0;
        q.subs.forEach(function (sub) { if (isFinite(sub.points)) { s += sub.points; n++; } });
        if (n) {
          q.subTotal = s;
          if (n === q.subs.length) {
            if (!isFinite(q.points)) q.points = s;
            else if (Math.abs(q.points - s) > 0.01) {
              q.pointsDeclared = q.points;
              q.subSum = s;
              q.points = s;
              pointIssues.push("서답형" + q.no + " 문항 배점 표기 " + trimNum(q.pointsDeclared) + "점 ≠ 소문항 배점 합 " + trimNum(s) + "점(" + q.subs.map(function (x) { return trimNum(x.points); }).join("+") + ")");
              pointIssueLocs.push(mkLoc("시험지", q.pageText, "[서답형" + q.no + "] 머리말", q.rawLine || ("서답형" + q.no)));
            }
          } else if (isFinite(q.points) && Math.abs(q.points - s) > 0.01) {
            q.subSum = s; q.subPartial = true;
          }
        }
      }
      total += isFinite(q.points) ? q.points : 0;
    });
    // 선택지 평문 병합(한 문단 안에 ①~⑤가 줄바꿈으로 있으면 위에서 줄 단위로 잡힘)
    // 굵게 표시 문장 수집
    var boldTotals = [];
    paras.forEach(function (p) { if (p.boldText && clean(p.boldText)) boldTotals.push(clean(p.boldText)); });
    return { questions: qs, totalPoints: total, boldTexts: boldTotals, pointIssues: pointIssues, pointIssueLocs: pointIssueLocs };
  }

  /* 채점기준표 읽기 — 세로 병합(문항번호·총점 칸) + [대문항 총점 | 소문항 배점] 2단 배점 열 지원 */
  function parseRubricDoc(doc) {
    var essayItems = [], choiceItems = [], partMissing = [], partMissingLocs = [], tables = 0;
    doc.tables.forEach(function (tbl) {
      for (var r = 0; r < Math.min(tbl.rows, 6); r++) {
        var rowCells = tbl.rowCells[r] || [];
        var cols = { q: -1, sub: -1, ans: -1, pts: -1, ptsEnd: -1, crit: -1, acc: -1, pen: -1, part: -1 };
        var hasCrit = false;
        rowCells.forEach(function (c) {
          var n = normLabel(c.text); if (!n) return;
          if (/^문항$|문항번호/.test(n)) { if (cols.q < 0) cols.q = c.c; return; }
          if (/소문항/.test(n)) { if (cols.sub < 0) cols.sub = c.c; return; }
          if (/^정답$|정답및예시답안|모범답안|예시답안|^정답예시/.test(n)) { if (cols.ans < 0) cols.ans = c.c; return; }
          if (/^배점$|^배점점$|배점\(점\)/.test(n)) { if (cols.pts < 0) { cols.pts = c.c; cols.ptsEnd = c.c + (c.cs > 1 ? c.cs - 1 : 0); } return; }
          if (/채점기준/.test(n)) { if (cols.crit < 0) cols.crit = c.c; hasCrit = true; return; }
          if (/부분점수/.test(n)) { if (cols.part < 0) cols.part = c.c; return; }
          if (/인정/.test(n)) { if (cols.acc < 0) cols.acc = c.c; return; }
          if (/감점|오답/.test(n)) { if (cols.pen < 0) cols.pen = c.c; return; }
        });
        if (cols.q >= 0 && cols.pts >= 0 && hasCrit) {
          tables++;
          // 서답형 채점기준표 (문항번호·배점은 세로 병합일 수 있음 → cellAt 이 병합 칸을 풀어 준다)
          var lastQ = "", lastQNum = "", subSeq = 0;
          for (var r2 = r + 1; r2 < tbl.rows; r2++) {
            var qTxt = line((tbl.cellAt(r2, cols.q) || {}).text || "");
            if (/^(합계|계|총계|소계|총\s*점)/.test(qTxt)) break;
            if (qTxt) {
              var qm = qTxt.match(/\d+/);
              if (qm && !/합계|평균|계/.test(qTxt)) {
                if (qm[0] !== lastQNum) { lastQNum = qm[0]; subSeq = 0; }
                lastQ = qm[0];
              }
            }
            // 배점: 배점 머리글이 걸친 열들 중 오른쪽부터 첫 숫자(소문항 배점). 왼쪽 칸은 대문항 총점인 경우가 많다
            var pts = NaN, ptsTxt = "";
            var pc0 = cols.ptsEnd >= cols.pts ? cols.ptsEnd : cols.pts;
            for (var pc = pc0; pc >= cols.pts; pc--) {
              var cv = clean((tbl.cellAt(r2, pc) || {}).text || "");
              var pv = numOf(cv);
              if (isFinite(pv)) { pts = pv; ptsTxt = cv; break; }
            }
            if (!isFinite(pts) || pts <= 0) continue;
            var subTxt = cols.sub >= 0 ? line((tbl.cellAt(r2, cols.sub) || {}).text || "") : "";
            var crit = cols.crit >= 0 ? clean((tbl.cellAt(r2, cols.crit) || {}).text || "") : "";
            var partTxt = cols.part >= 0 ? clean((tbl.cellAt(r2, cols.part) || {}).text || "") : "";
            var pen = cols.pen >= 0 ? clean((tbl.cellAt(r2, cols.pen) || {}).text || "") : "";
            var ans = cols.ans >= 0 ? clean((tbl.cellAt(r2, cols.ans) || {}).text || "") : "";
            if (!subTxt && !crit && !ans) continue;
            // 소문항 번호: 소문항 칸 → 모범답안 앞의 "1-1." → 없으면 문항 안에서 차례대로
            var label = "";
            var sm = subTxt.match(/(\d{1,2})\s*[-–]\s*(\d{1,2})/);
            var am = ans.match(/^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*[.)]?/);
            if (sm) { label = sm[1] + "-" + sm[2]; subSeq = parseInt(sm[2], 10); }
            else if (am) { label = am[1] + "-" + am[2]; subSeq = parseInt(am[2], 10); }
            else { subSeq++; label = (lastQ || "?") + "-" + subSeq; }
            var criteriaAll = [crit, pen, partTxt].filter(Boolean).join(" ");
            var hasPartial = /상\s*[:：]|중\s*[:：]|하\s*[:：]|부분\s*점수|부분점수|감점|\d+\s*점|정답만\s*인정|정답\s*인정|정답으로\s*인정|모두\s*정답|각\s*\d+\s*점/.test(criteriaAll);
            essayItems.push({ q: lastQ, sub: label, subRaw: subTxt, pts: pts, points: pts, answer: ans, criteria: crit, penalty: pen, partial: partTxt, hasPartial: hasPartial, pageText: tbl.pageText || "", row: r2, rawRow: (tbl.rowTexts && tbl.rowTexts[r2]) || [lastQ, label, ans, pts, crit].filter(Boolean).join(" · ") });
            if (!hasPartial) {
              partMissing.push(label || ("문항 " + lastQ));
              partMissingLocs.push(mkLoc("채점기준표", tbl.pageText || "", "채점표 " + (r2 + 1) + "행" + (label ? " (" + label + ")" : ""), (tbl.rowTexts && tbl.rowTexts[r2]) || criteriaAll));
            }
          }
          break;
        } else if (cols.q >= 0 && cols.pts >= 0 && cols.ans >= 0 && /해설|오답|채점/.test(tbl.rowTexts[r] || "")) {
          // 선택형 채점기준표: 문항 | 정답 | 배점 | 해설 | 오답풀이
          for (var r3 = r + 1; r3 < tbl.rows; r3++) {
            var qn = clean((tbl.cellAt(r3, cols.q) || {}).text || "");
            var pv2 = numOf((tbl.cellAt(r3, cols.pts) || {}).text);
            if (!/^\d+$/.test(qn) || !isFinite(pv2)) continue;
            var av = clean((tbl.cellAt(r3, cols.ans) || {}).text || "");
            choiceItems.push({ no: parseInt(qn, 10), pts: pv2, answer: av });
          }
          break;
        }
      }
    });
    return { essayItems: essayItems, choiceItems: choiceItems, partMissing: partMissing, partMissingLocs: partMissingLocs, tables: tables };
  }
  /* 답안지 읽기 — 표 형식(문항번호|정답|배점|점수) 과 문단 형식([서답형1] (20점)·1-1 … [7점]) 모두 */
  function parseAnswerSheet(doc) {
    var text = doc.text || "";
    var majors = [], subs = [], blanks = [], blankRows = [], tables = 0;
    var hasIdTable = /학번|성명|이름|감독교사/.test(flat(text));
    doc.tables.forEach(function (tbl) {
      if (tables) return;
      for (var r = 0; r < Math.min(tbl.rows, 6); r++) {
        var cols = { q: -1, ans: -1, pts: -1, score: -1 };
        (tbl.rowCells[r] || []).forEach(function (c) {
          var n = normLabel(c.text); if (!n) return;
          if (/문항번호|^번호$|^문항$/.test(n)) { if (cols.q < 0) cols.q = c.c; return; }
          if (/^정답|정답$|^답$|답란|^정답란$/.test(n)) { if (cols.ans < 0) cols.ans = c.c; return; }
          if (/^배점$|^배점점$|배점\(점\)/.test(n)) { if (cols.pts < 0) cols.pts = c.c; return; }
          if (/^점수$|^득점$|점수란/.test(n)) { if (cols.score < 0) cols.score = c.c; return; }
        });
        if (cols.q >= 0 && cols.pts >= 0 && cols.ans >= 0) {
          tables++;
          var curQ = 0, seq = 0, qMap = {}, qOrder = [];
          for (var r2 = r + 1; r2 < tbl.rows; r2++) {
            var qTxt = clean((tbl.cellAt(r2, cols.q) || {}).text || "");
            if (/^(총|합계|계)/.test(qTxt)) break;
            var isNowQ = false, qnum = 0;
            if (/^\d{1,2}$/.test(qTxt)) { qnum = parseInt(qTxt, 10); if (qnum !== curQ) { curQ = qnum; seq = 0; isNowQ = true; } }
            var ansTxt = clean((tbl.cellAt(r2, cols.ans) || {}).text || "");
            if (isNowQ) ansTxt = line(ansTxt);
            var pts = cols.pts >= 0 ? numOf((tbl.cellAt(r2, cols.pts) || {}).text) : NaN;
            if (!isFinite(pts) || pts <= 0) {
              if (isNowQ && !ansTxt) { blanks.push(qnum); blankRows.push({ no: qnum, pageText: tbl.pageText || "", row: r2, rawRow: (tbl.rowTexts && tbl.rowTexts[r2]) || qTxt }); }
              continue;
            }
            if (!curQ) continue;
            var mSub = ansTxt.match(/^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*[.)]?/);
            var label;
            if (mSub) { seq = parseInt(mSub[2], 10); label = mSub[1] + "-" + mSub[2]; }
            else { seq++; label = curQ + "-" + seq; }
            subs.push({ label: label, no: curQ * 100 + seq, q: curQ, points: pts, text: ansTxt.slice(0, 100), pageText: tbl.pageText || "", row: r2, rawRow: (tbl.rowTexts && tbl.rowTexts[r2]) || "" });
            if (!qMap[curQ]) { qMap[curQ] = { no: curQ, pts: 0, subCount: 0 }; qOrder.push(curQ); }
            qMap[curQ].pts += pts; qMap[curQ].subCount++;
          }
          qOrder.forEach(function (q) { majors.push(qMap[q]); });
          break;
        }
      }
    });
    if (!majors.length && !subs.length) {
      // 문단 형식 답안지: [서답형1] (20점), 1-1. ... [7점]
      var flatTxt = text.replace(/\s+/g, " ");
      var re = /\[\s*서답형\s*(\d+)\s*\]\s*\(?\s*(\d{1,3})\s*점\s*\)?/g, m;
      while ((m = re.exec(flatTxt))) majors.push({ no: parseInt(m[1], 10), pts: parseFloat(m[2]), subCount: 0 });
      var re2 = /(\d{1,2})\s*-\s*(\d{1,2})\s*\.\s*[^\n\[]*?\[\s*(\d{1,3})\s*점\s*\]/g, m2;
      var tt = text.replace(/[ \t]+/g, " ");
      while ((m2 = re2.exec(tt))) subs.push({ label: m2[1] + "-" + m2[2], no: parseInt(m2[1], 10) * 100 + parseInt(m2[2], 10), q: parseInt(m2[1], 10), points: parseFloat(m2[3]), text: "", pageText: "", row: -1, rawRow: m2[0] });
      majors.forEach(function (mj) {
        var ss = subs.filter(function (x) { return x.q === mj.no; });
        mj.subCount = ss.length;
        if (!isFinite(mj.pts) || !mj.pts) mj.pts = ss.reduce(function (a, x) { return a + x.points; }, 0);
      });
    }
    var subTotal = subs.reduce(function (a, x) { return a + x.points; }, 0);
    var majorTotal = majors.reduce(function (a, x) { return a + x.pts; }, 0);
    return { majors: majors, subs: subs, blanks: blanks, blankRows: blankRows, tables: tables, totalPoints: majorTotal || subTotal, totalSubPoints: subTotal, hasIdTable: hasIdTable };
  }

  function parseExamDoc(doc, fileName) {
    var kind = examKindOf(doc, fileName);
    var header = parseExamHeader(doc);
    if (!header.subject) header.subject = detectSubject("", fileName || "") || "";
    var parsed = { kind: kind, fileName: fileName || "고사원안.hwpx", header: header, doc: doc };
    if (kind === "spec") {
      var sp = parseSpecTables(doc);
      parsed.specItems = sp.items; parsed.specTables = sp.tables; parsed.specTotalRow = sp.totalRowPts; parsed.ratioSum = sp.ratioSum; parsed.ratioCnt = sp.ratioCnt;
    } else if (kind === "paper") {
      var pp = parsePaper(doc);
      parsed.questions = pp.questions; parsed.paperTotal = pp.totalPoints; parsed.boldTexts = pp.boldTexts; parsed.pointIssues = pp.pointIssues || []; parsed.pointIssueLocs = pp.pointIssueLocs || [];
    } else if (kind === "rubric") {
      var rb = parseRubricDoc(doc);
      parsed.essayItems = rb.essayItems; parsed.choiceItems = rb.choiceItems; parsed.partMissing = rb.partMissing; parsed.partMissingLocs = rb.partMissingLocs || [];
    } else if (kind === "answer") {
      var an = parseAnswerSheet(doc);
      parsed.majors = an.majors; parsed.subs = an.subs; parsed.answerTotal = an.totalPoints; parsed.answerSubTotal = an.totalSubPoints;
      parsed.answerBlanks = an.blanks; parsed.answerBlankRows = an.blankRows || []; parsed.answerHasId = an.hasIdTable;
    }
    return parsed;
  }

  /* ══════════════ ② 4종 세트 묶기 · 7대 점검 ══════════════ */
  var EXPR_DICT = [
    ["다음중", "다음 중"], ["우 글", "위 글"], ["잘못 된", "잘못된"], ["적당한 것은", "적절한 것은"], ["알맞는", "알맞은"],
    ["바르지 못한", "바르지 않은"], ["알맞지 못한", "알맞지 않은"], ["적절하지 못한", "적절하지 않은"],
    ["무엇인가?", "무엇인지 쓰시오."], ["누구인가?", "누구인지 쓰시오."], ["올바른 것은?", "옳은 것은?"]
  ];
  /* 세트 키: 문서 내부 헤더(학년도·학년·학기·고사명·과목/과목코드) 우선, 빈 칸만 파일 이름으로 보완 */
  function examSetKey(p) {
    var h = p.header || {};
    var fn = String(p.fileName || "");
    var fm; var year = h.year || "";
    if (!year) { fm = fn.match(/(20\d{2})/); year = fm ? fm[1] : ""; }
    var grade = h.grade || "";
    if (!grade) { fm = fn.match(/([1-3])\s*학년/); grade = fm ? fm[1] + "학년" : ""; }
    var semester = h.semester || "";
    if (!semester) { fm = fn.match(/([1-4])\s*학기/); semester = fm ? fm[1] + "학기" : ""; }
    var exam = h.exam || "";
    if (!exam) { fm = fn.match(/(중간|기말|1차|2차)/); exam = fm ? fm[1] + "고사" : ""; }
    var subject = h.subject || detectSubject("", fn) || codeToSubject(h.subjectCode || "");
    return [year || "?", grade || "?", semester || "?", exam || "?", subject || "?"].join("|");
  }
  /* 세트 안 여러 문서의 헤더를 합친다(빈 칸은 다른 문서에서 보완, 쪽수는 합집합) */
  function mergeSetHeader(set) {
    var out = { pageMarks: [] };
    [set.paper, set.spec, set.rubric, set.answer].forEach(function (p) {
      if (!p || !p.header) return;
      var h = p.header;
      Object.keys(h).forEach(function (k) {
        if (k === "pageMarks") { out.pageMarks = uniq(out.pageMarks.concat(h.pageMarks || [])); return; }
        var v = h[k];
        if (v === "" || v == null) return;
        if (out[k] === undefined || out[k] === "" || out[k] === null) out[k] = v;
      });
    });
    return out;
  }
  function buildExamSet(docs) {
    var set = { key: docs.key, paper: null, spec: null, rubric: null, answer: null, files: docs.files };
    docs.files.forEach(function (p) {
      if (p.kind === "paper" && !set.paper) set.paper = p;
      else if (p.kind === "spec" && !set.spec) set.spec = p;
      else if (p.kind === "rubric" && !set.rubric) set.rubric = p;
      else if (p.kind === "answer" && !set.answer) set.answer = p;
    });
    return set;
  }
  /* 업로드 문서 목록을 세트로 묶는다 — 헤더 키가 완전한 문서끼리 먼저, 헤더가 빠진 문서는
     겹치는 항목이 맞고 같은 종류가 비어 있는 세트 하나에만 붙인다. */
  function groupExamSets(list) {
    var groups = [];
    (list || []).forEach(function (p) {
      var k = examSetKey(p);
      var parts = k.split("|");
      var target = null, gi;
      for (gi = 0; gi < groups.length; gi++) if (groups[gi].key === k) { target = groups[gi]; break; }
      if (!target && parts.indexOf("?") >= 0) {
        var cands = [];
        for (gi = 0; gi < groups.length; gi++) {
          var g = groups[gi], gp = g.key.split("|"), match = 0, okc = true;
          for (var i = 0; i < 5; i++) {
            if (parts[i] !== "?" && gp[i] !== "?") { if (parts[i] !== gp[i]) { okc = false; break; } match++; }
          }
          if (!okc || match === 0) continue;
          var dupKind = g.files.some(function (f) { return f.kind === p.kind; });
          if (!dupKind) cands.push(g);
        }
        if (cands.length === 1) target = cands[0];
      }
      if (target) target.files.push(p);
      else groups.push({ key: k, files: [p] });
    });
    return groups;
  }
  function examSetTitle(set) {
    var h = mergeSetHeader(set);
    return (h.year || "?") + "학년도 " + (h.grade || "?") + " " + (h.semester || "?") + " " + (h.exam || "?") + " " + (h.subject || "?");
  }

  function examNameEq(a, b) {
    function n(x) { x = flat(x); if (/^1차/.test(x)) return "중간고사"; if (/^2차/.test(x)) return "기말고사"; return x; }
    return n(a) === n(b);
  }
  function examSetResult(set, opts) {
    opts = opts || {};
    var target = opts.target || null;       /* { year, semester, exam } — 검토 기준 */
    var schedule = opts.schedule || null;   /* { rows:[{grade,subject,date,period}], fileName } — 학교 시험일정표 */
    var h = mergeSetHeader(set);
    var spec = set.spec, paper = set.paper, rubric = set.rubric, answer = set.answer;

    /* 문항 정보 정리 */
    var items = spec ? spec.specItems : [];
    var sum = 0, eP = 0, nP = 0, hP = 0, ce = 0, cn = 0, ch = 0;
    items.forEach(function (it) { sum += it.p; if (it.lvl === "e") { eP += it.p; ce++; } else if (it.lvl === "n") { nP += it.p; cn++; } else { hP += it.p; ch++; } });
    var diff = { easy: NaN, normal: NaN, hard: NaN };
    var byPoint = [];
    if (items.length) {
      var ep = Math.round(eP / sum * 1000) / 10, np = Math.round(nP / sum * 1000) / 10;
      var hp = Math.round((100 - ep - np) * 10) / 10; if (hp < 0 && hp > -0.2) hp = 0;
      diff = { easy: ep, normal: np, hard: hp, sum: sum, count: items.length };
      var byP = {};
      items.forEach(function (it) { if (!byP[it.p]) byP[it.p] = { p: it.p, e: 0, n: 0, h: 0 }; byP[it.p][it.lvl]++; });
      byPoint = Object.keys(byP).map(Number).sort(function (a, b) { return a - b; }).map(function (p) { return byP[p]; });
    }
    /* 직접 확인·수정값(override)이 있으면 난이도·배점별 표를 그것으로 대체 */
    if (set.override) {
      var ov = set.override;
      if (ov.diff && isFinite(ov.diff.easy) && isFinite(ov.diff.normal) && isFinite(ov.diff.hard)) {
        diff = { easy: ov.diff.easy, normal: ov.diff.normal, hard: ov.diff.hard, sum: sum, count: items.length, manual: true };
      }
      if (ov.byPoint && ov.byPoint.length) {
        byPoint = ov.byPoint.map(function (r) { return { p: Number(r.p) || 0, e: Number(r.e) || 0, n: Number(r.n) || 0, h: Number(r.h) || 0 }; });
      }
    }
    set.diff = diff; set.byPoint = byPoint; set.items = items; set.sum = sum;
    set.title = examSetTitle(set);

    /* ── 위치 표시 도우미 (셋트 안 문서별) ── */
    function qLoc(role, q, sub) {
      var where = sub ? ("소문항 " + sub.label) : (q.kind === "essay" ? ("[서답형" + q.no + "]") : (q.no + "번"));
      return mkLoc(role, (sub && sub.pageText) || q.pageText || "", where, (sub && sub.rawLine) || q.rawLine || q.stem || "");
    }
    function specRowLoc(it) {
      return mkLoc("문항정보표", it.pageText || "", "문항정보표 " + ((it.row || 0) + 1) + "행 (" + it.no + "번)", it.rawRow || (it.no + "번 " + it.p + "점 " + (it.lvl || "")));
    }
    function rubricRowLoc(x) {
      return mkLoc("채점기준표", x.pageText || "", "채점표 " + ((x.row || 0) + 1) + "행" + (x.sub ? " (" + x.sub + ")" : ""), x.rawRow || "");
    }
    function answerSubLoc(s) {
      return mkLoc("답안지", s.pageText || "", "답안지 " + ((s.row || 0) + 1) + "행 (" + s.label + ")", s.rawRow || s.label || "");
    }

    /* ① 헤더·코드 일치 */
    function cHeader() {
      var label = "① 4종 세트 헤더·코드 일치";
      var missing = [];
      if (!paper) missing.push("시험지(고사원안)");
      if (!spec) missing.push("문항정보표");
      if (!rubric) missing.push("서답형 채점기준표");
      if (!answer) missing.push("답안지");
      var docs = [["시험지", paper], ["문항정보표", spec], ["채점기준표", rubric], ["답안지", answer]].filter(function (x) { return x[1]; });
      var fields = ["year", "grade", "semester", "exam", "subject", "subjectCode", "date", "period", "school"];
      var fname = { year: "학년도", grade: "학년", semester: "학기", exam: "고사명", subject: "과목", subjectCode: "과목코드", date: "시행일", period: "교시", school: "학교" };
      var conflicts = [], locs = [];
      function addConflict(msg, loc) { conflicts.push(msg); if (loc) locs.push(loc); }
      function headLoc(role, d, re, where) {
        if (!d || !d.doc) return null;
        return locFromDoc(d.doc, role, re, { order: "p", where: where || "머리말" }) || locFromDoc(d.doc, role, re, { where: where || "머리말" });
      }
      function headerLocOf(role, d, field) {
        if (!d || !d.doc) return null;
        var hh = d.header || {};
        if (field === "year") return headLoc(role, d, hh.year ? new RegExp(escRe(hh.year) + "\\s*학년도") : /20\d{2}\s*학년도/, "머리말");
        if (field === "grade") return headLoc(role, d, hh.grade ? new RegExp(escRe(hh.grade)) : /[1-3]\s*학년/, "머리말");
        if (field === "semester") {
          var sn = String(hh.semester || "").replace("학기", "");
          return (sn ? headLoc(role, d, new RegExp("\\(\\s*" + escRe(sn) + "\\s*\\)\\s*학기"), "머리말") : null) || headLoc(role, d, /학기/, "머리말");
        }
        if (field === "exam") return headLoc(role, d, /고사/, "머리말");
        if (field === "subject") return headLoc(role, d, hh.subject ? new RegExp(escRe(hh.subject)) : /과목/, "머리말");
        if (field === "subjectCode") return headLoc(role, d, /과목\s*코드/, "머리말") || headLoc(role, d, hh.subjectCode ? new RegExp(escRe(hh.subjectCode)) : /(^|\s)0\d(\s|$)/, "머리말");
        if (field === "date") return headLoc(role, d, /시행\s*일시|20\d{2}\s*년/, "머리말");
        if (field === "period") return headLoc(role, d, /교시/, "머리말");
        if (field === "school") return headLoc(role, d, /중학교/, "머리말");
        return null;
      }
      fields.forEach(function (f) {
        var vals = {};
        docs.forEach(function (d) { var v = (d[1].header || {})[f]; if (v) vals[v] = (vals[v] || []).concat(d[0]); });
        var keys = Object.keys(vals);
        if (keys.length > 1) {
          conflicts.push(fname[f] + " 불일치: " + keys.map(function (k) { return k + "(" + vals[k].join("·") + ")"; }).join(" vs "));
          docs.forEach(function (d) { if ((d[1].header || {})[f]) locs.push(headerLocOf(d[0], d[1], f)); });
        }
      });
      /* 검토 기준(학년도·학기·고사명) 대조 — 기준과 다르면 ①에서 즉시 적발 */
      if (target) {
        var ty = String(target.year || "").replace(/[^0-9]/g, "");
        if (h.year && ty && String(h.year) !== ty) {
          addConflict("검토 기준 불일치: 문서 " + h.year + "학년도 ↔ 기준 " + ty + "학년도");
          for (var di1 = 0; di1 < docs.length; di1++) { if (docs[di1][1].header && docs[di1][1].header.year) { locs.push(headerLocOf(docs[di1][0], docs[di1][1], "year")); break; } }
        }
        if (h.semester && target.semester && h.semester !== target.semester) {
          addConflict("검토 기준 불일치: 문서 " + h.semester + " ↔ 기준 " + target.semester);
          for (var di2 = 0; di2 < docs.length; di2++) { if (docs[di2][1].header && docs[di2][1].header.semester) { locs.push(headerLocOf(docs[di2][0], docs[di2][1], "semester")); break; } }
        }
        if (h.exam && target.exam && !examNameEq(h.exam, target.exam)) {
          addConflict("검토 기준 불일치: 문서 " + h.exam + " ↔ 기준 " + target.exam);
          for (var di3 = 0; di3 < docs.length; di3++) { if (docs[di3][1].header && docs[di3][1].header.exam) { locs.push(headerLocOf(docs[di3][0], docs[di3][1], "exam")); break; } }
        }
      }
      /* 학교 시험일정표 대조 — 학년·과목(있으면 학기·고사까지)으로 행을 찾아 시행일·교시를 맞춰 봅니다 */
      var schedNote = "", schedUnk = [];
      var schedRowAny = !!(schedule && schedule.rows && schedule.rows.some(function (r) { return r && (r.grade || r.subject || r.date || r.period); }));
      var schedZero = !!(schedule && schedule.fileName && !schedRowAny);
      var schedZeroMsg = schedZero ? "시험일정표 파일이 올라갔지만 일정이 0행이라 시행일·교시 대조가 되지 않았습니다" : "";
      if (schedZero) {
        schedUnk.push(schedZeroMsg);
        locs.push(mkLoc("시험일정표", "", "시험일정표 파일", schedule.fileName + " — 일정 0행"));
      }
      if (schedule && schedRowAny) {
        var sg = h.grade || "", ss = h.subject || "";
        var tSem = target && target.semester ? target.semester : "";
        var tExam = target && target.exam ? target.exam : "";
        var allGS = [];
        schedule.rows.forEach(function (r, i) {
          if (!r || (!r.grade && !r.subject && !r.date && !r.period)) return;
          if ((!r.grade || r.grade === sg) && (!r.subject || r.subject === ss)) allGS.push({ r: r, i: i });
        });
        var cands = allGS.filter(function (c) {
          if (tSem && c.r.semester && c.r.semester !== tSem) return false;
          if (tExam && c.r.exam && !examNameEq(c.r.exam, tExam)) return false;
          return true;
        });
        var pickC = null;
        if (cands.length) {
          var dateHit = cands.filter(function (c) { return h.date && c.r.date === h.date; });
          pickC = dateHit.length ? dateHit[0] : cands[0];
        }
        if (!pickC) {
          var termTxt = [tSem, tExam].filter(Boolean).join(" ");
          schedUnk.push("시험일정표에 " + (sg || "?") + " " + (ss || "?") + (allGS.length && termTxt ? " " + termTxt : "") + " 일정이 없습니다");
        } else {
          var pr = pickC.r;
          var dOk = !pr.date || !h.date || pr.date === h.date;
          var pOk = !pr.period || !h.period || pr.period === h.period;
          if (!h.date && !h.period) {
            schedUnk.push("문서에서 시행일·교시를 찾지 못해 시험일정표와 대조하지 못함");
          } else if (!dOk || !pOk) {
            var dateDoc = null;
            docs.forEach(function (x) { if (!dateDoc && x[1].header && (x[1].header.date || x[1].header.period)) dateDoc = x; });
            var dname = dateDoc ? dateDoc[0] : "시험지";
            addConflict("시험일정표 " + (pr.date || "시행일?") + (pr.period ? " " + pr.period : "") + " ↔ " + dname + " " + (h.date || "시행일?") + (h.period ? " " + h.period : ""));
            locs.push(mkLoc("시험일정표", schedule.fileName ? "" : "", "시험일정표 " + (pickC.i + 1) + "행", [pr.grade, pr.subject, pr.date, pr.period].filter(Boolean).join(" | ")));
            if (dateDoc) locs.push(headerLocOf(dateDoc[0], dateDoc[1], "date"));
          } else {
            schedNote = " · 시험일정표 일치(" + (sg || "?") + " " + (ss || "?") + " " + (pr.date || "") + " " + (pr.period || "") + ((pr.semester || pr.exam) ? " · " + [pr.semester, pr.exam].filter(Boolean).join(" ") : "") + ")";
          }
        }
      }
      // 과목코드 규칙
      var subj = h.subject || "";
      var expectCode = EXAM_SUBJECT_CODES[subj];
      var codeBad = "";
      if (expectCode && h.subjectCode && h.subjectCode !== expectCode) codeBad = "과목코드 " + h.subjectCode + " ≠ " + subj + " 코드 " + expectCode;
      else if (expectCode && !h.subjectCode) codeBad = "과목코드가 문서에서 보이지 않음(" + subj + " = " + expectCode + ")";
      if (codeBad) {
        addConflict(codeBad);
        var anyCode = false;
        docs.forEach(function (d) { if (d[1].header && d[1].header.subjectCode) { anyCode = true; locs.push(headerLocOf(d[0], d[1], "subjectCode")); } });
        if (!anyCode && paper) locs.push(headerLocOf("시험지", paper, "subjectCode"));
      }
      // 총점 대조
      var totals = [];
      if (paper) {
        var pt = (paper.header && paper.header.declaredTotal) || paper.paperTotal || NaN;
        if (isFinite(pt)) totals.push(["시험지", pt]);
      }
      var specTotal = spec ? (spec.specTotalRow || sum || NaN) : NaN;
      if (isFinite(specTotal)) totals.push(["문항정보표", specTotal]);
      if (spec && isFinite(sum) && isFinite(specTotal) && Math.abs(sum - specTotal) > 0.01) addConflict("문항정보표 배점 합 " + trimNum(sum) + " ≠ 합계 칸 " + trimNum(specTotal), locFromDoc(spec.doc, "문항정보표", /합계|계/, { tableName: "문항정보표" }));
      if (paper && paper.header && isFinite(paper.header.declaredTotal) && isFinite(paper.paperTotal) && Math.abs(paper.header.declaredTotal - paper.paperTotal) > 0.01) addConflict("시험지 표기 총점 " + paper.header.declaredTotal + " ≠ 문항 배점 합 " + trimNum(paper.paperTotal), headLoc("시험지", paper, /총\s*\(?\s*\d+\s*\)?\s*문항|문항\s*배점/, "요약줄"));
      (paper && paper.pointIssues ? paper.pointIssues : []).forEach(function (x, xi) { addConflict(x, (paper.pointIssueLocs || [])[xi]); });
      var rubTotal = NaN;
      if (rubric) {
        rubTotal = (rubric.essayItems || []).reduce(function (a, x) { return a + x.pts; }, 0) + (rubric.choiceItems || []).reduce(function (a, x) { return a + x.pts; }, 0);
        var rubLoc = (rubric.essayItems && rubric.essayItems[0]) ? rubricRowLoc(rubric.essayItems[0]) : headLoc("채점기준표", rubric, /채점|정답|모범/, "머리말");
        if (rubTotal && isFinite(specTotal) && Math.abs(rubTotal - specTotal) > 0.01) addConflict("채점기준표 배점 합 " + trimNum(rubTotal) + " ≠ 문항정보표 총점 " + trimNum(specTotal), rubLoc);
        else if (rubTotal && !spec && paper) {
          var pBase = isFinite(paper.paperTotal) && paper.paperTotal > 0 ? paper.paperTotal : (paper.header && paper.header.declaredTotal) || NaN;
          if (isFinite(pBase) && Math.abs(rubTotal - pBase) > 0.01) addConflict("채점기준표 배점 합 " + trimNum(rubTotal) + " ≠ 시험지 총점 " + trimNum(pBase), rubLoc);
        }
      }
      if (answer && isFinite(answer.answerTotal) && paper) {
        var essaySum = paper.questions.filter(function (q) { return q.kind === "essay"; }).reduce(function (a, q) { return a + (isFinite(q.points) ? q.points : 0); }, 0);
        if (essaySum && Math.abs(answer.answerTotal - essaySum) > 0.01) addConflict("답안지 서답형 총점 " + trimNum(answer.answerTotal) + " ≠ 시험지 서답형 배점 합 " + trimNum(essaySum), (answer.subs && answer.subs[0]) ? answerSubLoc(answer.subs[0]) : headLoc("답안지", answer, /답안지|서답형/, "머리말"));
      }
      // 쪽수 표기
      var pages = uniq(docs.reduce(function (a, d) { return a.concat((d[1].header || {}).pageMarks || []); }, []));
      var pageNote = "";
      if (!pages.length) pageNote = "하단 쪽수(1/8 형식) 표기를 찾지 못함 — 직접 확인";
      else {
        var tots = uniq(pages.map(function (x) { return x.split("/")[1]; }));
        if (tots.length > 1) conflicts.push("쪽수 표기 총쪽수가 문서마다 다름: " + pages.join(", "));
      }
      var val = [h.year ? h.year + "학년도" : "", h.grade, h.semester, h.exam, h.subject, h.subjectCode ? "과목코드 " + h.subjectCode : "", h.date ? h.date + (h.period ? " " + h.period : "") : (h.period || ""), docs.length + "/4종"].filter(Boolean).join(" · ");
      var issues = conflicts.slice(); if (codeBad) issues.push(codeBad);
      if (issues.length) return mkCheck("e_header", label, "fail", val, issues.join(" · ") + (missing.length ? " · 미업로드: " + missing.join("·") : "") + (schedZero ? " · " + schedZeroMsg : ""),
        { short: "4종 세트의 헤더(학년·과목·고사명·날짜·교시·과목코드·배점)를 같게 맞춰 주세요.", tag: issues[0].length > 26 ? issues[0].slice(0, 26) + "…" : issues[0], locations: locs, guide: "4종 세트 헤더·코드 대조에서 " + issues.join(", ") + "입니다. 시험지·문항정보표·채점기준표·답안지의 과목코드(" + (expectCode ? subj + " " + expectCode : "과목코드 규칙") + ")·학년·과목명·고사명·시행일시·교시·배점을 같게 맞춰 주세요." + (schedZero ? " " + schedZeroMsg + " — 시험일정표 표를 직접 확인하거나 행을 추가해 주세요." : ""), source: "노션 고사원안 검토 확인사항 · 4종 세트 헤더 대조" });
      var unknowns = [];
      if (missing.length) unknowns.push("미업로드: " + missing.join("·"));
      if (schedZero) unknowns.push(schedZeroMsg);
      if (pageNote) unknowns.push(pageNote);
      schedUnk.forEach(function (x) { if (unknowns.indexOf(x) < 0) unknowns.push(x); });
      if (unknowns.length) return mkCheck("e_header", label, "check", val, unknowns.join(" · ") + schedNote, { short: missing.length ? "4종 세트 중 빠진 문서를 올려 주세요." : (schedZero ? "시험일정표를 올렸지만 일정이 0행입니다 — 표에서 직접 확인·추가한 뒤 다시 대조합니다." : (pageNote || unknowns[0])), tag: missing.length ? "4종 중 " + missing.length + "종 누락" : (schedZero ? "시험일정표 0행" : "쪽수 표기 확인 필요"), locations: locs, guide: "4종 세트 확인에서 " + unknowns.join(", ") + ". 시험지·문항정보표·채점기준표·답안지 4종을 모두 올리고 각 문서 하단의 쪽수(예: 1/8)를 확인해 주세요." + (schedZero ? " 시험일정표에서 학년·과목·시행일·교시 행을 직접 추가하거나 표를 고쳐 주세요." : ""), source: "노션 고사원안 검토 확인사항 · 4종 세트 헤더 대조" });
      return mkCheck("e_header", label, "pass", val, "4종 세트의 과목코드·학년·과목명·고사명·시행일시·교시·총점이 모두 일치하고 쪽수 표기(" + pages.join(", ") + ")가 확인됩니다." + schedNote,
        { locations: locs, source: "노션 고사원안 검토 확인사항 · 4종 세트 헤더 대조" });
    }

    /* ② 서답형 40% & 총점 100 & 부분점수 — 문항정보표가 없으면 시험지·채점기준표·답안지로 검산 */
    function cEssay() {
      var label = "② 서답형 40%·총점 100·부분점수";
      var subj = h.subject || "";
      var isEssaySubj = !!(E.getSubject(subj) && E.getSubject(subj).essay);
      var fails = [], unknowns = [], partialTxt = "채점기준표 없음";
      var essayLocs = [];
      var specSumLoc = spec ? locFromDoc(spec.doc, "문항정보표", /합계|계/, { tableName: "문항정보표" }) : null;
      var specEssayIt = spec ? (spec.specItems || items).filter(function (x) { return x.type === "essay"; })[0] : null;
      var specEssayLoc = specEssayIt ? specRowLoc(specEssayIt) : null;
      var paperSumLoc = paper ? locFromDoc(paper.doc, "시험지", /총\s*\(?\s*\d+\s*\)?\s*문항/, { order: "p", where: "요약줄" }) : null;
      var total = NaN, essayPts = NaN, essayCnt = 0, ratio = NaN, totalNote = "", pSum = NaN, subCnt = 0;
      if (spec) {
        total = isFinite(spec.specTotalRow) ? spec.specTotalRow : sum;
        essayPts = items.filter(function (it) { return it.type === "essay"; }).reduce(function (a, it) { return a + it.p; }, 0);
        essayCnt = items.filter(function (it) { return it.type === "essay"; }).length;
        if (items.length === 0) unknowns.push("문항을 찾지 못함");
        if (total !== 100) { fails.push("총점 " + trimNum(total) + "점 (100점 아님)"); essayLocs.push(specSumLoc); }
        if (isFinite(spec.ratioSum) && spec.ratioCnt && Math.abs(spec.ratioSum - 100) > 0.01) { fails.push("문항정보표 비율(%) 합 " + trimNum(spec.ratioSum) + "% (100% 아님)"); essayLocs.push(specEssayLoc || specSumLoc); }
        if (isFinite(total) && total > 0) ratio = Math.round(essayPts / total * 1000) / 10;
        if (isEssaySubj && isFinite(ratio) && ratio < 40 - 0.01) { fails.push("서답형 " + trimNum(ratio) + "% (기준 40% 이상)"); essayLocs.push(specEssayLoc || specSumLoc); }
      } else {
        // 문항정보표 없음 → 시험지 본문(서답형 문항·배점)과 채점기준표·답안지로 검산
        unknowns.push("문항정보표 없음 — 난이도·역배점·비율 합은 문항정보표가 있어야 확인");
        if (paper) {
          var eqs = (paper.questions || []).filter(function (q) { return q.kind === "essay"; });
          essayCnt = eqs.length;
          essayPts = eqs.reduce(function (a, q) { return a + (isFinite(q.points) ? q.points : 0); }, 0);
          pSum = isFinite(paper.paperTotal) ? paper.paperTotal : NaN;
          var decTotal = paper.header && isFinite(paper.header.declaredTotal) ? paper.header.declaredTotal : NaN;
          total = isFinite(decTotal) ? decTotal : (isFinite(pSum) && pSum > 0 ? pSum : NaN);
          if (!isFinite(total) && rubric) total = (rubric.essayItems || []).reduce(function (a, x) { return a + x.pts; }, 0) + (rubric.choiceItems || []).reduce(function (a, x) { return a + x.pts; }, 0) || NaN;
          if (!isFinite(total) && answer && isFinite(answer.answerTotal)) total = answer.answerTotal;
          if (isFinite(pSum) && isFinite(decTotal) && Math.abs(pSum - decTotal) > 0.01) {
            totalNote = " (문항 배점 합 " + trimNum(pSum) + "점 — 표기 총점과 불일치, ① 참고)";
            unknowns.push("시험지 문항 배점 합 " + trimNum(pSum) + "점 ↔ 표기 총점 " + trimNum(decTotal) + "점");
          }
        } else if (rubric) {
          var rAll = (rubric.essayItems || []).reduce(function (a, x) { return a + x.pts; }, 0) + (rubric.choiceItems || []).reduce(function (a, x) { return a + x.pts; }, 0);
          var rEs = (rubric.essayItems || []).reduce(function (a, x) { return a + x.pts; }, 0);
          total = rAll || NaN; essayPts = rEs;
          var rQs = uniq((rubric.essayItems || []).map(function (x) { return String(x.q || ""); }).filter(Boolean));
          essayCnt = rQs.length || (rubric.essayItems || []).length;
        } else if (answer) {
          total = answer.answerTotal; essayPts = answer.answerTotal; essayCnt = (answer.majors || []).length;
        } else {
          unknowns.push("서답형 배점을 계산할 문서가 없음");
        }
        if (isFinite(total) && total > 0) {
          ratio = Math.round(essayPts / total * 1000) / 10;
          if (Math.abs(total - 100) > 0.01) { fails.push("총점 " + trimNum(total) + "점 (100점 아님)"); essayLocs.push(paperSumLoc || (rubric && rubric.essayItems && rubric.essayItems[0] ? rubricRowLoc(rubric.essayItems[0]) : null)); }
          if (isEssaySubj && ratio < 40 - 0.01) { fails.push("서답형 " + trimNum(ratio) + "% (기준 40% 이상)"); essayLocs.push(paperSumLoc); }
        } else unknowns.push("총점을 찾지 못함");
        if (paper && !essayCnt && isFinite(pSum) && pSum > 0) {
          essayPts = 0; ratio = 0;
          if (isEssaySubj) { fails.push("서답형 문항을 찾지 못함(서답형 0점)"); essayLocs.push(paperSumLoc); }
        }
      }
      // 가지문제(소문항) 수 — 대문항 수(essayCnt)와 구분: 시험지 소문항 → 채점기준표 소문항 → 답안지 소문항 순으로 보완
      if (paper) (paper.questions || []).forEach(function (q) { if (q.kind === "essay" && q.subs && q.subs.length) subCnt += q.subs.length; });
      if (!subCnt && rubric) subCnt = (rubric.essayItems || []).length;
      if (!subCnt && answer) subCnt = (answer.subs || []).length || (answer.majors || []).reduce(function (a, m) { return a + (m.subCount || 0); }, 0);
      // 부분점수 기준
      if (rubric) {
        var es = rubric.essayItems || [];
        if (!es.length) unknowns.push("채점기준표에서 서답형 문항을 찾지 못함");
        else if (rubric.partMissing.length) { fails.push("부분점수 기준 없음: " + rubric.partMissing.join(", ") + " ★감사확인대상"); (rubric.partMissingLocs || []).forEach(function (l) { essayLocs.push(l); }); }
        partialTxt = es.length ? "부분점수 기준 가지문제 " + es.length + "개 " + (rubric.partMissing.length ? "누락 " + rubric.partMissing.length + "건" : "모두 명시") : "채점기준표 서답형 항목 없음";
      } else unknowns.push("채점기준표 없음");
      var subTxt = subCnt > 0 ? "(가지문제 " + subCnt + "개)" : "";
      var val = "서답형 " + essayCnt + "문항" + subTxt + " " + trimNum(essayPts) + "점 / " + trimNum(total) + "점 = " + (isFinite(ratio) ? trimNum(ratio) + "%" : "?") + (isEssaySubj ? " (기준 40% 이상)" : " (교과협의회 결정 교과)") + " · 총점 " + trimNum(total) + "점" + totalNote + " · " + partialTxt;
      if (fails.length) return mkCheck("e_essay", label, "fail", val, fails.join(" · "),
        { short: "서답형 40% 이상·총점 100점·부분점수 기준을 갖춰 주세요.", tag: fails[0].length > 26 ? fails[0].slice(0, 26) + "…" : fails[0], locations: essayLocs, guide: "고사 원안에서 " + fails.join(", ") + "입니다. 국어·수학·영어·사회(역사 포함)·과학은 지필 만점의 40% 이상을 서답형(서·논술형)으로 출제하고, 총점은 100점, 채점기준표에는 단계별 부분점수 기준을 명시해야 합니다(★감사확인대상).", source: "시행지침 2.평가방법 나.1) · 노션 고사원안 검토 확인사항" });
      if (unknowns.length) return mkCheck("e_essay", label, "check", val, unknowns.join(" · "),
        { short: !spec ? "문항정보표를 올리면 난이도·비율까지 확인합니다 (서답형 비중은 시험지 기준 계산)." : "서답형·총점·부분점수 기준을 직접 확인해 주세요.", tag: !spec ? "문항정보표 없음" : "확인 필요", locations: essayLocs, guide: "확인하지 못한 항목: " + unknowns.join(", "), source: "시행지침 2.평가방법 나.1)" });
      return mkCheck("e_essay", label, "pass", val, "서답형 배점이 기준(40% 이상)을 충족하고 총점 100점·부분점수 기준이 모두 명시되어 있습니다.",
        { source: "시행지침 2.평가방법 나.1) · 노션 고사원안 검토 확인사항" });
    }

    /* ③ 난이도 3:5:2 */
    function cDifficulty() {
      var label = "③ 난이도 비율 3:5:2";
      if (!isFinite(diff.easy) || !isFinite(diff.normal) || !isFinite(diff.hard)) return mkCheck("e_diff", label, "check", "난이도 정보 없음", "문항정보표에서 문항별 난이도·배점을 찾지 못했습니다.",
        { short: "문항정보표의 난이도·배점 열을 직접 확인해 주세요.", tag: "난이도 확인 필요", guide: "문항정보표(이원목적분류표)에서 난이도·배점 열을 찾지 못했습니다. 값 직접 확인·수정에서 난이도 비율과 배점별 문항 수를 넣어 주세요.", source: "노션 고사원안 검토 확인사항 (3:5:2)" });
      var tol = 5, ok = Math.abs(diff.easy - 30) <= tol && Math.abs(diff.normal - 50) <= tol && Math.abs(diff.hard - 20) <= tol;
      var val = "쉬움 " + trimNum(diff.easy) + "% · 보통 " + trimNum(diff.normal) + "% · 어려움 " + trimNum(diff.hard) + "% (배점 합 " + trimNum(sum) + "점 기준, 기준 30·50·20% ±" + tol + "%p)";
      if (ok) return mkCheck("e_diff", label, "pass", val, "난이도 비율이 3:5:2(±5%p)에 맞습니다.", { source: "노션 고사원안 검토 확인사항 (3:5:2)" });
      var dv = [];
      if (Math.abs(diff.easy - 30) > tol) dv.push("쉬움 " + trimNum(diff.easy) + "%(기준 30±5)");
      if (Math.abs(diff.normal - 50) > tol) dv.push("보통 " + trimNum(diff.normal) + "%(기준 50±5)");
      if (Math.abs(diff.hard - 20) > tol) dv.push("어려움 " + trimNum(diff.hard) + "%(기준 20±5)");
      var diffLocs = [];
      if (Math.abs(diff.easy - 30) > tol) { var itE = items.filter(function (x) { return x.lvl === "e"; })[0]; if (itE) diffLocs.push(specRowLoc(itE)); }
      if (Math.abs(diff.normal - 50) > tol) { var itN = items.filter(function (x) { return x.lvl === "n"; })[0]; if (itN) diffLocs.push(specRowLoc(itN)); }
      if (Math.abs(diff.hard - 20) > tol) { var itH = items.filter(function (x) { return x.lvl === "h"; })[0]; if (itH) diffLocs.push(specRowLoc(itH)); }
      return mkCheck("e_diff", label, "fail", val, "기준(30·50·20%)에서 벗어남 — " + dv.join(", "),
        { short: "난이도 비율을 쉬움:보통:어려움 = 3:5:2로 조정해 주세요.", tag: "난이도 " + trimNum(diff.easy) + ":" + trimNum(diff.normal) + ":" + trimNum(diff.hard), locations: diffLocs, guide: "문항정보표의 난이도 비율이 쉬움 " + trimNum(diff.easy) + "%, 보통 " + trimNum(diff.normal) + "%, 어려움 " + trimNum(diff.hard) + "%입니다. 쉬움:보통:어려움 = 3:5:2(30·50·20%, ±5%p, 배점 합 기준)에 맞도록 조정해 주세요.", source: "노션 고사원안 검토 확인사항 (3:5:2)" });
    }

    /* ④ 역배점 금지 (세부 규칙) */
    function cReverse() {
      var label = "④ 역배점 금지 (배점별 난이도)";
      if (!byPoint.length) return mkCheck("e_rev", label, "check", "배점별 난이도 없음", "문항정보표의 배점별 난이도를 읽지 못했습니다.",
        { short: "배점별 난이도를 직접 확인해 주세요.", tag: "역배점 확인 필요", guide: "배점별 난이도가 없어 역배점을 확인하지 못했습니다. 값 직접 확인·수정에서 배점별 문항 수를 입력해 주세요.", source: "노션 고사원안 검토 확인사항 (역배점 금지)" });
      var errors = [], warns = [];
      var pts = byPoint.map(function (r) { return r.p; });
      var minP = Math.min.apply(null, pts), maxP = Math.max.apply(null, pts);
      function tot(level) { var s = 0, c = 0; byPoint.forEach(function (r) { s += r.p * r[level]; c += r[level]; }); return c ? s / c : null; }
      var mE = tot("e"), mN = tot("n"), mH = tot("h");
      if (mE != null && mN != null && mE > mN + 1e-9) errors.push("쉬움 평균 배점 " + trimNum(mE) + "점 > 보통 " + trimNum(mN) + "점");
      if (mN != null && mH != null && mN > mH + 1e-9) errors.push("보통 평균 배점 " + trimNum(mN) + "점 > 어려움 " + trimNum(mH) + "점");
      byPoint.forEach(function (r) {
        if (r.p === minP && r.h > 0 && pts.length > 1) errors.push("최저 배점 " + trimNum(minP) + "점 문항이 어려움에 " + r.h + "개 배치");
        if ((r.p === 4 || r.p === 5) && r.e > 0) warns.push(trimNum(r.p) + "점 문항이 쉬움에 " + r.e + "개 배치 (4·5점은 어려움·보통 권장)");
      });
      byPoint.forEach(function (a) { byPoint.forEach(function (b) { if (a.p < b.p && a.h > 0 && b.e > 0) errors.push(trimNum(a.p) + "점(어려움) ↔ " + trimNum(b.p) + "점(쉬움) 역배점"); }); });
      errors = uniq(errors); warns = uniq(warns);
      var revLocs = [];
      var itemsLive = !(set.override && set.override.byPoint && set.override.byPoint.length);
      if (itemsLive) {
        byPoint.forEach(function (r) {
          if (r.p === minP && r.h > 0 && pts.length > 1) { var it1 = items.filter(function (x) { return x.p === r.p && x.lvl === "h"; })[0]; if (it1) revLocs.push(specRowLoc(it1)); }
          if ((r.p === 4 || r.p === 5) && r.e > 0) { var it2 = items.filter(function (x) { return x.p === r.p && x.lvl === "e"; })[0]; if (it2) revLocs.push(specRowLoc(it2)); }
        });
        byPoint.forEach(function (a) { byPoint.forEach(function (b) { if (a.p < b.p && a.h > 0 && b.e > 0) { var it3 = items.filter(function (x) { return x.p === a.p && x.lvl === "h"; })[0]; var it4 = items.filter(function (x) { return x.p === b.p && x.lvl === "e"; })[0]; if (it3) revLocs.push(specRowLoc(it3)); if (it4) revLocs.push(specRowLoc(it4)); } }); });
        (function () { var sE = 0, cE = 0, sN = 0, cN = 0, sH = 0, cH = 0; items.forEach(function (x) { if (x.lvl === "e") { sE += x.p; cE++; } else if (x.lvl === "n") { sN += x.p; cN++; } else { sH += x.p; cH++; } });
          if (cE && cN && sE / cE > sN / cN + 1e-9) { var q1 = items.filter(function (x) { return x.lvl === "e"; })[0]; if (q1) revLocs.push(specRowLoc(q1)); }
          if (cN && cH && sN / cN > sH / cH + 1e-9) { var q2 = items.filter(function (x) { return x.lvl === "n"; })[0]; if (q2) revLocs.push(specRowLoc(q2)); }
        })();
      }
      var avgTxt = "쉬움 " + (mE != null ? trimNum(mE) + "점" : "–") + " · 보통 " + (mN != null ? trimNum(mN) + "점" : "–") + " · 어려움 " + (mH != null ? trimNum(mH) + "점" : "–") + " (평균 배점, " + trimNum(minP) + "~" + trimNum(maxP) + "점)";
      if (errors.length) return mkCheck("e_rev", label, "fail", avgTxt, "역배점 확인: " + errors.join(" / "),
        { short: "높은 배점=어려움, 중간=보통, 낮은 배점=쉬움 원칙으로 배치해 주세요.", tag: "역배점: " + errors[0], locations: revLocs, guide: "역배점이 확인되었습니다 — " + errors.join(" / ") + ". 높은 배점(5점·4점)은 어려움·보통에, 최저 배점(2점·3점 등)은 쉬움·보통에 배치하고, 최저 배점 문항을 어려움에 넣지 않습니다.", source: "노션 고사원안 검토 확인사항 (역배점 금지)" });
      if (warns.length) return mkCheck("e_rev", label, "check", avgTxt, "역배점은 없지만 경고: " + warns.join(" / "),
        { short: warns[0], tag: warns[0].slice(0, 24), locations: revLocs, guide: "역배점(낮은 배점=어려움)은 없으나 " + warns.join(", ") + ". 4·5점 문항은 어려움 또는 보통에 배치하는 것이 원칙입니다(쉬움 배치는 경고).", source: "노션 고사원안 검토 확인사항 (역배점 금지)" });
      return mkCheck("e_rev", label, "pass", avgTxt, "높은 배점일수록 어려움에 배치되었고 최저 배점이 어려움에 들어가지 않았습니다. 역배점이 없습니다.",
        { source: "노션 고사원안 검토 확인사항 (역배점 금지)" });
    }

    /* ⑤ 문항 번호·보기 번호 */
    function cNumbering() {
      var label = "⑤ 문항·보기 번호 순서·누락·중복";
      if (!paper && !spec) return mkCheck("e_num", label, "check", "시험지·문항정보표 없음", "시험지와 문항정보표가 없어 문항·보기 번호를 확인할 수 없습니다.",
        { short: "시험지와 문항정보표를 올려 주세요.", tag: "번호 확인 필요", guide: "시험지와 문항정보표를 함께 올리면 문항 번호·보기 번호(①~⑤)의 순서·누락·중복을 확인합니다.", source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
      var issues = [], unknown = [], notes = [];
      function fmtRange(arr) {
        var out = [], i = 0;
        while (i < arr.length) { var a = arr[i], b = a; while (i + 1 < arr.length && arr[i + 1] === b + 1) { i++; b = arr[i]; } out.push(a === b ? String(a) : a + "~" + b); i++; }
        return out.join("·");
      }
      if (spec) {
        var nos = items.map(function (it) { return it.no; });
        if (!nos.length) unknown.push("문항정보표 문항번호 없음");
        else {
          var uniqN = uniq(nos);
          if (uniqN.length !== nos.length) issues.push("문항정보표 문항번호 중복");
          for (var i = 1; i <= Math.max.apply(null, nos); i++) if (nos.indexOf(i) < 0) issues.push("문항정보표 문항번호 " + i + " 누락");
        }
      }
      var choiceN = 0, essayN = 0, subN = 0, subTotal = 0, pnos = [];
      if (paper) {
        pnos = paper.questions.map(function (q) { return q.no; });
        if (!pnos.length) unknown.push("시험지에서 문항 번호를 찾지 못함");
        for (var j = 1; j <= Math.max.apply(null, pnos.concat([0])); j++) if (pnos.indexOf(j) < 0) issues.push("시험지 문항번호 " + j + " 누락");
        var dupP = pnos.filter(function (v, i2, a) { return a.indexOf(v) !== i2; });
        if (dupP.length) issues.push("시험지 문항번호 중복: " + uniq(dupP).join(", "));
        // 시험지 요약줄의 문항 수와 실제 문항 수 대조 (예: "총 (8)문항" ↔ 실제 5문항)
        if (paper.header && isFinite(paper.header.declaredCount) && pnos.length && paper.header.declaredCount !== pnos.length) {
          var miss = [];
          var pmax = Math.max.apply(null, pnos);
          for (var d = pmax + 1; d <= Math.max(paper.header.declaredCount, pmax); d++) miss.push(d);
          for (var d2 = 1; d2 <= paper.header.declaredCount; d2++) if (pnos.indexOf(d2) < 0 && miss.indexOf(d2) < 0) miss.push(d2);
          miss.sort(function (a, b) { return a - b; });
          issues.push("시험지 표기 " + paper.header.declaredCount + "문항 ↔ 실제 " + pnos.length + "문항" + (miss.length ? " (문항 " + fmtRange(miss) + " 없음)" : ""));
        }
        paper.questions.forEach(function (q) {
          if (q.kind === "choice") {
            choiceN++;
            var ord = q.choiceOrder || [];
            if (q.choices.length) {
              var expect = [0, 1, 2, 3, 4];
              var seqOk = ord.length === 5 && ord.every(function (v, k) { return v === expect[k]; });
              if (!seqOk) issues.push(q.no + "번 보기 번호 순서/누락/중복(" + ord.map(function (k) { return CHOICE_MARKS[k]; }).join("") + ")");
            }
          } else if (q.kind === "essay") {
            essayN++;
            var sl = q.subs.map(function (s) { return s.no; });
            if (q.subs.length) {
              subN++;
              subTotal += q.subs.length;
              for (var k2 = 1; k2 <= Math.max.apply(null, sl) % 100; k2++) if (sl.indexOf(q.no * 100 + k2) < 0) issues.push(q.no + "번 소문항 " + q.no + "-" + k2 + " 누락");
              var subLabels = q.subs.map(function (s) { return s.label; });
              var dupSub = subLabels.filter(function (v, i4, a) { return a.indexOf(v) !== i4; });
              if (dupSub.length) issues.push(q.no + "번 소문항 번호 중복: " + uniq(dupSub).join(", "));
              q.subs.forEach(function (s5) { if (String(s5.label).split("-")[0] !== String(q.no)) issues.push(q.no + "번 소문항 번호 " + s5.label + " — 대문항 번호와 불일치"); });
            }
          }
        });
      } else unknown.push("시험지 없음");
      if (spec && paper) {
        var sNos = items.map(function (it) { return it.no; }).join(",");
        var pNos = pnos.join(",");
        if (sNos && pNos && sNos !== pNos) issues.push("시험지 문항번호(" + pNos + ") ↔ 문항정보표(" + sNos + ") 불일치");
      }
      // 채점기준표 문항번호 ↔ 시험지
      if (rubric) {
        var rqAll = [];
        (rubric.essayItems || []).forEach(function (x) { if (x.q && rqAll.indexOf(String(x.q)) < 0) rqAll.push(String(x.q)); });
        (rubric.choiceItems || []).forEach(function (x) { if (String(x.no) && rqAll.indexOf(String(x.no)) < 0) rqAll.push(String(x.no)); });
        var rq = rqAll.map(Number).sort(function (a, b) { return a - b; }).map(String);
        if (paper && pnos.length && rq.length) {
          var pn = uniq(pnos).sort(function (a, b) { return a - b; }).map(String);
          if (rq.join(",") !== pn.join(",")) issues.push("채점기준표 문항번호(" + rq.join(",") + ") ↔ 시험지 문항번호(" + pn.join(",") + ") 불일치");
        }
      }
      // 답안지 ↔ 시험지 — 대문항 번호를 먼저 대조하고, 서답형 답안지의 묶음 표기는 메모로만 알린다
      if (answer && paper) {
        var ansSubs = (answer.subs || []);
        var ansMajorNos = uniq((answer.majors || []).map(function (m) { return m.no; }).concat(ansSubs.map(function (s) { return s.q; })).filter(function (n) { return n > 0; }));
        var pEssayNos = paper.questions.filter(function (q) { return q.kind === "essay"; }).map(function (q) { return q.no; });
        if (ansMajorNos.length && pnos.length) {
          var ansMiss = pEssayNos.filter(function (n) { return ansMajorNos.indexOf(n) < 0; });
          var ansExtra = ansMajorNos.filter(function (n) { return pnos.indexOf(n) < 0; });
          if (ansMiss.length || ansExtra.length) {
            issues.push("답안지 문항번호 ↔ 시험지 문항번호 불일치" + (ansMiss.length ? " — 답안지에 " + ansMiss.join("·") + "번 없음" : "") + (ansExtra.length ? " — 시험지에 없는 " + ansExtra.join("·") + "번" : ""));
          }
        }
        var ansSubsPaper = {}, ansBad = 0;
        paper.questions.forEach(function (q) { if (q.kind === "essay") ansSubsPaper[q.no] = q.subs || []; });
        var ansGrouped = [];
        var ansBadLabels = ansSubs.filter(function (s) { return !/^(\d{1,2})-(\d{1,2})$/.test(String(s.label || "")); });
        ansBad = ansBadLabels.length;
        var ansDup = ansSubs.filter(function (s, i6, a) { return s.label && a.findIndex(function (x) { return x.label === s.label; }) !== i6; });
        var ansCorrupt = ansBad || ansDup.length;
        if (!ansCorrupt) {
          ansSubs.forEach(function (s) {
            var mm = String(s.label || "").match(/^(\d{1,2})-(\d{1,2})$/);
            var qn = parseInt(mm[1], 10), sn = parseInt(mm[2], 10);
            var exp = ansSubsPaper[qn];
            if (!exp) { issues.push("답안지 소문항 " + s.label + " — 시험지에 " + qn + "번이 없음"); return; }
            if (exp.length) {
              var maxSn = Math.max.apply(null, exp.map(function (x) { return parseInt(String(x.label).split("-")[1], 10) || 0; }));
              if (sn > maxSn) issues.push("답안지 소문항 " + s.label + " — 시험지 " + qn + "번 소문항은 " + qn + "-1~" + qn + "-" + maxSn);
            } else if (sn > 1) {
              issues.push("답안지 소문항 " + s.label + " — 시험지 " + qn + "번은 소문항 없음");
            }
          });
          Object.keys(ansSubsPaper).forEach(function (k) {
            var exp2 = ansSubsPaper[k];
            var cnt = ansSubs.filter(function (s) { return s.q === Number(k); }).length;
            if (exp2.length > 1 && cnt > 0 && cnt < exp2.length) ansGrouped.push(k + "번(답안지 " + cnt + "칸 ↔ 시험지 소문항 " + exp2.length + "개)");
          });
          if (ansGrouped.length) notes.push("답안지가 소문항을 묶어 표기: " + ansGrouped.join(" · "));
        } else {
          unknown.push("답안지 소문항 번호 판독 불안정(답안지 " + ansSubs.length + "칸 ↔ 시험지 소문항 " + subTotal + "개) — 답안지 표 구조를 직접 확인해 주세요");
        }
        var blankUn = (answer.answerBlanks || []).filter(function (n) { return pnos.indexOf(n) < 0; });
        if (blankUn.length) notes.push("답안지 빈 문항 칸 " + blankUn.join("·") + " (시험지에 없음)");
      }
      /* 이슈 문구에서 문항·소문항·답안지 칸을 읽어 위치 정보를 붙입니다 */
      var numLocs = [];
      function qByNo(no) { var qq = paper ? (paper.questions || []) : []; for (var z = 0; z < qq.length; z++) if (qq[z].no === no) return qq[z]; return null; }
      function qBySubLabel(lb) {
        var mm = String(lb).match(/^(\d{1,2})-(\d{1,2})$/); if (!mm) return null;
        var qs2 = qByNo(parseInt(mm[1], 10)); if (!qs2) return null;
        var sb2 = (qs2.subs || []).filter(function (x) { return x.label === lb; })[0];
        return sb2 ? { q: qs2, sub: sb2 } : null;
      }
      uniq(issues.concat(unknown)).forEach(function (msg) {
        var m;
        if ((m = msg.match(/^(\d{1,2})-(\d{1,2})번 /))) { var hs = qBySubLabel(m[1] + "-" + m[2]); if (hs) numLocs.push(qLoc("시험지", hs.q, hs.sub)); return; }
        if ((m = msg.match(/^(\d{1,2})번 /))) { var q1 = qByNo(parseInt(m[1], 10)); if (q1) numLocs.push(qLoc("시험지", q1)); return; }
        if ((m = msg.match(/소문항 (\d{1,2}-\d{1,2})/))) { var hs2 = qBySubLabel(m[1]); if (hs2) { numLocs.push(qLoc("시험지", hs2.q, hs2.sub)); return; } var as = ((answer && answer.subs) || []).filter(function (x) { return x.label === m[1]; })[0]; if (as) { numLocs.push(answerSubLoc(as)); return; } }
        if (/^시험지 표기 \d+문항/.test(msg) || /^시험지 문항번호 \d+ 누락/.test(msg)) { numLocs.push(locFromDoc(paper.doc, "시험지", /총\s*\(?\s*\d+\s*\)?\s*문항/, { order: "p", where: "요약줄" })); return; }
        if (/^시험지 문항번호 중복/.test(msg)) { var dm = msg.match(/중복: (\d+)/); var dq = dm ? qByNo(parseInt(dm[1], 10)) : null; if (dq) numLocs.push(qLoc("시험지", dq)); return; }
        if (/^시험지 문항번호\(/.test(msg)) { if (paper && paper.questions && paper.questions[0]) numLocs.push(qLoc("시험지", paper.questions[0])); if (items[0]) numLocs.push(specRowLoc(items[0])); return; }
        if (/^채점기준표 문항번호/.test(msg)) { var ri2 = rubric && rubric.essayItems && rubric.essayItems[0]; numLocs.push(ri2 ? rubricRowLoc(ri2) : locFromDoc(rubric.doc, "채점기준표", /문항|배점/, { tableName: "채점표" })); return; }
        if (/^답안지 빈 문항 칸/.test(msg)) {
          var mm2 = msg.match(/칸 ([\d·]+)/); var firstB = mm2 ? parseInt(mm2[1].split("·")[0], 10) : NaN;
          var br = ((answer && answer.answerBlankRows) || []).filter(function (x) { return x.no === firstB; })[0];
          if (br) numLocs.push(mkLoc("답안지", br.pageText, "답안지 " + ((br.row || 0) + 1) + "행 (" + br.no + "번 빈 칸)", br.rawRow));
          return;
        }
        if (/^답안지 소문항 번호 판독/.test(msg)) { if (answer && answer.subs && answer.subs[0]) numLocs.push(answerSubLoc(answer.subs[0])); else numLocs.push(locFromDoc(answer.doc, "답안지", /서답형|답안지/, { order: "p", where: "머리말" })); return; }
        if (/^답안지 문항번호/.test(msg) || /^답안지 소문항/.test(msg)) { if (answer && answer.subs && answer.subs[0]) numLocs.push(answerSubLoc(answer.subs[0])); return; }
        if (/^문항정보표 문항번호/.test(msg)) { if (items[0]) numLocs.push(specRowLoc(items[0])); return; }
      });
      var val = "문항 " + (items.length ? items[0].no + "~" + items[items.length - 1].no : (paper ? (pnos.length ? Math.min.apply(null, pnos) + "~" + Math.max.apply(null, pnos) + "(" + pnos.length + "문항)" : "?") : "?")) + " · 선택형 보기 " + choiceN + "문항 · 서답형 " + essayN + "문항(소문항 " + subTotal + "개)";
      if (issues.length) return mkCheck("e_num", label, "fail", val, issues.join(" · ") + (notes.length ? " · " + notes.join(" · ") : ""),
        { short: "문항·보기 번호의 순서·누락·중복을 고쳐 주세요.", tag: issues[0], locations: numLocs, guide: "문항·보기 번호 점검에서 " + issues.join(", ") + "입니다. 문항 번호는 1번부터 빠짐없이, 선택형 보기는 ①~⑤ 순서대로 누락·중복 없이 배열해 주세요.", source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
      if (unknown.length) return mkCheck("e_num", label, "check", val, unknown.join(" · ") + (notes.length ? " · " + notes.join(" · ") : ""),
        { short: "문항·보기 번호를 직접 확인해 주세요.", tag: "번호 확인 필요", locations: numLocs, guide: "확인하지 못한 항목: " + unknown.join(", "), source: "노션 고사원안 검토 확인사항" });
      var numTail = (choiceN === 0 && essayN > 0 ? " 선택형 문항이 없어 보기 번호(①~⑤) 규칙은 적용하지 않습니다(서답형 전용)." : "") + (notes.length ? " " + notes.join(" · ") : "");
      return mkCheck("e_num", label, "pass", val, "문항 번호가 1번부터 연번이고" + (choiceN ? " 선택형 보기는 ①~⑤ 순서대로 누락·중복 없이 배열되었습니다." : " 서답형 소문항 번호도 빠짐없이 연번입니다.") + numTail,
        { source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
    }

    /* ⑥ 발문·답지 규칙 */
    function cWording() {
      var label = "⑥ 발문·답지 규칙";
      if (!paper) return mkCheck("e_wording", label, "check", "시험지 없음", "시험지(고사원안)가 없어 발문과 답지를 점검할 수 없습니다.",
        { short: "시험지를 올려 주세요.", tag: "시험지 없음", guide: "시험지(고사원안) .hwpx를 올리면 발문 끝맺음·부정형 비율·보기·다음 중·답지 규칙을 점검합니다.", source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
      var qs = paper.questions;
      if (!qs.length) return mkCheck("e_wording", label, "check", "문항을 찾지 못함", "시험지에서 문항(발문·보기)을 찾지 못했습니다.",
        { short: "시험지 형식을 직접 확인해 주세요.", tag: "발문 확인 필요", guide: "시험지에서 문항을 찾지 못했습니다. 문항 번호('1.', '[서답형1]') 형식을 확인해 주세요.", source: "노션 고사원안 검토 확인사항" });
      var errors = [], warns = [], stats = { neg: 0, negBold: 0, ending: 0, nextJung: 0, sameHead: 0, lenOrder: 0, choiceN: 0, ox: 0 };
      var negQs = [];
      var negRe = /(옳지\s*않은|옳지\s*못한|않은\s*(것|학생|설명|경우|사례|내용|것은)|아닌\s*(것|학생|설명|경우|사례|내용)|틀린\s*(것|학생|설명|경우|사례|내용)|없는\s*(것|학생|설명|경우|사례|내용)|잘못된\s*(것|설명|경우|사례)|못한\s*(것|학생)|아니다)/;
      /* O/X 표시형 서답형(예: "옳은 것은 ○, 틀린 것은 X로 표시하시오.")은 소문항이 발문이 아니라 진술문이라
         발문 끝맺음·부정형 질문 비율 규칙을 적용하지 않는다. */
      function isOxInstruction(s) {
        var t = flat(s);
        if (!t) return false;
        var mark = /(?:표시|기입|기록|기재|체크|쓰시오|쓰라|작성|하여라|하시오)/.test(t) && /(?:○|◯|O|○|×|X)\s*(?:로|를|으로|에는|에|은|는|이)?\s*(?:표시|기입|기록|기재|체크|쓰시오|쓰라|작성|하여라|하시오)/i.test(t);
        var pair = /(?:옳은|바른|맞는|옳으면|맞으면)\s*(?:것|설명|진술|문장|보기|내용|경우)?[^.]{0,12}(?:○|◯|O)/i.test(t) || /(?:틀린|옳지\s*않은|그른|잘못된|틀리면|옳지\s*않으면)\s*(?:것|설명|진술|문장|보기|내용|경우)?[^.]{0,12}(?:×|X)/i.test(t);
        return mark && pair;
      }
      var boldAll = (paper.boldTexts || []).join(" ");
      qs.forEach(function (q) {
        var stem = q.stem || "";
        var oxInstr = q.kind === "essay" && isOxInstruction(stem);
        if (oxInstr) stats.ox++;
        // 부정형 (서답형은 소문항 발문까지 합쳐서 판단 — O/X 표시형 진술문은 제외)
        var stemAll = stem + (q.kind === "essay" && q.subs && q.subs.length ? " " + q.subs.map(function (sb) { return sb.stem || ""; }).join(" ") : "");
        var neg = !oxInstr && negRe.test(stemAll);
        if (neg) { stats.neg++; negQs.push(q); var nw = stemAll.match(negRe); if (nw && boldAll && nw.some(function (w) { return stemAll.indexOf(w) >= 0 && boldAll.indexOf(w) >= 0; })) stats.negBold++; }
        // 발문 끝맺음
        if (q.kind === "choice") {
          var stemEnd = stem.replace(/\s*\([^()]*\)\s*$/, "").trim();
          if (!/[?？]\s*$/.test(stemEnd)) { errors.push(q.no + "번 선택형 발문이 의문형(~은?/~는?)으로 끝나지 않음"); stats.ending++; }
          if (/하시오|쓰시오|구하시오/.test(stem)) { errors.push(q.no + "번 선택형 발문에 서답형 어미(~하시오) 사용"); stats.ending++; }
        } else if (q.kind === "essay") {
          var subs = q.subs.length ? q.subs : [{ label: String(q.no), stem: stem }];
          subs.forEach(function (sb) {
            var s = clean(sb.stem || "").replace(/\s*\([^()]*\)\s*$/, "").trim();
            if (!s) return;
            // O/X 표시형 소문항 중 발문(~시오)이 아닌 진술문은 발문 끝맺음 점검에서 제외
            if (oxInstr && !/시오\s*\.?\s*$/.test(s)) return;
            if (/고르시오\s*\.?\s*$/.test(s)) {
              // <보기>에서 고르시오 금지 — <보기> 없이 단답형으로 '고르시오'를 쓰는 것은 허용
              if (/보기/.test(stemAll) || /보기/.test(s)) { errors.push((sb.label || q.no) + "번 서답형에 '<보기>에서 고르시오' 어미 사용(보기 제시 후 서술형으로 출제)"); stats.ending++; }
            }
            else if (/[?？]\s*$/.test(s)) { errors.push((sb.label || q.no) + "번 서답형 발문이 의문형으로 끝남(~하시오./~구하시오.)"); stats.ending++; }
            else if (!/시오\s*\.?\s*$/.test(s)) { errors.push((sb.label || q.no) + "번 서답형 발문이 하오체(~하시오.)로 끝나지 않음"); stats.ending++; }
          });
        }
        // 간접자료 없는 '다음 중'
        if (/다음\s*중/.test(stem) && !q.hasMaterial && !/그림|표|대화|자료|제시문|다음은|아래|위\s*글/.test(stem)) { errors.push(q.no + "번: 간접자료 없이 '다음 중' 사용"); stats.nextJung++; }
        // 선택형 답지 규칙
        if (q.kind === "choice" && q.choices.length >= 4) {
          stats.choiceN++;
          // 앞머리 동일 단어
          var heads = {};
          q.choices.forEach(function (ch) {
            var m = clean(ch).match(/^([가-힣A-Za-z]{2,})/);
            if (!m) return;
            var w = m[1].replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만)$/, "");
            if (w.length < 1) w = m[1];
            heads[w] = (heads[w] || 0) + 1;
          });
          var maxH = 0, maxW = "";
          Object.keys(heads).forEach(function (k) { if (heads[k] > maxH) { maxH = heads[k]; maxW = k; } });
          if (maxH >= Math.ceil(q.choices.length * 0.8) && maxH >= 4) { warns.push(q.no + "번: 답지 앞머리 '" + maxW + "' 반복(" + maxH + "/" + q.choices.length + ")"); stats.sameHead++; }
          // 길이 오름차순
          var lens = q.choices.map(function (ch) { return clean(ch).replace(/\s/g, "").length; });
          var asc = lens.every(function (v, i) { return i === 0 || lens[i - 1] <= v; });
          if (!asc) { warns.push(q.no + "번: 답지 길이 오름차순 아님(" + lens.join("→") + ")"); stats.lenOrder++; }
          // <보기> 발문
          var full = stem + " " + q.choices.join(" ");
          if (/보기/.test(stem) && /[ㄱ-ㅎ]/.test(q.choices.join(""))) {
            var counts = q.choices.map(function (ch) { return (ch.match(/[ㄱㄴㄷㄹㅁㅂㅅ]/g) || []).length; });
            var fixed = counts.every(function (c) { return c === counts[0]; });
            var openWord = /있는\s*대로|모두\s*고른|모두\s*옳은/.test(stem);
            if (openWord && fixed) warns.push(q.no + "번: '있는 대로' 발문인데 보기 조합이 " + counts[0] + "개씩 고정");
            if (!openWord && !fixed) warns.push(q.no + "번: 개수 고정 발문인데 보기 조합 개수가 섞여 있음(" + counts.join(",") + ")");
          }
        }
      });
      var negRatio = qs.length ? Math.round(stats.neg / qs.length * 1000) / 10 : 0;
      if (negRatio > 20) errors.push("부정형 문항 " + stats.neg + "/" + qs.length + "개(" + trimNum(negRatio) + "%) — 20% 초과");
      if (stats.negBold) errors.push("부정형 어구를 굵게(bold) 강조한 문항 " + stats.negBold + "개");
      // 정답 번호 분포(선택형)
      var ansDist = "", ansWarn = [];
      if (spec) {
        var cItems = items.filter(function (it) { return it.type === "choice"; });
        if (cItems.length) {
          var cnt = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }, seq = [];
          cItems.forEach(function (it) {
            var ch = (it.answer.match(/[①②③④⑤]|^[1-5]$/) || [""])[0];
            var num = { "①": "1", "②": "2", "③": "3", "④": "4", "⑤": "5" }[ch] || ch;
            if (cnt[num] != null) { cnt[num]++; seq.push(num); }
          });
          ansDist = ["1", "2", "3", "4", "5"].map(function (k) { return CHOICE_MARKS[+k - 1] + cnt[k]; }).join("·");
          var mx = Math.max.apply(null, ["1", "2", "3", "4", "5"].map(function (k) { return cnt[k]; }));
          var minv = Math.min.apply(null, ["1", "2", "3", "4", "5"].map(function (k) { return cnt[k]; }));
          if (mx > Math.max(2, cItems.length * 0.5)) ansWarn.push("정답 번호 편중(" + ansDist + ")");
          var run = 1, maxRun = 1;
          for (var i = 1; i < seq.length; i++) { if (seq[i] === seq[i - 1]) { run++; if (run > maxRun) maxRun = run; } else run = 1; }
          if (maxRun >= 3) ansWarn.push("같은 정답 번호 " + maxRun + "회 연속");
        }
      }
      ansWarn.forEach(function (w) { warns.push(w); });
      var wLocs = [];
      function wqByNo(no) { for (var z = 0; z < qs.length; z++) if (qs[z].no === no) return qs[z]; return null; }
      function wqBySub(lb) {
        var mm = String(lb).match(/^(\d{1,2})-(\d{1,2})$/); if (!mm) return null;
        var qq = wqByNo(parseInt(mm[1], 10)); if (!qq) return null;
        var sb = (qq.subs || []).filter(function (x) { return x.label === lb; })[0];
        return sb ? { q: qq, sub: sb } : null;
      }
      errors.concat(warns).forEach(function (msg) {
        var m;
        if ((m = msg.match(/^(\d{1,2})-(\d{1,2})번 /))) { var hs = wqBySub(m[1] + "-" + m[2]); if (hs) wLocs.push(qLoc("시험지", hs.q, hs.sub)); return; }
        if ((m = msg.match(/^(\d{1,2})번[ :]/))) { var q1 = wqByNo(parseInt(m[1], 10)); if (q1) wLocs.push(qLoc("시험지", q1)); return; }
        if (/^부정형 문항|^부정형 어구/.test(msg) && negQs.length) { wLocs.push(qLoc("시험지", negQs[0])); return; }
        if (/^정답 번호 편중|^같은 정답 번호/.test(msg)) { var cit = items.filter(function (x) { return x.type === "choice"; })[0]; if (cit) wLocs.push(specRowLoc(cit)); return; }
      });
      var val = "부정형 " + stats.neg + "/" + qs.length + "(" + trimNum(negRatio) + "%)" + (stats.ox ? " · O/X 표시형 " + stats.ox + "문항" : "") + " · 발문 끝맺음 " + (stats.ending ? "오류 " + stats.ending + "건" : "정상") + " · 다음 중 " + stats.nextJung + "건 · 앞머리 반복 " + stats.sameHead + "문항 · 길이 비오름차순 " + stats.lenOrder + "문항" + (ansDist ? " · 정답 " + ansDist : "");
      if (errors.length) return mkCheck("e_wording", label, "fail", val, errors.concat(warns).join(" · "),
        { short: "발문 끝맺음·부정형 비율·'다음 중' 사용 규칙을 고쳐 주세요.", tag: errors[0].length > 26 ? errors[0].slice(0, 26) + "…" : errors[0], locations: wLocs, guide: "발문·답지 규칙에서 " + errors.join(" / ") + "입니다. 선택형은 '~은?/~는?', 서답형은 '~하시오./~값을 구하시오.'로 끝내고, 부정형 질문은 20% 이내로 두며(굵게 강조 지양), 간접자료 없이 '다음 중'을 쓰지 않습니다. 서답형은 '<보기>에서 고르시오.' 대신 보기를 제시한 뒤 서술하게 합니다.", source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
      if (warns.length) return mkCheck("e_wording", label, "check", val, "주의 표시: " + warns.join(" · "),
        { short: warns[0], tag: warns[0].slice(0, 26), locations: wLocs, guide: "발문·답지 규칙에서 오류는 없으나 확인이 필요한 항목이 있습니다 — " + warns.join(", ") + ". 답지 앞머리 반복·답지 길이 배열·정답 번호 분포를 확인해 주세요.", source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
      var wordTail = stats.ox ? " O/X 표시형 서답형 " + stats.ox + "문항은 소문항 진술문을 발문 끝맺음·부정형 비율 점검에서 제외했습니다(주요 발문은 ~표시하시오. 확인)." : "";
      return mkCheck("e_wording", label, "pass", val, "부정형 비율(20% 이내)·발문 끝맺음·'다음 중' 사용·답지 규칙을 모두 충족합니다." + wordTail,
        { source: "노션 고사원안 검토 확인사항 · 선택형·서답형 문항 규칙" });
    }

    /* ⑦ 틀리기 쉬운 표현·실명/상표 */
    var BRANDS = ["삼성", "LG", "현대자동차", "기아", "SK", "롯데", "쿠팡", "네이버", "카카오", "애플", "구글", "마이크로소프트", "조선일보", "중앙일보", "동아일보", "한겨레", "경향신문", "국민일보", "세계일보", "문화일보", "YTN", "KBS", "MBC", "SBS", "JTBC", "TV조선", "채널A", "연합뉴스"];
    function cExpr() {
      var label = "⑦ 틀리기 쉬운 표현·실명/상표";
      // 시험지(원안)가 없으면 다른 문서(채점기준표·답안지) 글만으로 「통과」를 내지 않는다 — 항상 확인 필요
      if (!paper) return mkCheck("e_expr", label, "check", "시험지 없음", "시험지(고사원안)가 없어 원안 본문의 표현·실명·상표를 점검할 수 없습니다.",
        { short: "시험지를 올려 주세요.", tag: "시험지 없음", guide: "시험지(고사원안) .hwpx를 올리면 틀리기 쉬운 표현·학생 실명·특정 상표/언론사 이름을 원안 본문에서 점검합니다.", source: "노션 고사원안 검토 확인사항 · 틀리기 쉬운 표현 사전" });
      var txt = (paper.doc && paper.doc.text) || "";
      var hits = [], unknown = [];
      EXPR_DICT.forEach(function (pair) {
        var re = new RegExp(pair[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"), "g");
        var n = (txt.match(re) || []).length;
        if (n) hits.push("'" + pair[0] + "' " + n + "회 → '" + pair[1] + "'");
      });
      var idWarn = [];
      BRANDS.forEach(function (b) { if (txt.indexOf(b) >= 0) idWarn.push("상표·회사·언론사명 '" + b + "'"); });
      var schools = uniq((txt.match(/[가-힣]{2,8}(?:초등학교|중학교|고등학교)/g) || []).filter(function (s) { return !/주례여자중학교|주례중학교/.test(s); }));
      schools.forEach(function (s) { idWarn.push("다른 학교명 '" + s + "'"); });
      // 학생 실명 의심: '학생 홍길동', '홍길동 학생' (A~D 등 기호 제외)
      var nameRe = /(?:학생|친구)\s+([가-힣]{2,3})(?![가-힣A-Za-z])|([가-힣]{2,3})\s+(?:학생|군|양)(?![가-힣A-Za-z])/g, mm;
      var stop = /^(여러|어떤|모든|다른|그런|이런|저런|우리|학생|친구|그들|이들|저들|들이|모두|각자|서로|함께|대해|관해|통해|위해|말한|쓴|쓰는|고른|옳은|바른|틀린|없는|있는|하는|되는|보는|주는|받는|드는|내는|한|두|세|네|다섯|어느|무슨|어떻게|왜)$/;
      while ((mm = nameRe.exec(txt))) {
        var nm = mm[1] || mm[2];
        if (!nm || stop.test(nm) || /[A-D]$/.test(nm)) continue;
        if (/(한|는|은|들|들이|해|지|면|고|도|만|서|을|를|의|와|과|에|로|시|다|요)$/.test(nm)) continue;
        idWarn.push("실명 의심 '" + nm + "'");
      }
      // 소설·유명인 이름 등도 실명일 수 있어 "홍길동"만 별도
      if (/홍길동/.test(txt)) idWarn.push("가상 이름 '홍길동' 사용");
      idWarn = uniq(idWarn);
      // 파일 속성(메타데이터)에 남은 사람 이름 — 본문에는 안 보이지만 파일을 배포하면 속성에 드러난다.
      var metaNames = [];
      var metaLabel = { lastsaveby: "마지막 저장자", creator: "작성자", author: "작성자" };
      ((paper.doc && paper.doc.meta) || []).forEach(function (m) {
        if (!/^(lastsaveby|creator|author)$/i.test(m.name)) return;
        var v = clean(m.value);
        if (!v || /^(text|한글|hancom|hwp|주례중학교|주례여자중학교|주례여중|주례중)$/i.test(v)) return;
        var latinName = /^[A-Za-z]+(?:\s+[A-Za-z]+){1,2}$/.test(v);
        var hangulName = /^[가-힣]{2,4}$/.test(v) && !/(학교|교사|출제|스튜디오|팀|과목|과학|국어|수학|영어|사회|역사|정보|체육|음악|미술)$/.test(v);
        if (latinName || hangulName) metaNames.push((metaLabel[m.name] || m.name) + " '" + v + "'");
      });
      metaNames = uniq(metaNames);
      var exprLocs = [];
      hits.forEach(function (h) { var t = h.match(/'([^']+)'/); if (t) { var l = locFromDoc(paper.doc, "시험지", new RegExp(escRe(t[1]).replace(/\s+/g, "\\s*")), { order: "p" }); if (l) exprLocs.push(l); } });
      idWarn.forEach(function (w) { var t = w.match(/'([^']+)'/); if (t) { var l2 = locFromDoc(paper.doc, "시험지", new RegExp(escRe(t[1])), { order: "p" }); if (l2) exprLocs.push(l2); } });
      var metaVal = metaNames.length ? " · 파일 속성 이름 " + metaNames.length + "건(본문 아님)" : "";
      var metaNote = metaNames.length ? " 참고: 파일 속성(메타데이터)에 사람 이름이 남아 있습니다 — " + metaNames.join(", ") + " (본문 아님 · 파일을 배포할 때 속성에서 지우는 것을 권장합니다)." : "";
      var val = "틀리기 쉬운 표현 " + hits.length + "건 · 실명 의심 " + idWarn.filter(function (x) { return /실명|가상/.test(x); }).length + " · 상표·학교명 " + idWarn.filter(function (x) { return /상표|학교/.test(x); }).length + metaVal;
      if (hits.length) return mkCheck("e_expr", label, "fail", val, hits.join(" · ") + (idWarn.length ? " · " + idWarn.join(" · ") : ""),
        { short: "틀리기 쉬운 표현을 아래 교정안으로 고쳐 주세요.", tag: "표현 " + hits.length + "건", locations: exprLocs, guide: "틀리기 쉬운 표현이 발견되었습니다 — " + hits.join(" / ") + ". 교정안대로 고쳐 주세요." + (idWarn.length ? " 또한 " + idWarn.join(", ") + " — 일반 명칭으로 바꿔 주세요." : ""), source: "노션 고사원안 검토 확인사항 · 틀리기 쉬운 표현 사전" });
      if (idWarn.length) return mkCheck("e_expr", label, "check", val, idWarn.join(" · ") + metaNote,
        { short: "학생 실명·특정 상표/회사/신문사 이름은 일반 명칭으로 바꿔 주세요.", tag: "실명·상표 확인", locations: exprLocs, guide: "확인이 필요한 항목: " + idWarn.join(", ") + ". 학생 실명·특정 상표/회사/언론사 이름은 일반 명칭(예: ○○, A사)으로 바꿔 주세요.", source: "노션 고사원안 검토 확인사항 · 실명/상표 주의" });
      return mkCheck("e_expr", label, "pass", val, "틀리기 쉬운 표현·실명·특정 상표/언론사 이름이 발견되지 않았습니다." + metaNote,
        { source: "노션 고사원안 검토 확인사항 · 틀리기 쉬운 표현 사전" });
    }

    var checks = [cHeader(), cEssay(), cDifficulty(), cReverse(), cNumbering(), cWording(), cExpr()];
    var failed = checks.filter(function (c) { return c.status === "fail"; });
    var unknown = checks.filter(function (c) { return c.status === "check"; });
    var passed = checks.filter(function (c) { return c.ok; }).length;
    var status = failed.length ? "fail" : unknown.length ? "check" : "pass";
    var summary = status === "pass" ? checks.length + "항목 모두 통과" : summaryTags(failed.concat(unknown));
    return {
      key: set.key, type: "exam", set: set, title: set.title, header: h,
      checks: checks, total: checks.length, passed: passed, failed: failed, unknown: unknown,
      status: status, summary: summary, diff: diff, byPoint: byPoint, items: items, sum: sum,
      kinds: ["paper", "spec", "rubric", "answer"].filter(function (k) { return !!set[k]; })
    };
  }

  function examGuide(res) {
    var lines = [];
    var h = res.header || {};
    lines.push("[고사 원안 4종 세트 검토 결과] " + res.title);
    lines.push("파일: " + (res.set.files || []).map(function (f) { return f.fileName; }).join(" / "));
    lines.push("");
    if (res.status === "pass") {
      lines.push("실전 점검 " + res.total + "항목을 모두 통과했습니다. 원안 제출을 진행해 주세요.");
      return lines.join("\n");
    }
    if (res.failed.length) {
      lines.push("수정이 필요한 항목 " + res.failed.length + "건 (전체 " + res.total + "항목 중 " + res.passed + "항목 통과)");
      res.failed.forEach(function (c, i) {
        lines.push((i + 1) + ") " + c.label + " — " + c.value);
        lines.push("   → " + c.guide);
        locCopyLines(c.locations).forEach(function (l) { lines.push(l); });
      });
    }
    if (res.unknown.length) {
      if (res.failed.length) lines.push("");
      lines.push("확인 필요(직접 확인) " + res.unknown.length + "건: " + res.unknown.map(function (c) { return c.label; }).join(", "));
      res.unknown.forEach(function (c) { lines.push("   - " + c.label + ": " + c.detail); if (c.guide) lines.push("     → " + c.guide); locCopyLines(c.locations).forEach(function (l) { lines.push("  " + l); }); });
    }
    lines.push("");
    lines.push("확인 완료: " + res.checks.filter(function (c) { return c.ok; }).map(function (c) { return c.label; }).join(", "));
    lines.push("※ 이 문구는 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    lines.push("근거: 노션 고사원안 검토 확인사항 · 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침");
    return lines.join("\n");
  }

  /* ══════════════ ③ 성적분석 — 점수 파일 해석 (기존 유지) ══════════════ */
  function rankScoreHeader(n) {
    if (/평균|석차|등급|만점|비율|반영|상위|하위|이전|표준편차|최고|최저|문항/.test(n)) return 0;
    if (/^(점수|합계|총점|원점수|성적|평가점수|최종점수|득점|과목점수)$/.test(n)) return 10;
    if (/원점수/.test(n)) return 9;
    if (/합계|총점/.test(n)) return 8;
    if (/점수$|성적$/.test(n)) return 5;
    if (/점수|성적|득점/.test(n)) return 3;
    return 0;
  }
  function classifyHeaderRow(row) {
    var h = { cls: -1, no: -1, name: -1, score: -1, scoreRank: 0, scoreLabel: "" };
    (row || []).forEach(function (raw, i) {
      var v = clean(raw); if (!v) return;
      var n = flat(v).replace(/[()[\]{}:：·•・\-–—_,/\\]/g, "");
      if (/성명|이름|학생명|성함|학생이름|수험생명/.test(n) && n.length <= 8) { if (h.name < 0) h.name = i; return; }
      if (/번호/.test(n) && !/문항/.test(n)) { if (h.no < 0) h.no = i; return; }
      if (/^(반|학급|소속반|반명|class)$/i.test(n) || /^반/.test(n) && n.length <= 3) { if (h.cls < 0) h.cls = i; return; }
      var rk = rankScoreHeader(n);
      if (rk > h.scoreRank) { h.scoreRank = rk; h.score = i; h.scoreLabel = v; }
    });
    var valid = h.score >= 0 && (h.no >= 0 || h.name >= 0 || h.cls >= 0);
    if (h.score >= 0 && h.no < 0 && h.name < 0 && h.cls < 0) valid = false;
    return valid ? h : null;
  }
  function extractRowsForHeader(rows, hdrIdx, hd) {
    var out = [];
    var seq = 0;
    for (var i = hdrIdx + 1; i < rows.length; i++) {
      var row = rows[i]; if (!row || !row.length) continue;
      var joined = row.map(clean).join(" ");
      if (!joined) continue;
      var first = clean(row[0]);
      if (/^(합계|소계|평균|총계|계$)/.test(first)) continue;
      if (/^\[\d+\]/.test(joined) && row.length <= 2) continue;
      var scoreRaw = row[hd.score];
      var sc;
      if (typeof scoreRaw === "number") sc = scoreRaw;
      else {
        var st = clean(scoreRaw).replace(/,/g, "").replace(/\s*점\s*$/, "");
        if (!/^\d+(?:\.\d+)?$/.test(st)) continue;
        sc = parseFloat(st);
      }
      if (!isFinite(sc) || sc < 0 || sc > 100) continue;
      var clsVal = 0, noVal = NaN;
      if (hd.no >= 0) {
        var ntxt = clean(row[hd.no]);
        if (/합계|평균|소계|총계|^계$/.test(ntxt)) continue;
        var comp = ntxt.match(/^(\d{1,2})\s*[-–~반]\s*(\d{1,2})/) || ntxt.match(/^(\d{1,2})반\s*(\d{1,2})번?$/);
        if (comp) { clsVal = parseInt(comp[1], 10); noVal = parseInt(comp[2], 10); }
        else {
          var m1 = ntxt.match(/\d+/); if (!m1) continue; noVal = parseInt(m1[0], 10);
        }
      } else { seq++; noVal = seq; }
      if (hd.cls >= 0) {
        var ct = clean(row[hd.cls]); var mc = ct.match(/\d+/);
        if (mc) clsVal = parseInt(mc[0], 10);
        else if (/^[가-힣A-Za-z]$/.test(ct) && !isFinite(noVal)) continue;
        if (!mc && hd.no >= 0 && !isFinite(noVal)) continue;
      }
      if (!isFinite(noVal) || noVal <= 0 || noVal > 200) continue;
      if (clsVal < 0 || clsVal > 50) clsVal = 0;
      out.push({ cls: clsVal, no: noVal, score: sc });
    }
    return out;
  }
  function rowsToScores(rows) {
    if (!rows || !rows.length) return { rows: [], nameCols: [], scoreLabel: "", headerIdx: -1 };
    var best = null;
    var limit = Math.min(rows.length, 25);
    for (var i = 0; i < limit; i++) {
      var hd = classifyHeaderRow(rows[i]); if (!hd) continue;
      var extracted = extractRowsForHeader(rows, i, hd);
      if (!best || extracted.length > best.rows.length) {
        best = { rows: extracted, headerIdx: i, hd: hd };
      }
      if (extracted.length && i + 1 < rows.length && classifyHeaderRow(rows[i + 1])) break;
    }
    if (!best || !best.rows.length) return { rows: [], nameCols: [], scoreLabel: "", headerIdx: -1 };
    var nameCols = [];
    (rows[best.headerIdx] || []).forEach(function (c) {
      var n = flat(clean(c)).replace(/[()[\]{}:：·•・\-–—_,/\\]/g, "");
      if (/성명|이름|학생명|성함|학생이름|수험생명/.test(n) && n.length <= 8) nameCols.push(clean(c));
    });
    return { rows: best.rows, nameCols: nameCols, scoreLabel: best.hd.scoreLabel, headerIdx: best.headerIdx };
  }
  function combineScores(list) {
    var out = [], seen = {};
    list.forEach(function (r) {
      var k = r.cls + "-" + r.no;
      if (seen[k]) return; seen[k] = 1; out.push(r);
    });
    return out;
  }
  function scoreLines(rows) {
    return rows.map(function (r) { return (r.cls > 0 ? r.cls + "반 " : "") + r.no + "번 " + r.score; }).join("\n");
  }
  function scoresFromXlsx(arrayBuffer) {
    if (!global.XLSX) throw new Error("엑셀 읽기 라이브러리를 불러오지 못했습니다");
    var wb = global.XLSX.read(arrayBuffer, { type: "array", cellDates: false });
    var all = [], sheets = [], nameColsAll = [], scoreLabels = [];
    wb.SheetNames.forEach(function (sn) {
      var ws = wb.Sheets[sn]; if (!ws) return;
      var rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
      var r = rowsToScores(rows);
      if (r.rows.length) {
        sheets.push({ name: sn, count: r.rows.length, scoreLabel: r.scoreLabel, nameCols: r.nameCols });
        if (r.scoreLabel) scoreLabels.push(r.scoreLabel);
        r.nameCols.forEach(function (n) { if (nameColsAll.indexOf(n) < 0) nameColsAll.push(n); });
        r.rows.forEach(function (x) { all.push(x); });
      }
    });
    return { rows: combineScores(all), sheets: sheets, nameCols: nameColsAll, scoreLabel: scoreLabels[0] || "" };
  }
  function scoresFromCsvText(text) {
    if (!global.XLSX) throw new Error("엑셀 읽기 라이브러리를 불러오지 못했습니다");
    var wb = global.XLSX.read(text, { type: "string" });
    var all = [], sheets = [], nameColsAll = [], scoreLabels = [];
    wb.SheetNames.forEach(function (sn) {
      var ws = wb.Sheets[sn]; if (!ws) return;
      var rows = global.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
      var r = rowsToScores(rows);
      if (r.rows.length) {
        sheets.push({ name: sn, count: r.rows.length, scoreLabel: r.scoreLabel, nameCols: r.nameCols });
        if (r.scoreLabel) scoreLabels.push(r.scoreLabel);
        r.nameCols.forEach(function (n) { if (nameColsAll.indexOf(n) < 0) nameColsAll.push(n); });
        r.rows.forEach(function (x) { all.push(x); });
      }
    });
    return { rows: combineScores(all), sheets: sheets, nameCols: nameColsAll, scoreLabel: scoreLabels[0] || "" };
  }
  function tableToMatrix(tbl) {
    var m = [];
    for (var r = 0; r < tbl.rows; r++) {
      var row = [];
      for (var c = 0; c < tbl.cols; c++) {
        var cl = tbl.cellAt(r, c);
        row.push(cl ? cl.text.replace(/\s*\n\s*/g, " ").trim() : "");
      }
      m.push(row);
    }
    return m;
  }
  function scoresFromHwpxDoc(doc) {
    var all = [], nameColsAll = [], scoreLabels = [];
    doc.tables.forEach(function (tbl) {
      var r = rowsToScores(tableToMatrix(tbl));
      if (r.rows.length) {
        if (r.scoreLabel) scoreLabels.push(r.scoreLabel);
        r.nameCols.forEach(function (n) { if (nameColsAll.indexOf(n) < 0) nameColsAll.push(n); });
        r.rows.forEach(function (x) { all.push(x); });
      }
    });
    if (!all.length && doc.paragraphs && doc.paragraphs.length) {
      var p = E.parseScores(doc.paragraphs.filter(function (t) { return /\d/.test(t); }).join("\n"));
      if (p.rows.length) all = p.rows.slice();
    }
    return { rows: combineScores(all), sheets: [], nameCols: nameColsAll, scoreLabel: scoreLabels[0] || "" };
  }

  /* ══════════════ 학교 시험일정표 해석 — 학년·과목·시행일(YYYY-MM-DD)·교시 ══════════════ */
  function schedNorm(s) {
    return String(s == null ? "" : s)
      .replace(/\u00a0/g, " ")
      .replace(/[（]/g, "(").replace(/[）]/g, ")")
      .replace(/[／]/g, "/")
      .replace(/[，]/g, ",")
      .replace(/[ \t]+/g, " ").trim();
  }
  function schedSubjectOf(txt) {
    var t = flat(txt || ""); if (!t) return "";
    var best = "", bestL = 0;
    SUBJ_ALIASES.forEach(function (a) {
      a.slice(1).forEach(function (x) { var fx = flat(x); if (fx && fx.length > bestL && t.indexOf(fx) >= 0) { bestL = fx.length; best = validSubject(a[0]); } });
    });
    return best;
  }
  function schedDate(s, ctxYear) {
    var t = schedNorm(String(s == null ? "" : s));
    var m = t.match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
    if (m) return m[1] + "-" + pad2(parseInt(m[2], 10)) + "-" + pad2(parseInt(m[3], 10));
    m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m && isFinite(ctxYear)) return ctxYear + "-" + pad2(parseInt(m[1], 10)) + "-" + pad2(parseInt(m[2], 10));
    m = t.match(/(?:^|\s)(\d{1,2})\s*[./]\s*(\d{1,2})(?=\s|\(|$)/);
    if (m && isFinite(ctxYear)) return ctxYear + "-" + pad2(parseInt(m[1], 10)) + "-" + pad2(parseInt(m[2], 10));
    /* 슬래시가 7로 읽힌 경우(1071(수) → 10/1(수)) 보정 */
    m = t.match(/^(\d{1,2})7(\d{1,2})(?=\(|$)/);
    if (m && isFinite(ctxYear)) return ctxYear + "-" + pad2(parseInt(m[1], 10)) + "-" + pad2(parseInt(m[2], 10));
    return "";
  }
  function schedPeriod(s) {
    var m = String(s == null ? "" : s).match(/(\d{1,2})\s*교시/);
    return m ? parseInt(m[1], 10) + "교시" : "";
  }
  function schedGrade(s) {
    var m = clean(s).match(/([1-3])\s*학년/);
    return m ? m[1] + "학년" : "";
  }
  /* "1, 2학년" · "1,2학년" · "2,3학년" · "1학년, 2학년" → ["1학년","2학년"] */
  function schedGradesAll(txt) {
    var t = flat(schedNorm(txt)); if (!t) return [];
    var out = [];
    function push(n) { var g = n + "학년"; if (out.indexOf(g) < 0) out.push(g); }
    var m = t.match(/([1-3](?:[,.、·\/][1-3])*)\s*학년/);
    if (m) { m[1].split(/[,.、·\/]/).forEach(function (d) { if (d) push(d); }); return out; }
    var re = /([1-3])\s*학년/g;
    while ((m = re.exec(t))) push(m[1]);
    return out;
  }
  function schedIsDot(txt) {
    var t = schedNorm(txt); if (!t) return true;
    if (/^[⦁•●◉◦·ㆍ∙⋅.。,，\-–—~_]+$/.test(t)) return true;
    if (t.length <= 2 && !/[가-힣]/.test(t) && !/[0-9]/.test(t)) return true;
    return false;
  }
  function schedSemester(txt) {
    var m = flat(schedNorm(txt)).match(/([12])\s*학기/);
    return m ? m[1] + "학기" : "";
  }
  function schedExamType(txt) {
    var t = flat(schedNorm(txt));
    if (/중간고사|중간|1차고사/.test(t)) return "중간고사";
    if (/기말고사|기말|2차고사/.test(t)) return "기말고사";
    return "";
  }
  function schedLevenshtein(a, b) {
    var m = a.length, n = b.length, prev = [], cur = [], i, j;
    if (Math.abs(m - n) > 2) return 99;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      for (j = 0; j <= n; j++) prev[j] = cur[j];
    }
    return prev[n];
  }
  function schedFixSubjectText(s) {
    return String(s == null ? "" : s)
      .replace(/사희/g, "사회").replace(/과확/g, "과학").replace(/국아/g, "국어")
      .replace(/영아/g, "영어").replace(/수헉/g, "수학").replace(/역싸/g, "역사");
  }
  /* 한 칸 글자 → [{subject, grade}] — "사회(1) 역사(2)" 처럼 학년 표시가 붙은 과목도 나눕니다. */
  function parseSchedSubjectEntries(cell) {
    var s = schedNorm(schedFixSubjectText(cell));
    if (!s || schedIsDot(s)) return [];
    s = s.replace(/\s*\/\s*/g, " ").replace(/\s+/g, " ");
    var aliases = [];
    SUBJ_ALIASES.forEach(function (a) { a.slice(1).forEach(function (x) { var fx = flat(x); if (fx) aliases.push({ k: fx, s: validSubject(a[0]) }); }); });
    aliases.sort(function (a, b) { return b.k.length - a.k.length; });
    var re = new RegExp(aliases.map(function (x) { return x.k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|"), "g");
    var found = [], m, lastEnd = -1;
    while ((m = re.exec(s))) {
      if (m.index < lastEnd) continue;
      var sj = aliasToSubject(m[0]);
      if (!sj) continue;
      found.push({ k: m[0], s: sj, start: m.index, end: m.index + m[0].length });
      lastEnd = m.index + m[0].length;
    }
    var entries = [];
    found.forEach(function (f, i) {
      var seg = s.slice(f.end, i + 1 < found.length ? found[i + 1].start : s.length);
      var gm = seg.match(/\(\s*([1-3])\s*\)/) || seg.match(/([1-3])\s*학년/);
      entries.push({ subject: f.s, grade: gm ? gm[1] + "학년" : "" });
    });
    if (!entries.length) {
      /* 글자 오인식 보정: 낱말을 과목명과 글자 거리 1까지로 맞춰 봅니다 */
      var names = [];
      SUBJ_ALIASES.forEach(function (a) { a.slice(1).forEach(function (x) { var fx = flat(x); if (fx) names.push({ k: fx, s: validSubject(a[0]) }); }); });
      names.sort(function (a, b) { return b.k.length - a.k.length; });
      s.split(/[\s,\/]+/).filter(Boolean).forEach(function (tok) {
        var gm = tok.match(/\(\s*([1-3])\s*\)/);
        var core = tok.replace(/\(\s*[0-9]\s*\)/g, "").replace(/[()]/g, "");
        var subj = "";
        for (var i = 0; i < names.length && !subj; i++) {
          if (core.indexOf(names[i].k) >= 0) subj = names[i].s;
        }
        if (!subj && core.length >= 2) {
          var bd = 99;
          for (var j = 0; j < names.length; j++) {
            if (Math.abs(names[j].k.length - core.length) > 1) continue;
            var dd = schedLevenshtein(core, names[j].k);
            if (dd < bd) { bd = dd; subj = names[j].s; }
          }
          if (bd > 1) subj = "";
        }
        if (subj) entries.push({ subject: subj, grade: gm ? gm[1] + "학년" : "" });
      });
    }
    return entries;
  }
  function dedupeSchedule(rows) {
    var seen = {}, out = [];
    (rows || []).forEach(function (r) {
      if (!r) return;
      r.grade = r.grade || ""; r.subject = r.subject || ""; r.date = r.date || ""; r.period = r.period || "";
      r.semester = r.semester || ""; r.exam = r.exam || "";
      var k = [r.grade, r.subject, r.date, r.period, r.semester, r.exam].join("|");
      if (!seen[k]) { seen[k] = 1; out.push(r); }
    });
    return out;
  }
  function schedRowFromText(ln, y0) {
    var t = clean(ln); if (!t) return null;
    var g = schedGrade(t); if (!g) return null;
    var dt = schedDate(t, y0), pd = schedPeriod(t);
    if (!dt && !pd) return null;
    var sj = schedSubjectOf(t);
    if (!sj) return null;
    return { grade: g, subject: sj, date: dt, period: pd, semester: schedSemester(t), exam: schedExamType(t) };
  }
  function schedPeriodHeaderCols(cells) {
    var out = [];
    (cells || []).forEach(function (x, ci) {
      var t = normLabel(x);
      var m = t.match(/^(\d{1,2})교시$/);
      if (m) out.push({ c: ci, n: parseInt(m[1], 10), label: m[1] + "교시" });
    });
    return out;
  }
  /* 교시 열 격자 표의 본문(행) → 일정 행. 머리글 유무와 상관없이 같은 규칙으로 읽습니다.
     · 날짜·학년·구분(학기/고사) 칸은 비면 윗줄 값을 이어받습니다(병합 칸)
     · 오른쪽 교시 칸마다 과목을 읽고, "1, 2학년"은 학년별로 나누며 "사회(1)"은 1학년 사회로 풉니다 */
  function parseSchedGridBody(rows2D, ctx, cfg) {
    var y0 = cfg.y0, rows = [], lastDate = "", lastGrades = [], metaLast = {};
    for (var i = (cfg.headerIdx >= 0 ? cfg.headerIdx + 1 : 0); i < rows2D.length; i++) {
      var cells = rows2D[i] || [];
      var joinedAll = clean(cells.join(" "));
      if (!joinedAll) { if (rows.length) break; else continue; }
      var phCheck = schedPeriodHeaderCols(cells);
      if (phCheck.length >= 2) continue;   /* 위쪽 교시 머리글 줄은 건너뜁니다 */
      var dateTxt = cfg.dateCol >= 0 ? clean(cells[cfg.dateCol] || "") : "";
      var dt = schedDate(dateTxt, y0);
      if (dt) lastDate = dt; else if (!dateTxt) dt = lastDate;
      var periodCells = cfg.periodCols.map(function (pc) { return clean(cells[pc.c] || ""); });
      var anySubject = periodCells.some(function (t) { return !schedIsDot(t); });
      if (!dt && !anySubject) continue;
      var gradeTxt = cfg.gradeCol >= 0 ? clean(cells[cfg.gradeCol] || "") : "";
      var grades = schedGradesAll(gradeTxt);
      if (grades.length) lastGrades = grades; else grades = lastGrades.slice();
      (cfg.metaCols || []).forEach(function (c) {
        var t = clean(cells[c] || ""); if (!t) return;
        var sm = schedSemester(t); if (sm) metaLast[c + ":sem"] = sm;
        var ex = schedExamType(t); if (ex) metaLast[c + ":exam"] = ex;
      });
      var semester = "", exam = "";
      (cfg.metaCols || []).forEach(function (c) {
        if (!semester && metaLast[c + ":sem"]) semester = metaLast[c + ":sem"];
        if (!exam && metaLast[c + ":exam"]) exam = metaLast[c + ":exam"];
      });
      if (!dt || !anySubject) continue;
      cfg.periodCols.forEach(function (pc, pi) {
        var raw = periodCells[pi];
        if (!raw || schedIsDot(raw)) return;
        var entries = parseSchedSubjectEntries(raw);
        if (!entries.length) return;
        entries.forEach(function (en) {
          if (en.grade) {
            if (!grades.length || grades.indexOf(en.grade) >= 0) rows.push({ grade: en.grade, subject: en.subject, date: dt, period: pc.label, semester: semester, exam: exam });
          } else if (grades.length) {
            grades.forEach(function (g) { rows.push({ grade: g, subject: en.subject, date: dt, period: pc.label, semester: semester, exam: exam }); });
          }
        });
      });
    }
    return rows;
  }
  /* 2차원 표 → 시험일정 행. 세로형(학년·과목·시행일·교시 열), 가로형(일자·교시 | 1학년 | 2학년 | 3학년 열),
     교시 열 격자(구분|학년|일자|1교시…4교시 — 머리글 유무 모두)를 지원합니다. */
  function parseScheduleFromRows2D(rows2D, ctx) {
    ctx = ctx || {};
    rows2D = (rows2D || []).map(function (r) { return Array.isArray(r) ? r.map(function (x) { return String(x == null ? "" : x); }) : [String(r == null ? "" : r)]; });
    var rows = [], y0 = ctx.year ? parseInt(String(ctx.year).replace(/[^0-9]/g, ""), 10) : NaN;
    var firstPeriod = parseInt(ctx.firstPeriod, 10); if (!isFinite(firstPeriod) || firstPeriod < 1) firstPeriod = 1;
    if (!isFinite(y0)) {
      for (var r0 = 0; r0 < rows2D.length && !isFinite(y0); r0++) {
        for (var c0 = 0; c0 < rows2D[r0].length; c0++) { var my = rows2D[r0][c0].match(/(20\d{2})\s*학년도/); if (my) { y0 = parseInt(my[1], 10); break; } }
      }
    }
    /* (A) 머리글에 1교시·2교시… 교시 열이 있는 격자 표 (PDF 세부 일정표·캡처본 머리글 포함) */
    for (var ph = 0; ph < rows2D.length; ph++) {
      var phCols = schedPeriodHeaderCols(rows2D[ph]);
      if (phCols.length < 2) continue;
      var hrow = rows2D[ph].map(function (x) { return normLabel(x); });
      var pDate = -1, pGrade = -1;
      hrow.forEach(function (t, ci) {
        if (pDate < 0 && /^(일자|시행일|시험일|날짜|일시)$/.test(t)) pDate = ci;
        if (pGrade < 0 && /^(학년|대상학년|학년대상)$/.test(t)) pGrade = ci;
      });
      if (pDate < 0) continue;
      var pSet = {}; phCols.forEach(function (p) { pSet[p.c] = 1; });
      var pMeta = [];
      for (var mc1 = 0; mc1 < pDate; mc1++) if (mc1 !== pGrade && !pSet[mc1]) pMeta.push(mc1);
      var g1 = parseSchedGridBody(rows2D, ctx, { headerIdx: ph, dateCol: pDate, gradeCol: pGrade, periodCols: phCols, metaCols: pMeta, y0: y0 });
      if (g1.length) return { rows: dedupeSchedule(g1), headerFound: true, gridMode: true, periodInferred: false, periodHeader: true, year: isFinite(y0) ? String(y0) : "" };
    }
    var headerIdx = -1, cols = null;
    for (var r = 0; r < rows2D.length && headerIdx < 0; r++) {
      var row = rows2D[r].map(function (x) { return normLabel(x); });
      var cc = { grade: -1, subject: -1, date: -1, period: -1 };
      row.forEach(function (t, ci) {
        if (!t) return;
        if (cc.grade < 0 && /^학년$|^학년대상$|^대상학년$/.test(t)) cc.grade = ci;
        if (cc.subject < 0 && /^과목$|^과목명$|^교과$|^교과명$|^시험과목$/.test(t)) cc.subject = ci;
        if (cc.date < 0 && /시행일|시험일|일자|날짜|^일시$/.test(t)) cc.date = ci;
        if (cc.period < 0 && /교시|^시간$|^차시$/.test(t)) cc.period = ci;
      });
      var gradeCols = [];
      row.forEach(function (t, ci) { if (/^[1-3]학년$/.test(t)) gradeCols.push({ c: ci, g: t }); });
      if (gradeCols.length >= 2 && cc.date >= 0) { headerIdx = r; cols = { matrix: true, gradeCols: gradeCols, date: cc.date, period: cc.period }; break; }
      if ((cc.grade >= 0 || cc.subject >= 0) && (cc.date >= 0 || cc.period >= 0)) { headerIdx = r; cols = cc; break; }
    }
    if (cols) {
      for (var i = headerIdx + 1; i < rows2D.length; i++) {
        var cells = rows2D[i] || [], joined = cells.join(" ");
        if (!clean(joined)) continue;
        if (/^(구분|합계|비고|※)/.test(normLabel(cells[0] || ""))) continue;
        if (cols.matrix) {
          var dateSrc = (cols.date >= 0 ? cells[cols.date] || "" : "") + " " + (cols.period >= 0 ? cells[cols.period] || "" : "");
          var dt = schedDate(dateSrc, y0) || schedDate(joined, y0);
          var pd = schedPeriod(dateSrc) || schedPeriod(joined);
          if (!dt && !pd) continue;
          cols.gradeCols.forEach(function (gc) {
            var sv = clean(cells[gc.c] || ""); if (!sv) return;
            var sj = schedSubjectOf(sv);
            if (!sj) return;
            rows.push({ grade: gc.g, subject: sj, date: dt, period: pd });
          });
        } else {
          var gTxt = cols.grade >= 0 ? clean(cells[cols.grade] || "") : "";
          var sTxt = cols.subject >= 0 ? clean(cells[cols.subject] || "") : "";
          var dateTxt = cols.date >= 0 ? clean(cells[cols.date] || "") : "";
          var perTxt = cols.period >= 0 ? clean(cells[cols.period] || "") : "";
          var gr = schedGrade(gTxt) || schedGrade(joined);
          var sj2 = schedSubjectOf(sTxt) || schedSubjectOf(joined);
          var dt2 = schedDate(dateTxt + " " + perTxt, y0) || schedDate(joined, y0);
          var pd2 = schedPeriod(perTxt) || schedPeriod(dateTxt) || schedPeriod(joined);
          if (!dt2 && !pd2) continue;
          if (!gr && !sj2) continue;
          rows.push({ grade: gr || gTxt, subject: sj2 || sTxt, date: dt2, period: pd2, semester: schedSemester(joined), exam: schedExamType(joined) });
        }
      }
    }
    /* (C) 머리글 없는 교시 열 격자 (학교 시험일정표 캡처본 — 위쪽 1교시·2교시 머리글이 잘린 경우)
           날짜 열과 학년 열을 찾아, 날짜 열 오른쪽 칸부터 1·2·3…교시로 추정합니다. */
    if (!rows.length) {
      var maxC = 0; rows2D.forEach(function (rr) { if (rr.length > maxC) maxC = rr.length; });
      var dateColC = -1, dBtn = 0;
      for (var dc = 0; dc < maxC; dc++) {
        var dCnt = 0;
        rows2D.forEach(function (rr) { if (rr[dc] && schedDate(rr[dc], y0)) dCnt++; });
        if (dCnt > dBtn) { dBtn = dCnt; dateColC = dc; }
      }
      if (dateColC >= 0 && dBtn >= 1) {
        var gradeColC = -1, gBtn = 0;
        for (var gc2 = dateColC - 1; gc2 >= 0; gc2--) {
          var gCnt = 0;
          rows2D.forEach(function (rr) { if (schedGradesAll(rr[gc2] || "").length) gCnt++; });
          if (gCnt > gBtn) { gBtn = gCnt; gradeColC = gc2; }
        }
        if (gradeColC >= 0) {
          var lastColC = dateColC;
          rows2D.forEach(function (rr) {
            for (var cx = rr.length - 1; cx > dateColC; cx--) { if (clean(rr[cx] || "")) { if (cx > lastColC) lastColC = cx; break; } }
          });
          var pcolsC = [];
          for (var pcx = dateColC + 1; pcx <= lastColC; pcx++) pcolsC.push({ c: pcx, label: "" });
          var labelFound = false;
          for (var phx = 0; phx < rows2D.length && !labelFound; phx++) {
            var phc = schedPeriodHeaderCols(rows2D[phx]);
            if (phc.length >= 2) {
              pcolsC.forEach(function (p) {
                for (var k2 = 0; k2 < phc.length; k2++) if (phc[k2].c === p.c) { p.label = phc[k2].label; labelFound = true; }
              });
            }
          }
          var inferred = !labelFound;
          pcolsC.forEach(function (p, idx) { if (!p.label) p.label = (firstPeriod + idx) + "교시"; });
          var metaColsC = [];
          for (var mcx = 0; mcx < dateColC; mcx++) if (mcx !== gradeColC) metaColsC.push(mcx);
          if (pcolsC.length) {
            var g3 = parseSchedGridBody(rows2D, ctx, { headerIdx: -1, dateCol: dateColC, gradeCol: gradeColC, periodCols: pcolsC, metaCols: metaColsC, y0: y0 });
            if (g3.length) return { rows: dedupeSchedule(g3), headerFound: false, gridMode: true, periodInferred: inferred, periodHeader: !inferred, year: isFinite(y0) ? String(y0) : "" };
          }
        }
      }
      rows2D.forEach(function (cells) { var x = schedRowFromText((cells || []).join(" "), y0); if (x) rows.push(x); });
    }
    return { rows: dedupeSchedule(rows), headerFound: !!cols, gridMode: false, periodInferred: false, periodHeader: false, year: isFinite(y0) ? String(y0) : "" };
  }
  function parseScheduleFromDoc(doc, ctx) {
    var rows2D = [];
    (doc.tables || []).forEach(function (tbl) { rows2D = rows2D.concat(tableToMatrix(tbl)); rows2D.push([]); });
    (doc.paragraphs || []).forEach(function (p) { String(p).split("\n").forEach(function (l) { if (clean(l)) rows2D.push([clean(l)]); }); });
    if (!rows2D.length) String(doc.text || "").split("\n").forEach(function (l) { if (clean(l)) rows2D.push([clean(l)]); });
    return parseScheduleFromRows2D(rows2D, ctx);
  }
  function parseCsv2D(text) {
    var raw = String(text == null ? "" : text).replace(/^\uFEFF/, "");
    var lines = raw.split(/\r\n|\n|\r/).filter(function (l) { return l.trim() !== ""; });
    var useTab = lines.length && lines[0].indexOf("\t") >= 0 && lines[0].indexOf(",") < 0;
    return lines.map(function (ln) {
      if (useTab) return ln.split("\t").map(function (x) { return x.trim().replace(/^"|"$/g, ""); });
      var out = [], cell = "", q = false;
      for (var i = 0; i < ln.length; i++) {
        var ch = ln[i];
        if (q) { if (ch === '"') { if (ln[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
        else if (ch === '"') q = true;
        else if (ch === ",") { out.push(cell.trim()); cell = ""; }
        else cell += ch;
      }
      out.push(cell.trim());
      return out;
    });
  }
  function parseScheduleFromCsvText(text, ctx) { return parseScheduleFromRows2D(parseCsv2D(text), ctx); }
  function parseScheduleFromText(text, ctx) {
    /* 한 줄 = 한 행, 칸은 " | " 또는 탭으로 나눕니다(OCR 글자 고치기 미리보기와 같은 형식). */
    var rows2D = String(text == null ? "" : text).split(/\r?\n/).map(function (l) {
      var t = schedNorm(l).replace(/^\s*\|/, "").replace(/\|\s*$/, "");
      if (/\s*\|\s*|\t/.test(t)) return t.split(/\s*\|\s*|\t+/).map(function (x) { return x.trim(); });
      return [t];
    });
    return parseScheduleFromRows2D(rows2D, ctx);
  }

  global.ANALYZER = {
    parseScheduleFromRows2D: parseScheduleFromRows2D, parseScheduleFromDoc: parseScheduleFromDoc, parseScheduleFromCsvText: parseScheduleFromCsvText, parseScheduleFromText: parseScheduleFromText, parseCsv2D: parseCsv2D, schedDate: schedDate, schedSubjectOf: schedSubjectOf, schedGradesAll: schedGradesAll, parseSchedSubjectEntries: parseSchedSubjectEntries,
    classifyDoc: classifyDoc, parsePlan: parsePlan, parseDetail: parseDetail, crossCheck: crossCheck, planGuide: planGuide,
    buildSummaryRows: buildSummaryRows, summaryTableText: summaryTableText, summaryCsv: summaryCsv, summaryRowOf: summaryRowOf,
    parseExamDoc: parseExamDoc, buildExamSet: buildExamSet, examSetResult: examSetResult, examGuide: examGuide, examSetKey: examSetKey,
    groupExamSets: groupExamSets, examKindOf: examKindOf, codeToSubject: codeToSubject,
    EXAM_SUBJECT_CODES: EXAM_SUBJECT_CODES, EXPR_DICT: EXPR_DICT,
    scoresFromXlsx: scoresFromXlsx, scoresFromCsvText: scoresFromCsvText, scoresFromHwpxDoc: scoresFromHwpxDoc,
    scoreLines: scoreLines, detectGrade: detectGrade, detectSubject: detectSubject,
    _codesIn: codesIn, _extractEvalTable: extractEvalTable, _parsePaper: function (doc) { return parsePaper(doc); }, _parseSpecTables: parseSpecTables
  };
})(window);
