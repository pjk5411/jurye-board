/* 주례중학교 과정부 평가 도우미 — 일괄 업로드 문서 해석기 (브라우저 로컬 전용)
 *  · analyzePlanDoc(doc, fileName) : 평가계획 .hwpx → 학년·과목·반영비율·서·논술형·성취기준·수행 영역·미제출자·과목 특례
 *  · planResult(parsed)            : ENGINE.reviewPlan의 평가계획 7항목 검증 + 자동 추출 못 한 항목 '확인 필요' 표시
 *  · analyzeExamDoc(doc, fileName) : 고사원안(이원목적분류표) .hwpx → 문항별 난이도·배점 → 3:5:2 · 역배점
 *  · examResult(parsed)            : 고사원안 2항목 검증
 *  · scoresFromXlsx / scoresFromCsv / scoresFromHwpx : 나이스 엑셀·CSV·한글 점수 → 반·번호·점수만 (이름 칸 무시)
 */
(function (global) {
  "use strict";
  var E = global.ENGINE;

  function clean(s) { return String(s == null ? "" : s).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim(); }
  function flat(s) { return String(s == null ? "" : s).replace(/\s+/g, ""); }
  function hdrNorm(s) { return flat(s).replace(/[()[\]{}<>〈〉:：·•・\-–—_,/\\]/g, ""); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function numOf(s) { var m = String(s == null ? "" : s).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; }
  function trimNum(x) { return String(Math.round(x * 100) / 100); }
  function josa(word, withB, withoutB) {
    var ch = String(word || "").slice(-1); if (!ch) return withB;
    var code = ch.charCodeAt(0); if (code < 0xAC00 || code > 0xD7A3) return withB;
    return ((code - 0xAC00) % 28) ? withB : withoutB;
  }

  /* ── 과목·학년·시험명 판별 ───────────────────────────────── */
  var SUBJ_ALIASES = [
    ["진로와 직업", "진로와직업"], ["기술·가정", "기술가정", "기가"], ["과학", "과학"], ["국어", "국어"], ["수학", "수학"],
    ["영어", "영어"], ["사회", "사회"], ["역사", "역사"], ["도덕", "도덕"], ["정보", "정보"], ["체육", "체육"],
    ["음악", "음악"], ["미술", "미술"], ["한문", "한문"], ["환경", "환경"]
  ];
  var PREFIX_TO_SUBJ = { "국": "국어", "수": "수학", "영": "영어", "사": "사회", "일": "사회", "지": "사회", "역": "역사", "과": "과학", "도": "도덕", "기가": "기술·가정", "정": "정보", "체": "체육", "음": "음악", "미": "미술", "진": "진로와 직업" };

  function validSubject(id) {
    for (var i = 0; i < E.SUBJECTS.length; i++) if (E.SUBJECTS[i].id === id) return id;
    if (id === "기술가정") return "기술·가정";
    return "";
  }
  function detectSubject(text, fileName) {
    var t = flat(text), f = flat(fileName || "");
    var all = "";
    SUBJ_ALIASES.forEach(function (a) { a.slice(1).forEach(function (x) { all += "|" + x; }); });
    var names = [];
    SUBJ_ALIASES.forEach(function (a) { a.slice(1).forEach(function (x) { names.push(x); }); });
    names.sort(function (a, b) { return b.length - a.length; });
    var alt = names.join("|");
    // 1) 과목/교과 라벨
    var m = t.match(new RegExp("(?:과목명?|교과명)[:：]?(" + alt + ")"));
    if (m) { var s1 = aliasToSubject(m[1]); if (s1) return s1; }
    m = t.match(new RegExp("교과[:：](" + alt + ")"));
    if (m) { var s1b = aliasToSubject(m[1]); if (s1b) return s1b; }
    // 2) 괄호 표기 — "(과학)" "(중간)고사 (과학)"
    m = t.match(new RegExp("[\\(\\[](" + alt + ")[\\)\\]]"));
    if (m) { var s2 = aliasToSubject(m[1]); if (s2) return s2; }
    // 3) 성취기준 코드 접두
    m = t.match(/9(국|수|영|사|일|지|역|과|도|기가|정|체|음|미|진)\d{2}[-–]\d{2}/);
    if (m) { var s3 = validSubject(PREFIX_TO_SUBJ[m[1]]); if (s3) return s3; }
    // 4) 파일명
    for (var i = 0; i < names.length; i++) if (f.indexOf(names[i]) >= 0) { var s4 = aliasToSubject(names[i]); if (s4) return s4; }
    // 5) 본문 빈도
    var best = "", bestN = 0;
    SUBJ_ALIASES.forEach(function (a) {
      var nm = a[1], c = 0, idx = 0;
      while ((idx = t.indexOf(nm, idx)) >= 0) { c++; idx += nm.length; }
      if (c > bestN) { bestN = c; best = aliasToSubject(nm); }
    });
    if (bestN >= 2) return validSubject(best);
    return "";
  }
  function aliasToSubject(alias) {
    for (var i = 0; i < SUBJ_ALIASES.length; i++) if (SUBJ_ALIASES[i].indexOf(alias) >= 0) return validSubject(SUBJ_ALIASES[i][0]);
    return "";
  }
  function detectGrade(text, fileName) {
    var t = flat((text || "") + " " + (fileName || ""));
    var m = t.match(/\(([1-3])\)학년/) || t.match(/(?:^|[^0-9])([1-3])학년(?!도)/);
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

  /* ── 텍스트 패턴 도우미 ──────────────────────────────────── */
  function pctsIn(s) {
    var re = /(\d{1,3}(?:\.\d+)?)\s*%/g, out = [], m;
    while ((m = re.exec(String(s || "")))) out.push(parseFloat(m[1]));
    return out;
  }
  function extractCodes(text) {
    var re = /(\[)?\s*9\s*([가-힣A-Za-z]{1,3})\s*(\d{2})\s*[-–]\s*(\d{2})\s*(\])?/g, out = [], seen = {}, m;
    while ((m = re.exec(text))) {
      var code = "9" + m[2] + m[3] + "-" + m[4];
      var tok = (m[1] && m[5]) ? "[" + code + "]" : code;
      if (!seen[tok]) { seen[tok] = 1; out.push(tok); }
    }
    return out;
  }
  /* 표 머리글 칸 아래(같은 열) 숫자 찾기 */
  function headerColumnValues(doc, reTest, validFn) {
    var out = [];
    doc.tables.forEach(function (tbl) {
      tbl.cells.forEach(function (c) {
        var t = clean(c.text);
        if (!t || t.length > 60 || !reTest(t)) return;
        var below = tbl.cellAt(c.r + c.rs, c.c);
        if (!below || below === c) return;
        var bt = clean(below.text);
        if (!bt) return;
        var v = numOf(bt);
        if (!isFinite(v)) return;
        if (validFn && !validFn(v, bt, t)) return;
        out.push({ value: v, header: t, cell: bt, weight: 4 });
      });
    });
    return out;
  }
  /* 같은 행에 키워드와 %가 함께 있는 경우 (예: "지필평가 | 중간·기말 | 60%") */
  function rowPctCandidates(doc, reTest) {
    var out = [];
    doc.tables.forEach(function (tbl) {
      tbl.rowTexts.forEach(function (rt) {
        if (!reTest(rt)) return;
        var ps = pctsIn(rt);
        ps.forEach(function (v) { if (v > 0 && v <= 100) out.push({ value: v, weight: 2, src: "row%" }); });
      });
    });
    return out;
  }
  /* 머리글 칸 아래 값이 아니라 오른쪽 칸에 값이 있는 라벨 (예: "서·논술형 비율 | 40%") */
  function rowLabelValues(doc, reTest, validFn) {
    var out = [];
    doc.tables.forEach(function (tbl) {
      tbl.cells.forEach(function (c) {
        var t = clean(c.text);
        if (!t || t.length > 40 || !reTest(t)) return;
        var right = tbl.cellAt(c.r, c.c + c.cs);
        if (!right || right === c) return;
        var v = numOf(right.text);
        if (!isFinite(v)) return;
        var ps = pctsIn(right.text);
        var val = ps.length ? ps[0] : v;
        if (!isFinite(val)) return;
        if (validFn && !validFn(val, right.text, t)) return;
        out.push({ value: val, header: t, cell: clean(right.text), weight: 3 });
      });
    });
    return out;
  }
  function bestPair(examC, perfC) {
    // 가중치 합 최대 + 합계 100 인 조합
    var best = null;
    examC.forEach(function (a) {
      perfC.forEach(function (b) {
        if (Math.abs(a.value + b.value - 100) < 0.01) {
          var w = a.weight + b.weight;
          if (!best || w > best.w) best = { e: a, p: b, w: w };
        }
      });
    });
    return best;
  }
  function bestValue(cands) {
    if (!cands || !cands.length) return null;
    var byVal = {};
    cands.forEach(function (c) { var k = String(c.value); if (!byVal[k] || byVal[k].weight < c.weight) byVal[k] = c; });
    var list = Object.keys(byVal).map(function (k) { return byVal[k]; });
    list.sort(function (a, b) { return b.weight - a.weight; });
    return list[0];
  }

  /* ══════════════════ ① 평가계획 검토 ══════════════════ */

  /* 평가 표(영역·반영비율)에서 행 단위로 [구분, 영역명, 비중] 뽑기 */
  function extractEvalRows(doc) {
    var rows = [];
    doc.tables.forEach(function (tbl) {
      var hd = null;
      for (var r = 0; r < tbl.rows; r++) {
        var rowCells = tbl.rowCells[r] || [];
        if (!rowCells.length) continue;
        var rt = tbl.rowTexts[r] || "";
        // 헤더 행 판별
        var cols = { kind: -1, name: -1, weight: -1, weightType: "", kindScore: 0, nameScore: 0, wScore: 0 };
        rowCells.forEach(function (c) {
          var n = hdrNorm(c.text); if (!n) return;
          var isW = 0, wType = "";
          var isEssayCol = /서논술|논술형|서술형|서·논술/.test(clean(c.text));
          if (!isEssayCol) {
            if (/반영비율|반영률|비율|비중|백분율|%/.test(n)) { isW = 3; wType = "pct"; }
            else if (/배점|점수/.test(n)) { isW = 1; wType = "score"; }
          }
          if (isW > cols.wScore) { cols.wScore = isW; cols.weight = c.c; cols.weightType = wType; }
          var isK = 0;
          if (/구분|평가종류|종류|지필수행|평가구분/.test(n)) isK = 3;
          if (isK > cols.kindScore) { cols.kindScore = isK; cols.kind = c.c; }
          var isN = 0;
          if (/평가영역|영역명|평가명|과제명|평가요소|세부영역/.test(n)) isN = 3;
          else if (/영역|과제|평가내용/.test(n)) isN = 2;
          if (isN > cols.nameScore) { cols.nameScore = isN; cols.name = c.c; }
        });
        var isHeader = cols.wScore >= 1 && (cols.kindScore >= 2 || cols.nameScore >= 2) && !/^\d+$/.test(clean(rowCells[0].text));
        // "지필평가 | ... | 60%" 같은 데이터 행이 헤더로 오인되지 않게: 비율 열 머리글은 숫자가 아니어야 함
        if (isHeader) {
          var wtxt = tbl.cellAt(r, cols.weight);
          if (wtxt && /^\s*\d+(?:\.\d+)?\s*%?\s*$/.test(clean(wtxt.text))) isHeader = false;
        }
        if (isHeader) { hd = cols; continue; }
        if (!hd) continue;
        if (/^(합계|계|총계|소계)(\||$)/.test(rt)) continue;
        // 구분
        var catText = clean((tbl.cellAt(r, hd.kind) || {}).text || "");
        var cat = "";
        if (/지필|필기/.test(catText)) cat = "exam";
        else if (/수행/.test(catText)) cat = "perf";
        if (!cat) {
          if (/지필/.test(rt) && !/수행/.test(rt)) cat = "exam";
          else if (/수행/.test(rt) && !/지필/.test(rt)) cat = "perf";
        }
        if (!cat) continue;
        var wcell = tbl.cellAt(r, hd.weight); if (!wcell) continue;
        var w = numOf(wcell.text);
        if (!isFinite(w) || w < 0 || w > 100) continue;
        var name = "";
        if (hd.name >= 0) name = clean((tbl.cellAt(r, hd.name) || {}).text || "").replace(/\n/g, " ");
        if (!name && hd.kind !== hd.name) name = catText;
        if (/^(합계|계|총계|소계)$/.test(name)) continue;
        rows.push({ cat: cat, name: name, weight: w, weightType: hd.weightType, table: tbl.index });
      }
    });
    return rows;
  }

  function analyzePlanDoc(doc, fileName) {
    var text = doc.text || "";
    var parsed = {
      kind: "plan", fileName: fileName || "평가계획.hwpx",
      grade: detectGrade(text + " " + doc.tables.map(function (t) { return t.rowTexts.join(" "); }).join(" "), fileName),
      subject: detectSubject(text, fileName),
      exam: NaN, perf: NaN, essay: NaN,
      codes: extractCodes(text),
      areas: [], areasExtracted: false,
      dPlan: NaN, dRubric: NaN, defaultsFound: [],
      special: NaN, specialTag: "",
      specialReason: "",
      notes: []
    };

    /* 1) 평가 표 행 */
    var evalRows = extractEvalRows(doc);
    var examRows = evalRows.filter(function (r) { return r.cat === "exam"; });
    var perfRows = evalRows.filter(function (r) { return r.cat === "perf"; });
    var examSum = 0, perfSum = 0;
    examRows.forEach(function (r) { examSum += r.weight; });
    perfRows.forEach(function (r) { perfSum += r.weight; });
    var totalSum = examSum + perfSum;

    var examC = [], perfC = [];
    if (examRows.length) examC.push({ value: examSum, weight: 5, src: "표 합계" });
    if (perfRows.length) perfC.push({ value: perfSum, weight: 5, src: "표 합계" });

    /* 2) 머리글 열 아래 값 (지필평가 비율 / 수행평가 비율) */
    headerColumnValues(doc, function (t) { return /지필|필기/.test(t) && /비율|율|%|배점|점수/.test(t) && !/수행/.test(t); }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { examC.push(x); });
    headerColumnValues(doc, function (t) { return /수행/.test(t) && /비율|율|%|배점|점수/.test(t) && !/지필/.test(t); }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { perfC.push(x); });
    /* 3) 라벨 | 값 (예: "지필 반영비율 | 60%") */
    rowLabelValues(doc, function (t) { return /^(지필(?:평가)?(?: ?반영 ?비율| ?비율| ?비중)?|필기(?:평가)?)$/.test(flat(t)); }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { examC.push(x); });
    rowLabelValues(doc, function (t) { return /^(수행(?:평가)?(?: ?반영 ?비율| ?비율| ?비중)?)$/.test(flat(t)); }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { perfC.push(x); });

    /* 4) 같은 행 안의 % / 문장 패턴 */
    rowPctCandidates(doc, function (rt) { return /지필|필기/.test(rt) && !/수행/.test(rt); }).forEach(function (x) { examC.push(x); });
    rowPctCandidates(doc, function (rt) { return /수행/.test(rt) && !/지필/.test(rt); }).forEach(function (x) { perfC.push(x); });
    var mPair = text.match(/지필(?:평가)?[^\d\n]{0,12}?(\d{1,3}(?:\.\d+)?)\s*%?[^\d\n]{0,10}?수행(?:평가)?[^\d\n]{0,12}?(\d{1,3}(?:\.\d+)?)\s*%?/)
      || flat(text).match(/지필(?:평가)?(\d{1,3}(?:\.\d+)?)%?수행(?:평가)?(\d{1,3}(?:\.\d+)?)%?/);
    if (mPair) {
      var pe = parseFloat(mPair[1]), pp = parseFloat(mPair[2]);
      if (pe <= 100 && pp <= 100) { examC.push({ value: pe, weight: 6, src: "문장" }); perfC.push({ value: pp, weight: 6, src: "문장" }); }
    }
    var mE = text.match(/지필(?:평가)?[^\d%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/) || flat(text).match(/지필(?:평가)?(\d{1,3}(?:\.\d+)?)%/);
    if (mE) examC.push({ value: parseFloat(mE[1]), weight: 3, src: "문장%" });
    var mP = text.match(/수행(?:평가)?[^\d%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/) || flat(text).match(/수행(?:평가)?(\d{1,3}(?:\.\d+)?)%/);
    if (mP) perfC.push({ value: parseFloat(mP[1]), weight: 3, src: "문장%" });

    examC = examC.filter(function (x) { return x.value >= 0 && x.value <= 100; });
    perfC = perfC.filter(function (x) { return x.value >= 0 && x.value <= 100; });
    var pair = bestPair(examC, perfC);
    if (pair) { parsed.exam = pair.e.value; parsed.perf = pair.p.value; }
    else {
      if (totalSum === 100 && (examRows.length || perfRows.length)) { parsed.exam = examSum; parsed.perf = perfSum; }
      else {
        var be = bestValue(examC), bp = bestValue(perfC);
        if (be) parsed.exam = be.value;
        if (bp) parsed.perf = bp.value;
      }
    }
    // 표에서 한쪽만 찾고 다른 쪽 문장% 가 없으면: 합 100 으로 자동 추정하지 않는다(문서에 적힌 값만 신뢰)

    /* 5) 서·논술형 비율 */
    var essayC = [];
    headerColumnValues(doc, function (t) { return /서\s*[·ㆍ・.]?\s*논술|논술형|서술형/.test(t); }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { essayC.push(x); });
    rowLabelValues(doc, function (t) { return /서\s*[·ㆍ・.]?\s*논술|논술형|서술형/.test(t) && t.length <= 30; }, function (v) { return v >= 0 && v <= 100; })
      .forEach(function (x) { essayC.push(x); });
    doc.tables.forEach(function (tbl) {
      tbl.rowTexts.forEach(function (rt) {
        if (!/서\s*[·ㆍ・.]?\s*논술|논술형|서술형/.test(rt)) return;
        pctsIn(rt).forEach(function (v) { if (v >= 0 && v <= 100) essayC.push({ value: v, weight: 3, src: "행%" }); });
      });
    });
    var mEs = text.match(/(?:서\s*[·ㆍ・.]?\s*논술(?:형)?|논술형|서술형)[^\d%\n]{0,24}?(\d{1,3}(?:\.\d+)?)\s*%/)
      || text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*[^\d\n]{0,12}?(?:서\s*[·ㆍ・.]?\s*논술|논술형|서술형)/);
    if (mEs) {
      var mv = parseFloat(mEs[1]);
      if (mv >= 0 && mv <= 100) essayC.push({ value: mv, weight: 4, src: "문장" });
    }
    var be2 = bestValue(essayC); if (be2) parsed.essay = be2.value;

    /* 6) 수행 영역 + 과목 특례 (표의 영역별 비중 합) */
    var names = perfRows.map(function (r) { return r.name; }).filter(function (n) { return n && !/^(수행|수행평가)$/.test(flat(n)); });
    // 중복(같은 영역명이 시기별로 반복) 제거하되, 비중은 합산
    var byName = {};
    perfRows.forEach(function (r, i) {
      var nm = clean(r.name).replace(/\n/g, " ");
      if (!nm || /^(수행|수행평가)$/.test(flat(nm))) nm = nm || ("영역 " + (i + 1));
      if (!byName[nm]) byName[nm] = { name: nm, weight: 0 };
      byName[nm].weight += r.weight;
    });
    parsed.areas = Object.keys(byName).map(function (k) { return byName[k]; });
    parsed.areasExtracted = parsed.areas.length > 0;
    if (!parsed.areasExtracted) {
      // "수행평가 영역 | 탐구 보고서, 실험 수행" 라벨-값 형태
      doc.tables.forEach(function (tbl) {
        tbl.cells.forEach(function (c) {
          var f = flat(c.text);
          if (!/^수행(?:평가)?영역(?:및비율|및배점)?$/.test(f)) return;
          var right = tbl.cellAt(c.r, c.c + c.cs);
          var below = tbl.cellAt(c.r + c.rs, c.c);
          [right, below].forEach(function (t) {
            if (!t || t === c) return;
            var parts = clean(t.text).split(/[,\n、·/]+|\s*\d+\)\s*/).map(clean).filter(Boolean);
            parts.forEach(function (p) { if (p.length > 1 && !/^\d+$/.test(p)) parsed.areas.push({ name: p, weight: 0 }); });
          });
        });
      });
      if (parsed.areas.length) parsed.areasExtracted = true;
    }

    var totalPerfW = perfRows.reduce(function (a, r) { return a + r.weight; }, 0);
    function areaWeightPct(re) {
      if (!perfRows.length || !totalPerfW) return NaN;
      var w = 0;
      perfRows.forEach(function (r) { if (re.test(r.name)) w += r.weight; });
      return w / totalPerfW * 100;
    }
    var subjId = parsed.subject;
    if (subjId === "과학") {
      var explicit = headerColumnValues(doc, function (t) { return /실험/.test(t) && /수행|비중|비율/.test(t); }, function (v) { return v >= 0 && v <= 100; })[0];
      if (!explicit) {
        var mSp = text.match(/실험\s*관련[^\n%]{0,20}?(\d{1,3}(?:\.\d+)?)\s*%/)
          || text.match(/실험[^\n%]{0,16}?(?:비중|비율)[^\n%]{0,10}?(\d{1,3}(?:\.\d+)?)\s*%/);
        if (mSp) explicit = { value: parseFloat(mSp[1]) };
      }
      var calc = areaWeightPct(/실험|실습/);
      if (explicit) { parsed.special = explicit.value; parsed.specialReason = "문서에 적힌 실험 관련 수행평가 비중"; }
      else if (isFinite(calc)) { parsed.special = Math.round(calc * 10) / 10; parsed.specialReason = "수행평가 영역 중 실험 관련 영역 비중 합 " + trimNum(parsed.special) + "%"; }
      parsed.specialTag = "실험 수행 " + (isFinite(parsed.special) ? trimNum(parsed.special) + "%" : "비중");
    } else if (subjId === "국어") {
      var explicitK = headerColumnValues(doc, function (t) { return /(한\s*권\s*읽기|독서)/.test(t) && /수행|비중|비율/.test(t); }, function (v) { return v >= 0 && v <= 100; })[0];
      if (!explicitK) {
        var mSk = text.match(/(?:한\s*권\s*읽기|독서\s*활동|독서)[^\n%]{0,24}?(?:비중|비율)[^\n%]{0,10}?(\d{1,3}(?:\.\d+)?)\s*%/)
          || text.match(/(?:전체\s*수행평가의|수행평가의)\s*(\d{1,3}(?:\.\d+)?)\s*%[^\n]{0,10}?(?:한\s*권\s*읽기|독서)/);
        if (mSk) explicitK = { value: parseFloat(mSk[1]) };
      }
      var calcK = areaWeightPct(/한\s*권\s*읽기|독서|책\s*읽기/);
      if (explicitK) { parsed.special = explicitK.value; parsed.specialReason = "문서에 적힌 한 학기 한 권 읽기 비중"; }
      else if (isFinite(calcK)) { parsed.special = Math.round(calcK * 10) / 10; parsed.specialReason = "수행평가 영역 중 한 학기 한 권 읽기 영역 비중 합 " + trimNum(parsed.special) + "%"; }
      parsed.specialTag = "한 권 읽기 " + (isFinite(parsed.special) ? trimNum(parsed.special) + "%" : "비중");
    } else if (subjId === "영어") {
      var explicitE = headerColumnValues(doc, function (t) { return /듣기/.test(t) && /수행|비중|비율/.test(t); }, function (v) { return v >= 0 && v <= 100; })[0];
      if (!explicitE) {
        var mSe = text.match(/(?:영어\s*)?듣기(?:능력\s*평가)?[^\n%]{0,16}?(?:비중|비율)[^\n%]{0,10}?(\d{1,3}(?:\.\d+)?)\s*%/)
          || text.match(/(\d{1,3}(?:\.\d+)?)\s*%\s*이내[^\n]{0,20}?듣기/);
        if (mSe) explicitE = { value: parseFloat(mSe[1]) };
      }
      var calcE = areaWeightPct(/듣기/);
      if (explicitE) { parsed.special = explicitE.value; parsed.specialReason = "문서에 적힌 영어듣기능력평가 비중"; }
      else if (isFinite(calcE)) { parsed.special = Math.round(calcE * 10) / 10; parsed.specialReason = "수행평가 영역 중 듣기 영역 비중 합 " + trimNum(parsed.special) + "%"; }
      else if (perfRows.length) { parsed.special = 0; parsed.specialReason = "수행평가 표에 듣기 영역 없음(0%)"; }
      parsed.specialTag = "듣기 " + (isFinite(parsed.special) ? trimNum(parsed.special) + "%" : "비중");
    }

    /* 7) 미제출자 기본점수 */
    var defs = [];
    var defRe = /미제출|미\s*제출/g;
    var lines = doc.text.split("\n");
    lines.forEach(function (ln) {
      if (!/미제출/.test(ln)) return;
      var nums = [];
      var re = /(\d{1,3})\s*점/g, mm;
      while ((mm = re.exec(ln))) nums.push(parseFloat(mm[1]));
      if (!nums.length) {
        // "미제출자 기본점수 | 30" 같은 표 행 — 점 글자 없이 숫자만
        var parts = ln.split("|").map(clean);
        if (parts.length >= 2) {
          parts.forEach(function (p) { if (/^\d{1,3}$/.test(p)) nums.push(parseFloat(p)); });
        }
      }
      nums.forEach(function (v) { if (v >= 0 && v <= 100) defs.push(v); });
    });
    doc.tables.forEach(function (tbl) {
      tbl.cells.forEach(function (c) {
        if (!/미제출/.test(clean(c.text))) return;
        [tbl.cellAt(c.r, c.c + c.cs), tbl.cellAt(c.r + c.rs, c.c)].forEach(function (t) {
          if (!t || t === c) return;
          if (/점|기본점수/.test(clean(c.text) + " " + clean(t.text))) {
            var v = numOf(t.text); if (isFinite(v) && v >= 0 && v <= 100) defs.push(v);
          }
        });
      });
    });
    defs = defs.filter(function (v, i, a) { return a.indexOf(v) === i; });
    parsed.defaultsFound = defs;
    if (defs.length === 1) { parsed.dPlan = defs[0]; parsed.dRubric = defs[0]; }
    else if (defs.length >= 2) {
      // 서로 다른 값이 있으면 불일치로 보이도록 첫 값과 다른 값을 넣음
      var diffV = null; for (var di = 1; di < defs.length; di++) if (defs[di] !== defs[0]) { diffV = defs[di]; break; }
      if (diffV != null) { parsed.dPlan = defs[0]; parsed.dRubric = diffV; } else { parsed.dPlan = defs[0]; parsed.dRubric = defs[0]; }
    }

    parsed.missing = {
      sum: !isFinite(parsed.exam) || !isFinite(parsed.perf),
      perf: !isFinite(parsed.perf),
      areas: !parsed.areasExtracted,
      codes: parsed.codes.length === 0,
      essay: !isFinite(parsed.essay),
      defaults: !isFinite(parsed.dPlan) || !isFinite(parsed.dRubric),
      special: !!(validSubject(subjId) && E.getSubject(subjId).special && !isFinite(parsed.special))
    };
    return parsed;
  }

  var PLAN_UNKNOWN_MSG = {
    sum: "문서에서 지필·수행 반영비율을 찾지 못했습니다. 반영비율 합계가 100%인지 직접 확인해 주세요.",
    perf: "문서에서 수행평가 비율을 찾지 못했습니다. 수행평가가 40% 이상인지 직접 확인해 주세요.",
    areas: "문서에서 수행평가 영역을 찾지 못했습니다. 수행평가 영역(수행만 산출 시 2개 이상)을 직접 확인해 주세요.",
    codes: "문서에서 성취기준 코드를 찾지 못했습니다. 2022 개정 성취기준 코드([9과01-01] 형식)를 직접 확인해 주세요.",
    essay: "문서에서 서·논술형 비율을 찾지 못했습니다. 지필 만점의 40% 이상인지 직접 확인해 주세요.",
    defaults: "문서에서 미제출자 기본점수를 찾지 못했습니다. 평가계획서와 채점기준표의 기본점수가 같은지 직접 확인해 주세요.",
    special: "문서에서 과목별 필수 수행평가 비중을 찾지 못했습니다. 시행지침 기준에 맞는지 직접 확인해 주세요."
  };

  function planInputOf(parsed) {
    return {
      grade: parsed.grade || "", subject: validSubject(parsed.subject) || "기타",
      exam: isNum(parsed.exam) ? parsed.exam : "", perf: isNum(parsed.perf) ? parsed.perf : "",
      essay: isNum(parsed.essay) ? parsed.essay : "",
      codes: (parsed.codes || []).join(", "),
      areas: (parsed.areas || []).map(function (a) { return a.name; }).join(", "),
      dPlan: isNum(parsed.dPlan) ? parsed.dPlan : "", dRubric: isNum(parsed.dRubric) ? parsed.dRubric : "",
      special: isNum(parsed.special) ? parsed.special : "",
      diff: { easy: "", normal: "", hard: "" }, items: []
    };
  }

  function planCheckTag(c, parsed) {
    switch (c.id) {
      case "sum": return "반영비율 합계";
      case "perf": return "수행 " + (isNum(parsed.perf) ? trimNum(parsed.perf) + "%" : "비율");
      case "areas": return "수행 영역 " + ((parsed.areas || []).length) + "개";
      case "codes": return "성취기준 코드";
      case "essay": return "서·논술형 " + (isNum(parsed.essay) ? trimNum(parsed.essay) + "%" : "비율");
      case "defaults": return "미제출자 " + (isNum(parsed.dPlan) ? trimNum(parsed.dPlan) : "–") + (isNum(parsed.dRubric) && parsed.dRubric !== parsed.dPlan ? "/" + trimNum(parsed.dRubric) : "") + "점";
      case "special": return parsed.specialTag || "과목 특례";
    }
    return c.label;
  }

  function planResult(parsed) {
    var input = planInputOf(parsed);
    var rv = E.reviewPlan(input);
    var checks = rv.groups[0].checks.map(function (c) {
      return { id: c.id, group: c.group, label: c.label, ok: c.ok, value: c.value, detail: c.detail, short: c.short, guide: c.guide, source: c.source, unknown: false };
    });
    var miss = parsed.missing || {};
    checks.forEach(function (c) {
      if (!c.ok && miss[c.id]) {
        c.unknown = true;
        c.detail = "문서에서 이 항목을 자동으로 찾지 못했습니다 — '직접 확인·수정'에서 값을 넣으면 바로 다시 검사합니다.";
        c.guide = PLAN_UNKNOWN_MSG[c.id] || "문서에서 해당 항목을 자동으로 찾지 못했습니다. 직접 확인해 주세요.";
        c.short = "문서에서 자동으로 찾지 못함 — 직접 확인";
        c.value = "자동 추출 없음";
      }
    });
    var definite = checks.filter(function (c) { return !c.ok && !c.unknown; });
    var unknown = checks.filter(function (c) { return !c.ok && c.unknown; });
    var passed = checks.filter(function (c) { return c.ok; }).length;
    var status = definite.length ? "fail" : unknown.length ? "check" : "pass";
    var parts = definite.map(function (c) { return planCheckTag(c, parsed); });
    if (unknown.length) parts.push("확인 필요: " + unknown.map(function (c) { return planCheckTag(c, parsed); }).join(", "));
    var summary = status === "pass" ? checks.length + "항목 모두 통과" : parts.join(" · ");
    return {
      kind: "plan", parsed: parsed, input: input, checks: checks, total: checks.length, passed: passed,
      failed: definite, unknown: unknown, status: status, summary: summary
    };
  }

  function planGuide(parsed, res) {
    var title = (parsed.grade || "학년 미상") + " " + (validSubject(parsed.subject) || "과목 미상");
    var lines = [];
    lines.push("[평가계획 검토 결과] " + title + " · " + parsed.fileName);
    lines.push("");
    if (res.status === "pass") {
      lines.push("자동 검증 " + res.total + "항목을 모두 통과했습니다. 평가계획 제출을 진행해 주세요.");
      return lines.join("\n");
    }
    if (res.failed.length) {
      lines.push("수정이 필요한 항목 " + res.failed.length + "건 (전체 " + res.total + "항목 중 " + res.passed + "항목 통과)");
      res.failed.forEach(function (c, i) {
        lines.push((i + 1) + ") [평가계획] " + c.label + " — " + c.value);
        lines.push("   → " + c.guide);
      });
    }
    if (res.unknown.length) {
      if (res.failed.length) lines.push("");
      lines.push("확인 필요(문서에서 자동 판독 불가) " + res.unknown.length + "건: " + res.unknown.map(function (c) { return c.label; }).join(", "));
      res.unknown.forEach(function (c) { lines.push("   - " + c.guide); });
    }
    lines.push("");
    lines.push("확인 완료: " + res.checks.filter(function (c) { return c.ok; }).map(function (c) { return c.label; }).join(", "));
    lines.push("※ 이 문구는 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    lines.push("근거: 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침 · 주례중학교 고사원안 검토 확인사항");
    return lines.join("\n");
  }

  /* ══════════════════ ② 고사원안 검토 ══════════════════ */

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
    var cols = { no: -1, diff: -1, pts: -1, type: -1, code: -1 };
    rowCells.forEach(function (c) {
      var n = hdrNorm(c.text); if (!n) return;
      if (/난이도|곤란도/.test(n)) { if (cols.diff < 0) cols.diff = c.c; return; }
      if (/배점|만점|점수/.test(n)) { if (cols.pts < 0) cols.pts = c.c; return; }
      if (/문항유형|유형|형태/.test(n)) { if (cols.type < 0) cols.type = c.c; return; }
      if (/성취기준/.test(n)) { if (cols.code < 0) cols.code = c.c; return; }
      if (/문항번호|번호|문항/.test(n)) { if (cols.no < 0) cols.no = c.c; return; }
    });
    if (cols.diff >= 0 && cols.pts >= 0) return cols;
    return null;
  }

  function extractBlueprintItems(doc) {
    var items = [], seen = {}, skipped = 0, tables = 0;
    doc.tables.forEach(function (tbl) {
      var hd = null;
      for (var r = 0; r < tbl.rows; r++) {
        var h = detectBlueprintHeader(tbl, r);
        if (h) { hd = h; tables++; continue; }
        if (!hd) continue;
        var rt = tbl.rowTexts[r] || "";
        if (/^(합계|계|총계|소계)(\||$)/.test(rt)) continue;
        var noCell = hd.no >= 0 ? tbl.cellAt(r, hd.no) : null;
        var noText = clean(noCell ? noCell.text : "");
        var noDigits = noText.match(/\d+/);
        var no;
        if (noDigits && !/합계|평균|계/.test(noText)) no = parseInt(noDigits[0], 10);
        else if (hd.no < 0) no = items.length + 1;
        else continue;
        var diffCell = tbl.cellAt(r, hd.diff);
        var lvl = diffCell ? diffLevelOf(diffCell.text) : null;
        var ptsCell = tbl.cellAt(r, hd.pts);
        var pts = ptsCell ? numOf(ptsCell.text) : NaN;
        if (!lvl || !isFinite(pts) || pts <= 0 || pts > 100) { skipped++; continue; }
        var key = String(no);
        if (seen[key]) { continue; }
        seen[key] = 1;
        var type = hd.type >= 0 ? clean((tbl.cellAt(r, hd.type) || {}).text || "") : "";
        var code = hd.code >= 0 ? clean((tbl.cellAt(r, hd.code) || {}).text || "") : "";
        items.push({ no: no, p: pts, lvl: lvl, type: type, code: code });
      }
    });
    return { items: items, tables: tables, skipped: skipped };
  }

  function statedDifficulty(text) {
    var t = flat(text);
    var m = t.match(/쉬움[^\d]{0,10}(\d{1,3}(?:\.\d+)?)%?[^\d]{0,30}?보통[^\d]{0,10}(\d{1,3}(?:\.\d+)?)%?[^\d]{0,30}?어려움[^\d]{0,10}(\d{1,3}(?:\.\d+)?)/);
    if (m) return { easy: parseFloat(m[1]), normal: parseFloat(m[2]), hard: parseFloat(m[3]) };
    m = t.match(/하[^\d]{0,4}(\d{1,3})%[^\d]{0,20}?중[^\d]{0,4}(\d{1,3})%[^\d]{0,20}?상[^\d]{0,4}(\d{1,3})%/);
    if (m) return { easy: parseFloat(m[1]), normal: parseFloat(m[2]), hard: parseFloat(m[3]) };
    return null;
  }

  function analyzeExamDoc(doc, fileName) {
    var text = doc.text || "";
    var bp = extractBlueprintItems(doc);
    var items = bp.items;
    var stated = statedDifficulty(text);
    var parsed = {
      kind: "exam", fileName: fileName || "고사원안.hwpx",
      grade: detectGrade(text + " " + doc.tables.map(function (t) { return t.rowTexts.join(" "); }).join(" "), fileName),
      subject: detectSubject(text, fileName),
      examName: detectExamName(text),
      items: items, itemTables: bp.tables, skipped: bp.skipped,
      stated: stated, dist: null, countDist: null,
      diff: { easy: NaN, normal: NaN, hard: NaN }, byPoint: []
    };
    if (items.length) {
      var sum = 0, e = 0, n = 0, h = 0, ce = 0, cn = 0, ch = 0;
      items.forEach(function (it) { sum += it.p; if (it.lvl === "e") { e += it.p; ce++; } else if (it.lvl === "n") { n += it.p; cn++; } else { h += it.p; ch++; } });
      var ep = Math.round(e / sum * 1000) / 10, np = Math.round(n / sum * 1000) / 10;
      var hp = Math.round((100 - ep - np) * 10) / 10;
      if (hp < 0 && hp > -0.2) hp = 0;
      parsed.diff = { easy: ep, normal: np, hard: hp, sum: sum, count: items.length };
      parsed.dist = { easy: ep, normal: np, hard: hp };
      parsed.countDist = { easy: ce / items.length * 100, normal: cn / items.length * 100, hard: ch / items.length * 100, ce: ce, cn: cn, ch: ch };
      var byP = {};
      items.forEach(function (it) { if (!byP[it.p]) byP[it.p] = { p: it.p, e: 0, n: 0, h: 0 }; byP[it.p][it.lvl]++; });
      parsed.byPoint = Object.keys(byP).map(Number).sort(function (a, b) { return a - b; }).map(function (p) { return byP[p]; });
    } else if (stated) {
      parsed.diff = { easy: stated.easy, normal: stated.normal, hard: stated.hard };
    }
    parsed.missing = {
      difficulty: !isFinite(parsed.diff.easy) || !isFinite(parsed.diff.normal) || !isFinite(parsed.diff.hard),
      reverse: items.length === 0
    };
    return parsed;
  }

  var EXAM_UNKNOWN_MSG = {
    difficulty: "문서에서 난이도 비율을 찾지 못했습니다. 문항정보표(난이도·배점 열)가 있는 .hwpx인지, 쉬움:보통:어려움 = 3:5:2인지 직접 확인해 주세요.",
    reverse: "문서에서 문항별 난이도·배점을 찾지 못해 역배점을 확인하지 못했습니다. 문항정보표의 난이도·배점 열을 직접 확인해 주세요."
  };

  function examInputOf(parsed) {
    var diff = parsed.diff || {};
    var items = parsed.byPoint && parsed.byPoint.length ? parsed.byPoint : (parsed.items || []);
    var rows = [];
    var byP = {};
    items.forEach(function (it) {
      if (it && typeof it.p === "number" && (it.e != null && it.n != null && it.h != null)) {
        if (!byP[it.p]) byP[it.p] = { p: it.p, e: 0, n: 0, h: 0 };
        byP[it.p].e += Number(it.e) || 0; byP[it.p].n += Number(it.n) || 0; byP[it.p].h += Number(it.h) || 0;
      }
    });
    rows = Object.keys(byP).map(function (k) { return byP[k]; }).sort(function (a, b) { return a.p - b.p; });
    return {
      grade: parsed.grade || "", subject: validSubject(parsed.subject) || "기타",
      exam: 0, perf: 0, essay: 0, codes: "", areas: "", dPlan: "", dRubric: "", special: "",
      diff: { easy: isNum(diff.easy) ? diff.easy : "", normal: isNum(diff.normal) ? diff.normal : "", hard: isNum(diff.hard) ? diff.hard : "" },
      items: rows
    };
  }

  function examCheckTag(c, parsed) {
    if (c.id === "difficulty") {
      var d = parsed.diff || {};
      return "난이도 " + (isNum(d.easy) ? trimNum(d.easy) + ":" + trimNum(d.normal) + ":" + trimNum(d.hard) : "미상");
    }
    return "역배점";
  }

  function examResult(parsed) {
    var input = examInputOf(parsed);
    var rv = E.reviewPlan(input);
    var checks = rv.groups[1].checks.map(function (c) {
      return { id: c.id, group: c.group, label: c.label, ok: c.ok, value: c.value, detail: c.detail, short: c.short, guide: c.guide, source: c.source, unknown: false };
    });
    var miss = parsed.missing || {};
    checks.forEach(function (c) {
      if (!c.ok && miss[c.id]) {
        c.unknown = true;
        c.detail = "문서에서 이 항목을 자동으로 찾지 못했습니다 — '직접 확인·수정'에서 값을 넣으면 바로 다시 검사합니다.";
        c.guide = EXAM_UNKNOWN_MSG[c.id] || "문서에서 해당 항목을 자동으로 찾지 못했습니다. 직접 확인해 주세요.";
        c.short = "문서에서 자동으로 찾지 못함 — 직접 확인";
        c.value = "자동 추출 없음";
      }
    });
    var definite = checks.filter(function (c) { return !c.ok && !c.unknown; });
    var unknown = checks.filter(function (c) { return !c.ok && c.unknown; });
    var passed = checks.filter(function (c) { return c.ok; }).length;
    var status = definite.length ? "fail" : unknown.length ? "check" : "pass";
    var parts = definite.map(function (c) { return examCheckTag(c, parsed); });
    if (unknown.length) parts.push("확인 필요: " + unknown.map(function (c) { return examCheckTag(c, parsed); }).join(", "));
    var summary = status === "pass" ? checks.length + "항목 모두 통과" : parts.join(" · ");
    return {
      kind: "exam", parsed: parsed, input: input, checks: checks, total: checks.length, passed: passed,
      failed: definite, unknown: unknown, status: status, summary: summary
    };
  }

  function examGuide(parsed, res) {
    var title = (parsed.grade || "학년 미상") + " " + (validSubject(parsed.subject) || "과목 미상");
    var lines = [];
    lines.push("[고사원안 검토 결과] " + title + " · " + parsed.fileName);
    lines.push("");
    if (res.status === "pass") {
      lines.push("자동 검증 " + res.total + "항목을 모두 통과했습니다. 원안 제출을 진행해 주세요.");
      return lines.join("\n");
    }
    if (res.failed.length) {
      lines.push("수정이 필요한 항목 " + res.failed.length + "건 (전체 " + res.total + "항목 중 " + res.passed + "항목 통과)");
      res.failed.forEach(function (c, i) {
        lines.push((i + 1) + ") [고사원안] " + c.label + " — " + c.value);
        lines.push("   → " + c.guide);
      });
    }
    if (res.unknown.length) {
      if (res.failed.length) lines.push("");
      lines.push("확인 필요(문서에서 자동 판독 불가) " + res.unknown.length + "건: " + res.unknown.map(function (c) { return c.label; }).join(", "));
      res.unknown.forEach(function (c) { lines.push("   - " + c.guide); });
    }
    lines.push("");
    lines.push("확인 완료: " + res.checks.filter(function (c) { return c.ok; }).map(function (c) { return c.label; }).join(", "));
    lines.push("※ 이 문구는 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    lines.push("근거: 노션 고사원안 검토 확인사항 · 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침");
    return lines.join("\n");
  }

  /* ══════════════════ ③ 성적분석 — 점수 파일 해석 ══════════════════ */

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
    var valid = h.score >= 0 && (h.no >= 0 || h.name >= 0 || h.cls >= 0) && (h.no >= 0 || h.name >= 0 || h.cls >= 0);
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
    // 헤더 줄에서 이름 칸 머리글들만 기록(값은 읽지 않음)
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
      // 표 없이 "1반 1번 97" 줄글로만 적힌 경우
      var p = E.parseScores(doc.paragraphs.filter(function (t) { return /\d/.test(t); }).join("\n"));
      if (p.rows.length) all = p.rows.slice();
    }
    return { rows: combineScores(all), sheets: [], nameCols: nameColsAll, scoreLabel: scoreLabels[0] || "" };
  }

  global.ANALYZER = {
    analyzePlanDoc: analyzePlanDoc, planResult: planResult, planGuide: planGuide,
    analyzeExamDoc: analyzeExamDoc, examResult: examResult, examGuide: examGuide,
    scoresFromXlsx: scoresFromXlsx, scoresFromCsvText: scoresFromCsvText, scoresFromHwpxDoc: scoresFromHwpxDoc,
    scoreLines: scoreLines, detectGrade: detectGrade, detectSubject: detectSubject,
    _extractCodes: extractCodes, _extractEvalRows: extractEvalRows, _extractBlueprintItems: extractBlueprintItems
  };
})(window);
