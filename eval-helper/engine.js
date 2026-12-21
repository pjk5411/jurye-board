/* 주례중학교 과정부 평가 도우미 — 계산·검증 엔진 (브라우저 로컬 전용 · 전송/저장 없음)
 *  · parseScores      : 나이스 점수(이름 없이 반·번호·점수, 탭/공백/쉼표) 붙여넣기 해석
 *  · computeStats     : 응시 인원·평균·표준편차·최고/최저·구간표(90↑~60↓)·학급별 평균/편차
 *  · buildSentences   : 교과협의록 분석/지도 대책/학급별 편차 문장 초안
 *  · reviewPlan       : 평가계획·고사원안 자동 검증 (2022 개정 고정 · 과목별 시행지침 기준)
 *  · templateValues   : 학교 원본 .hwpx {{}} 치환값 사전
 *  · 기초: 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침(노션 첨부 원문) + 노션 고사원안 검토 확인사항
 */
(function (global) {
  "use strict";

  var META = {
    year: "2027학년도", exam: "2027학년도 1학기 기말고사", grade: "1학년", subject: "과학",
    author: "과학과 담당 교사", school: "주례중학교"
  };

  var SRC = {
    perf: "시행지침 2.평가방법 다.7) (한 학기 환산점 100점 중 40점 이상 의무 반영)",
    areas: "시행지침 2.평가방법 다.11) (수행평가만으로 산출 시 최소 2개 영역 이상)",
    essay: "시행지침 2.평가방법 나.1) (국어·수학·영어·사회(역사 포함)·과학 지필 만점의 40% 이상 의무)",
    diff: "노션 고사원안 검토 확인사항 (난이도 비율 쉬움:보통:어려움 = 3:5:2 · 문항정보표 비율 합 100)",
    rev: "노션 고사원안 검토 확인사항 (역배점 금지 — 높은 배점이 어려움, 낮은 배점이 쉬움)",
    defaults: "노션 원안 검토 확인사항 (채점기준표 미제출자 점수 일치) · 시행지침 Q13"
  };

  /* ── 2027학년도 전 학년 2022 개정 고정 · 과목별 시행지침 기준 ─────────── */
  var SUBJECTS = [
    { id: "국어", code: ["9국"], essay: true,
      special: { kind: "min", name: "한 학기 한 권 읽기 독서활동", short: "한 학기 한 권 읽기", min: 25,
        inputLabel: "한 학기 한 권 읽기 비중", rule: "한 학기 한 권 읽기 독서활동을 전체 수행평가의 25% 이상 반드시 포함",
        src: "시행지침 2.평가방법 다.7)다)",
        note: "동일 시간에 학년 전체 대상의 일제식 서답형 평가는 수행평가에서 제외" } },
    { id: "수학", code: ["9수"], essay: true },
    { id: "영어", code: ["9영"], essay: true,
      special: { kind: "max", name: "영어듣기능력평가", short: "영어듣기능력평가", max: 25,
        inputLabel: "영어듣기능력평가 비중", rule: "영어듣기능력평가를 전체 수행평가의 25% 이내 포함 가능",
        src: "시행지침 2.평가방법 다.7)나)",
        note: "우리 교육청이 세부사항을 정한 전문기관과 협약에 따라 공동 실시 · 미포함(0%)도 가능" } },
    { id: "사회", code: ["9사", "9일", "9지", "9역", "9사일", "9사지"], essay: true },
    { id: "역사", code: ["9역", "9사"], essay: true },
    { id: "과학", code: ["9과"], essay: true,
      special: { kind: "min", name: "실험 관련 수행평가", short: "실험 관련 수행평가", min: 50,
        inputLabel: "실험 관련 수행평가 비중", rule: "실험 관련 수행평가를 전체 수행평가의 50% 이상 반드시 포함",
        src: "시행지침 2.평가방법 다.7)가)",
        note: "실험 과정·결과 서술 등 실험을 주제로 한 다양한 형태도 포함 · 실험실 사용이 어려워도 50% 이상" } },
    { id: "도덕", code: ["9도"], essay: false },
    { id: "기술·가정", code: ["9기가"], essay: false },
    { id: "정보", code: ["9정"], essay: false },
    { id: "체육", code: ["9체"], essay: false, note: "체육·음악·미술은 성취도만 산출" },
    { id: "음악", code: ["9음"], essay: false, note: "체육·음악·미술은 성취도만 산출" },
    { id: "미술", code: ["9미"], essay: false, note: "체육·음악·미술은 성취도만 산출" },
    { id: "진로와 직업", code: ["9진"], essay: false },
    { id: "시사토론", code: ["9시"], essay: false },
    { id: "한문", code: ["9한"], essay: false },
    { id: "기타", code: null, essay: false }
  ];
  /* 지필평가 없이 수행평가만으로 산출하는 과목(수행 100%·최소 2개 영역 이상) */
  var NO_EXAM_SUBJECTS = ["도덕", "기술·가정", "정보", "체육", "음악", "미술", "시사토론", "진로와 직업"];
  var ALL_PREFIXES = [];
  SUBJECTS.forEach(function (s) { (s.code || []).forEach(function (c) { if (ALL_PREFIXES.indexOf(c) < 0) ALL_PREFIXES.push(c); }); });

  function getSubject(id) {
    for (var i = 0; i < SUBJECTS.length; i++) if (SUBJECTS[i].id === id) return SUBJECTS[i];
    return SUBJECTS[SUBJECTS.length - 1];
  }
  function codePrefix(subj) { return subj && subj.code && subj.code.length ? subj.code[0] : "9과"; }
  function josa(word, withB, withoutB) {
    var ch = String(word || "").slice(-1);
    if (!ch) return withB;
    var code = ch.charCodeAt(0);
    if (code < 0xAC00 || code > 0xD7A3) return withB;
    return ((code - 0xAC00) % 28) ? withB : withoutB;
  }
  function sampleCodes(id) {
    var s = getSubject(id);
    if (!s.code) return "[9과01-01], [9과01-02]";
    var p = s.code[0];
    return "[" + p + "01-01], [" + p + "01-02], [" + p + "01-03]";
  }

  /* 과목별 적용 기준 카드 (오른쪽 '적용 기준' 카드) */
  function subjectCard(id) {
    var s = getSubject(id);
    var lines = [];
    lines.push({ text: "수행평가 결과는 한 학기 환산점 100점 중 40점 이상 의무 반영", src: "시행지침 2.평가방법 다.7)" });
    lines.push({ text: "수행평가만으로 성적을 산출하는 경우 최소 2개 영역 이상 실시", src: "시행지침 2.평가방법 다.11)" });
    if (s.special) {
      lines.push({ text: s.special.rule + (s.special.kind === "max" ? "" : ""), src: s.special.src, strong: true });
      if (s.special.note) lines.push({ text: s.special.note, src: "참고", soft: true });
    } else {
      lines.push({ text: "이 과목만의 추가 수행평가 비중 기준은 시행지침에 없습니다 — 공통 기준만 적용", src: "시행지침 2.평가방법 다.7) 가)~다)", soft: true });
    }
    lines.push({
      text: s.essay ? "서·논술형 문항: 지필평가 만점의 40% 이상 의무 반영 (완성형·단답형 제외)"
                    : "서·논술형 문항: 반영 여부·비율을 교과협의회에서 결정",
      src: "시행지침 2.평가방법 나.1)"
    });
    if (s.note) lines.push({ text: s.note, src: "참고", soft: true });
    return { title: s.id + "과 적용 기준", subject: s.id, lines: lines };
  }

  /* ── 예시 점수 붙여넣기 원문 만들기 ───────────────────────── */
  function sampleText() {
    var sc = global.SAMPLE_SCORES || {}, out = [];
    Object.keys(sc).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (cls) {
      sc[cls].forEach(function (score, i) {
        out.push(cls + "반 " + (i + 1) + "번 " + score);
      });
    });
    return out.join("\n");
  }

  /* ── 붙여넣기 해석 (탭·공백·쉼표·하이픈 모두) ─────────────── */
  function parseScores(text) {
    var rows = [], bad = 0, badLines = [], lines = String(text || "").split(/\r?\n/);
    lines.forEach(function (raw) {
      var line = raw.replace(/\u00a0/g, " ").trim();
      if (!line) return;
      if (!/\d/.test(line)) return;                                   // 머리글 줄 등은 조용히 무시
      line = line.replace(/(\d)\s*[-–~]\s*(\d)/g, "$1 $2");           // 1-01 87 → 1 01 87
      var nums = (line.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      var cls, no, score;
      if (nums.length >= 3) { cls = nums[0]; no = nums[1]; score = nums[nums.length - 1]; }
      else if (nums.length === 2) { cls = 0; no = nums[0]; score = nums[1]; }
      else { bad++; badLines.push(line.slice(0, 30)); return; }
      if (!isFinite(score) || score < 0 || score > 100) { bad++; badLines.push(line.slice(0, 30)); return; }
      if (cls > 30) { no = cls; cls = 0; }                             // 반 없이 번호가 큰 경우
      rows.push({ cls: cls, no: no, score: score });
    });
    return { rows: rows, bad: bad, badLines: badLines };
  }

  /* ── 통계 ─────────────────────────────────────────────────── */
  function bandDefs() {
    return [
      { key: "90", label: "90점 이상", test: function (s) { return s >= 90; } },
      { key: "80", label: "80~89점", test: function (s) { return s >= 80 && s < 90; } },
      { key: "70", label: "70~79점", test: function (s) { return s >= 70 && s < 80; } },
      { key: "60", label: "60~69점", test: function (s) { return s >= 60 && s < 70; } },
      { key: "50", label: "60점 미만", test: function (s) { return s < 60; } }
    ];
  }

  function computeStats(rows) {
    var n = rows.length;
    if (!n) return null;
    var sum = 0, max = -Infinity, min = Infinity;
    rows.forEach(function (r) { sum += r.score; if (r.score > max) max = r.score; if (r.score < min) min = r.score; });
    var mean = sum / n, sq = 0;
    rows.forEach(function (r) { sq += (r.score - mean) * (r.score - mean); });
    var sd = Math.sqrt(sq / n);
    var sorted = rows.map(function (r) { return r.score; }).sort(function (a, b) { return a - b; });
    var median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    var bands = bandDefs().map(function (b) {
      var c = 0;
      rows.forEach(function (r) { if (b.test(r.score)) c++; });
      return { key: b.key, label: b.label, n: c, pct: c / n * 100 };
    });
    var byCls = {};
    rows.forEach(function (r) {
      var k = r.cls > 0 ? String(r.cls) : "?";
      (byCls[k] = byCls[k] || []).push(r.score);
    });
    var classes = Object.keys(byCls).sort(function (a, b) {
      if (a === "?") return 1; if (b === "?") return -1; return Number(a) - Number(b);
    }).map(function (k) {
      var arr = byCls[k], s = 0;
      arr.forEach(function (v) { s += v; });
      var m = s / arr.length;
      return { cls: k === "?" ? "반 미상" : k + "반", n: arr.length, mean: m, dev: m - mean };
    });
    return { n: n, mean: mean, sd: sd, max: max, min: min, median: median, bands: bands, classes: classes };
  }

  function fmt(x, d) { return (Math.round(x * Math.pow(10, d == null ? 1 : d)) / Math.pow(10, d == null ? 1 : d)).toFixed(d == null ? 1 : d); }
  function pct(x) { return fmt(x, 1) + "%"; }
  function signed(x, d) { d = d == null ? 1 : d; var v = fmt(Math.abs(x), d); return (x > 0 ? "+" : x < 0 ? "−" : "±") + v; }

  /* ── 협의록 문장 초안 ─────────────────────────────────────── */
  function buildSentences(st, meta) {
    if (!st) return { analysis: "", action: "", gap: "" };
    meta = meta || META;
    var b = {}; st.bands.forEach(function (x) { b[x.key] = x; });
    var high = b["90"], low = b["50"], pass80 = b["90"].n + b["80"].n;
    var pass80p = (b["90"].n + b["80"].n) / st.n * 100;
    var top = st.bands.reduce(function (a, c) { return c.n > a.n ? c : a; }, st.bands[0]);
    var spread = st.sd >= 15 ? "크게" : st.sd >= 10 ? "다소 크게" : st.sd >= 5 ? "보통 수준으로" : "작게";

    var analysis = meta.exam + " " + meta.grade + " " + meta.subject + "의 응시 인원은 " + st.n + "명으로, 전체 평균 " +
      fmt(st.mean) + "점, 표준편차 " + fmt(st.sd) + "점이다. 80점 이상 학생이 " + pass80 + "명(" + pct(pass80p) + ")이고 60점 미만 학생은 " +
      low.n + "명(" + pct(low.pct) + ")으로, 상위권과 하위권의 격차가 " + spread + " 나타났다. " +
      "90점 이상 고득점자는 " + high.n + "명(" + pct(high.pct) + ")이며, " + top.label + " 구간에 " + top.n + "명(" + pct(top.pct) + ")이 가장 많이 분포하였다. " +
      "최고점은 " + histFmt(st.max) + "점, 최저점은 " + histFmt(st.min) + "점이다.";

    var mid = b["60"].n;
    var under80 = b["70"].n + mid + low.n;
    var actionFirst;
    if (low.n > 0) actionFirst = "① 60점 미만 학생 " + low.n + "명을 대상으로 방과후 보충 학습을 운영하여 핵심 개념을 재지도한다. ";
    else if (mid > 0) actionFirst = "① 60점 미만 학생은 없었으나, 70점 미만 학생 " + mid + "명의 핵심 개념 정착을 확인한다. ";
    else if (under80 > 0) actionFirst = "① 60·70점 미만 학생은 없으며, 80점 미만 학생 " + b["70"].n + "명에게 보충 학습 자료를 제공한다. ";
    else actionFirst = "① 80점 미만 학생은 없으며, 심화 탐구 과제로 상위권 학습을 확장한다. ";
    var action = actionFirst +
      "② 서술형·서답형 문항의 채점 기준을 사전에 안내하고 유사 문항을 재출제하여 표현력을 기른다. " +
      "③ 단원별 오개념을 정리한 피드백지를 제공하고, 가정 통신문으로 학습 습관 관리를 안내한다.";

    var cs = st.classes.filter(function (c) { return /^\d+반$/.test(c.cls); });
    var gap = "학급별 평균은 ";
    if (cs.length >= 2) {
      var sorted = cs.slice().sort(function (a, b2) { return b2.mean - a.mean; });
      var topC = sorted[0], bot = sorted[sorted.length - 1];
      gap += topC.cls + " " + fmt(topC.mean) + "점으로 가장 높고 " + bot.cls + " " + fmt(bot.mean) + "점으로 가장 낮아 " + fmt(topC.mean - bot.mean) + "점의 차이를 보였다. ";
      var plus = cs.filter(function (c) { return c.dev >= 2.5; }).map(function (c) { return c.cls + "(" + signed(c.dev) + "점)"; });
      var minus = cs.filter(function (c) { return c.dev <= -2.0; }).map(function (c) { return c.cls + "(" + signed(c.dev) + "점)"; });
      if (plus.length) gap += "전체 평균보다 높은 학급은 " + plus.join("·") + "이며, ";
      if (minus.length) gap += "낮은 학급은 " + minus.join("·") + "으로 공통 문항 기준의 재지도가 필요하다.";
      if (!minus.length) gap += "전체 평균과의 편차가 큰 학급은 없었다.";
    } else {
      gap += "학급 정보가 없어 계산하지 못하였다.";
    }
    return { analysis: analysis, action: action, gap: gap };
  }
  function histFmt(x) { return (Math.round(x * 100) / 100).toString(); }

  /* ── 성적분석 → 원본 양식 {{}} 치환값 사전 ─────────────────── */
  function templateValues(st, sent, meta, date) {
    meta = meta || META;
    var v = {
      교과: meta.subject, 과목: meta.subject, 학년: meta.grade, 시험명: meta.exam, 고사명: meta.exam,
      학년도: meta.year || "2027학년도", 학교: meta.school || "주례중학교", 학교명: meta.school || "주례중학교",
      작성일: date || "", 날짜: date || "", 작성자: meta.author, 담당교사: meta.author, 담당교원: meta.author,
      분석: sent.analysis, 종합분석: sent.analysis, 성적분석: sent.analysis, 총평: sent.analysis,
      지도대책: sent.action, 대책: sent.action, 지도방안: sent.action,
      학급별편차: sent.gap, 학급간편차: sent.gap, 편차: sent.gap,
      subject: meta.subject, grade: meta.grade, exam: meta.exam, year: meta.year || "2027학년도", school: meta.school || "주례중학교",
      date: date || "", author: meta.author, analysis: sent.analysis, action: sent.action, gap: sent.gap,
      클래스: ""
    };
    if (st) {
      var b = {}; st.bands.forEach(function (x) { b[x.key] = x; });
      var pass80 = b["90"].n + b["80"].n, pass80p = pass80 / st.n * 100;
      v.응시인원 = st.n + "명"; v.인원 = st.n + "명"; v.응시인원수 = st.n + "명"; v.총인원 = st.n + "명";
      v.n = String(st.n); v.mean = fmt(st.mean); v.sd = fmt(st.sd);
      v.평균 = fmt(st.mean) + "점"; v.전체평균 = fmt(st.mean) + "점"; v.과목평균 = fmt(st.mean) + "점"; v.평균점수 = fmt(st.mean) + "점";
      v.표준편차 = fmt(st.sd) + "점";
      v.최고 = histFmt(st.max) + "점"; v.최고점 = histFmt(st.max) + "점"; v.최고점수 = histFmt(st.max) + "점";
      v.최저 = histFmt(st.min) + "점"; v.최저점 = histFmt(st.min) + "점"; v.최저점수 = histFmt(st.min) + "점";
      v.max = histFmt(st.max); v.min = histFmt(st.min);
      v.최고최저 = "최고 " + histFmt(st.max) + "점 · 최저 " + histFmt(st.min) + "점";
      v.팔십점이상 = pass80 + "명(" + pct(pass80p) + ")"; v["80점이상"] = pass80 + "명(" + pct(pass80p) + ")";
      v.육십점미만 = b["50"].n + "명(" + pct(b["50"].pct) + ")"; v["60점미만"] = b["50"].n + "명(" + pct(b["50"].pct) + ")";
      v.구간90 = b["90"].n + "명"; v.구간80 = b["80"].n + "명"; v.구간70 = b["70"].n + "명"; v.구간60 = b["60"].n + "명"; v.구간50 = b["50"].n + "명";
      v.구간90비율 = pct(b["90"].pct); v.구간80비율 = pct(b["80"].pct); v.구간70비율 = pct(b["70"].pct); v.구간60비율 = pct(b["60"].pct); v.구간50비율 = pct(b["50"].pct);
      var cs = st.classes.filter(function (c) { return /^\d+반$/.test(c.cls); });
      v.학급수 = String(cs.length);
      v.학급요약 = cs.map(function (c) { return c.cls + " " + fmt(c.mean) + "(" + signed(c.dev) + ")"; }).join(", ");
      v.학급평균 = cs.map(function (c) { return fmt(c.mean); }).join(" / ");
      v.학급편차 = cs.map(function (c) { return signed(c.dev); }).join(" / ");
    }
    return v;
  }

  /* ── 평가계획 · 고사원안 검토 ─────────────────────────────── */
  var CODE_RE = /^\[9[가-힣A-Za-z]{1,3}\d{2}-\d{2}\]$/;

  function splitList(t) {
    return String(t || "").split(/[\n,，;；]+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function numOrNaN(x) { if (x === "" || x == null) return NaN; return Number(x); }
  function trimNum(x) { return String(Math.round(x * 100) / 100); }
  function same(a, b) { return Math.abs(a - b) < 0.001; }

  function reviewPlan(plan) {
    plan = plan || {};
    var subj = getSubject(plan.subject);
    var exam = numOrNaN(plan.exam), perf = numOrNaN(plan.perf), essay = numOrNaN(plan.essay);
    var codes = splitList(plan.codes), areas = splitList(plan.areas);
    var dPlan = numOrNaN(plan.dPlan), dRub = numOrNaN(plan.dRubric);
    var checks = [];
    function add(c, group) { c.group = group || "plan"; checks.push(c); return c; }

    /* 1. 반영비율 합계 100% */
    (function () {
      var sum = (isFinite(exam) ? exam : 0) + (isFinite(perf) ? perf : 0);
      var ok = isFinite(exam) && isFinite(perf) && same(sum, 100);
      add({
        id: "sum", label: "반영비율 합계 100%", ok: ok,
        value: "지필 " + (isFinite(exam) ? exam : "–") + "% + 수행 " + (isFinite(perf) ? perf : "–") + "% = " + trimNum(sum) + "%",
        detail: ok ? "합계가 정확히 100%입니다." : "합계가 " + trimNum(sum) + "%로 100%보다 " + trimNum(Math.abs(100 - sum)) + "%p " + (sum < 100 ? "부족합니다." : "초과합니다."),
        short: "지필·수행 비율의 합이 100%가 되도록 조정해 주세요.",
        guide: "반영비율 합계가 " + trimNum(sum) + "%입니다. 지필과 수행평가 비율의 합이 100%가 되도록 조정해 주세요.",
        source: "노션 원안 검토 확인사항 3 · 시행지침 2.평가방법 다.4)"
      });
    })();

    /* 2. 수행평가 40% 이상 */
    (function () {
      var ok = isFinite(perf) && perf >= 40;
      add({
        id: "perf", label: "수행평가 40% 이상", ok: ok,
        value: "수행 " + (isFinite(perf) ? perf : "–") + "% · 기준 40% 이상",
        detail: ok ? "기준(한 학기 환산점 100점 중 40점 이상)을 충족합니다." : (isFinite(perf) ? "기준보다 " + trimNum(40 - perf) + "%p 부족합니다." : "수행평가 비율을 입력해 주세요."),
        short: "수행평가 비율을 40% 이상으로 조정해 주세요.",
        guide: "수행평가 비율이 " + (isFinite(perf) ? perf : "–") + "%로 기준(40% 이상)에 " + (isFinite(perf) ? trimNum(40 - perf) + "%p " : "") + "미달합니다. 수행평가 결과는 한 학기 환산점 100점 중 40점 이상을 의무적으로 반영해야 하므로 비율을 40% 이상으로 조정해 주세요.",
        source: SRC.perf
      });
    })();

    /* 3. 수행 영역 2개 이상 (수행만 산출 시 필수) */
    (function () {
      var onlyPerf = isFinite(exam) && exam === 0;
      var ok, detail;
      if (onlyPerf) {
        ok = areas.length >= 2;
        detail = ok ? "수행평가만으로 성적을 산출하므로 최소 2개 영역 이상을 충족합니다." : "수행평가만으로 성적을 산출하는 경우 영역이 2개 이상이어야 합니다(현재 " + areas.length + "개).";
      } else {
        ok = areas.length >= 1;
        detail = ok ? (areas.length >= 2 ? "지필을 함께 실시하므로 영역 수 제한은 없으며, 2개 이상 편성되었습니다." : "지필을 함께 실시하므로 영역 수 제한은 없습니다(2개 이상 권장).") : "수행평가 영역을 입력해 주세요.";
      }
      add({
        id: "areas", label: onlyPerf ? "수행 영역 2개 이상 (수행만 산출)" : "수행평가 영역 (수행만 산출 시 2개 이상)", ok: ok,
        value: "수행 영역 " + areas.length + "개" + (areas.length ? " (" + areas.join(", ") + ")" : ""),
        detail: detail,
        short: "수행평가만으로 성적을 산출할 때는 수행 영역을 2개 이상으로 나누어 편성해 주세요.",
        guide: "수행평가만으로 성적을 산출하는 경우 평가 영역을 최소 2개 이상 실시해야 합니다. 현재 수행평가 영역이 " + areas.length + "개입니다. 영역을 2개 이상으로 나누어 편성해 주세요.",
        source: SRC.areas
      });
    })();

    /* 4. 성취기준 코드 형식 [9과01-01] · 과목 접두 일치 */
    (function () {
      var badFmt = [], badSubj = [];
      codes.forEach(function (c) {
        if (!CODE_RE.test(c)) { badFmt.push(c); return; }
        if (subj.code) {
          var p = c.slice(1, -6);   // [9과01-01] → 9과
          if (subj.code.indexOf(p) < 0) badSubj.push(c);
        }
      });
      var ok = codes.length > 0 && !badFmt.length && !badSubj.length;
      var detail;
      if (ok) detail = "모든 코드가 2022 개정 [" + codePrefix(subj) + "01-01" + "] 형식이며 " + subj.id + "과 코드와 맞습니다.";
      else if (!codes.length) detail = "성취기준 코드를 입력해 주세요.";
      else if (badFmt.length) detail = "형식이 맞지 않는 코드: " + badFmt.join(", ");
      else detail = "과목(" + subj.id + ")과 성취기준 코드 접두가 다릅니다: " + badSubj.join(", ");
      add({
        id: "codes", label: "성취기준 코드 형식 [" + codePrefix(subj) + "01-01" + "]", ok: ok,
        value: codes.length ? "코드 " + codes.length + "개 · " + codes.slice(0, 3).join(" ") + (codes.length > 3 ? " 외" : "") : "코드 없음",
        detail: detail,
        short: "[" + codePrefix(subj) + "01-01" + "] 형식(대괄호 포함, " + subj.id + "과 접두)으로 적어 주세요.",
        guide: (codes.length ? (badFmt.length ? "성취기준 코드 " + badFmt.join(", ") + "의 형식이 맞지 않습니다." : "성취기준 코드 " + badSubj.join(", ") + "가 " + subj.id + "과 접두([" + codePrefix(subj) + "])와 다릅니다.") : "성취기준 코드가 비어 있습니다.") +
          " 2022 개정 성취기준 코드를 '[" + codePrefix(subj) + "01-01" + "]' 형식(대괄호 포함)으로 적어 주세요.",
        source: "노션 원안 검토 확인사항 2 · 2027학년도 전 학년 2022 개정"
      });
    })();

    /* 5. 서·논술형(서답형) 비율 — 국어·수학·영어·사회·과학 지필 만점의 40% 이상 */
    (function () {
      if (subj.essay) {
        var ok = isFinite(essay) && essay >= 40;
        add({
          id: "essay", label: "서·논술형 비율 40% 이상", ok: ok,
          value: "지필 중 서·논술형 " + (isFinite(essay) ? essay : "–") + "% · 기준 40% 이상",
          detail: ok ? "지필 만점의 40% 이상 기준을 충족합니다." : (isFinite(essay) ? "기준보다 " + trimNum(40 - essay) + "%p 부족합니다." : "서·논술형 비율을 입력해 주세요."),
          short: "서·논술형 문항 배점을 지필 만점의 40% 이상으로 편성해 주세요.",
          guide: "지필평가 중 서·논술형 문항 비율이 " + (isFinite(essay) ? essay : "–") + "%로 기준(지필 만점의 40% 이상)에 " + (isFinite(essay) ? trimNum(40 - essay) + "%p " : "") + "미달합니다. " + subj.id + "과는 정기고사 지필평가에 서·논술형 문항을 포함하여 배점을 지필 만점의 40% 이상 의무 반영해야 합니다(완성형·단답형 문항 제외).",
          source: SRC.essay
        });
      } else {
        add({
          id: "essay", label: "서·논술형 비율 (교과협의회 결정)", ok: true,
          value: "지필 중 서·논술형 " + (isFinite(essay) ? essay + "%" : "–") + " · 교과협의회 결정 교과",
          detail: "이 과목은 서·논술형 문항의 반영 여부와 비율을 교과협의회에서 정합니다.",
          short: "", guide: "", source: SRC.essay
        });
      }
    })();

    /* 6. 채점기준표 미제출자 기본점수 일치 */
    (function () {
      var ok = isFinite(dPlan) && isFinite(dRub) && same(dPlan, dRub);
      var detail;
      if (!isFinite(dPlan) || !isFinite(dRub)) detail = "평가계획서와 채점기준표의 미제출자 점수를 모두 입력해 주세요.";
      else if (ok) detail = "미제출자(미응시) 점수가 두 문서에서 같습니다.";
      else detail = "평가계획서 " + trimNum(dPlan) + "점과 채점기준표 " + trimNum(dRub) + "점이 다릅니다.";
      add({
        id: "defaults", label: "미제출자 기본점수 일치", ok: ok,
        value: "평가계획서 " + (isFinite(dPlan) ? trimNum(dPlan) + "점" : "–") + " · 채점기준표 " + (isFinite(dRub) ? trimNum(dRub) + "점" : "–"),
        detail: detail,
        short: "미제출자 기본점수를 평가계획서와 채점기준표에 같은 점수로 적어 주세요.",
        guide: "미제출자(미응시) 기본점수가 평가계획서에는 " + (isFinite(dPlan) ? trimNum(dPlan) + "점" : "–") + ", 채점기준표에는 " + (isFinite(dRub) ? trimNum(dRub) + "점" : "–") + "으로 다릅니다. 두 문서의 미제출자 기본점수를 같은 점수로 맞춰 주세요. 기본점수를 0점으로 하거나 지나치게 높게 정하는 것은 바람직하지 않습니다.",
        source: SRC.defaults
      });
    })();

    /* 7. 과목별 필수 기준 (시행지침 다.7) 가)~다)) */
    (function () {
      var sp = subj.special, v = numOrNaN(plan.special);
      if (!sp) {
        add({
          id: "special", label: "과목별 추가 기준 (시행지침)", ok: true,
          value: "시행지침상 " + subj.id + "과 추가 비중 기준 없음",
          detail: "공통 기준만 적용합니다. (교과별 비중 기준은 과학·영어·국어에만 있음)",
          short: "", guide: "", source: "시행지침 2.평가방법 다.7) 가)~다)"
        });
        return;
      }
      if (sp.kind === "min") {
        var ok = isFinite(v) && v >= sp.min;
        add({
          id: "special", label: subj.id + " · " + sp.short + " " + sp.min + "% 이상", ok: ok,
          value: sp.short + " " + (isFinite(v) ? v : "–") + "% · 기준 " + sp.min + "% 이상",
          detail: ok ? "기준(전체 수행평가의 " + sp.min + "% 이상)을 충족합니다." : (isFinite(v) ? "기준보다 " + trimNum(sp.min - v) + "%p 부족합니다." : sp.short + " 비중을 입력해 주세요."),
          short: sp.short + josa(sp.short, "을", "를") + " 전체 수행평가의 " + sp.min + "% 이상으로 편성해 주세요.",
          guide: subj.id + "과는 " + sp.rule + "해야 합니다. 현재 " + (isFinite(v) ? v + "%" : "미입력") + "로 기준(전체 수행평가의 " + sp.min + "% 이상)에 " + (isFinite(v) ? trimNum(sp.min - v) + "%p " : "") + "미달합니다. " + sp.short + " 비중을 전체 수행평가의 " + sp.min + "% 이상으로 편성해 주세요.",
          source: sp.src
        });
      } else {
        var ok2 = isFinite(v) && v >= 0 && v <= sp.max;
        add({
          id: "special", label: subj.id + " · " + sp.short + " " + sp.max + "% 이내", ok: ok2,
          value: sp.short + " " + (isFinite(v) ? v : "–") + "% · 기준 " + sp.max + "% 이내",
          detail: ok2 ? (v === 0 ? "미포함(0%) — 포함하지 않아도 됩니다." : "기준(전체 수행평가의 " + sp.max + "% 이내)을 충족합니다.") : (isFinite(v) ? "기준을 " + trimNum(v - sp.max) + "%p 초과했습니다." : sp.short + " 비중을 입력해 주세요(미포함은 0)."),
          short: sp.short + " 비중을 전체 수행평가의 " + sp.max + "% 이내로 낮춰 주세요.",
          guide: subj.id + "과는 " + sp.rule + "합니다. 현재 " + (isFinite(v) ? v + "%" : "미입력") + "로 기준(전체 수행평가의 " + sp.max + "% 이내)을 " + (isFinite(v) ? trimNum(v - sp.max) + "%p " : "") + "초과했습니다. " + sp.short + " 비중을 " + sp.max + "% 이내로 조정해 주세요.",
          source: sp.src
        });
      }
    })();

    /* 8. 난이도 비율 쉬움:보통:어려움 = 3:5:2 */
    (function () {
      var d = plan.diff || {};
      var e = numOrNaN(d.easy), n = numOrNaN(d.normal), h = numOrNaN(d.hard);
      var filled = isFinite(e) && isFinite(n) && isFinite(h);
      var sum = (isFinite(e) ? e : 0) + (isFinite(n) ? n : 0) + (isFinite(h) ? h : 0);
      var tol = 5;
      var ok = filled && same(sum, 100) && Math.abs(e - 30) <= tol && Math.abs(n - 50) <= tol && Math.abs(h - 20) <= tol;
      var detail;
      if (!filled) detail = "쉬움·보통·어려움 비율을 모두 입력해 주세요.";
      else if (!same(sum, 100)) detail = "비율의 합이 " + trimNum(sum) + "%로 100%가 아닙니다.";
      else if (ok) detail = "기준 3:5:2(쉬움 30 · 보통 50 · 어려움 20%)에 ±" + tol + "%p 이내로 맞습니다.";
      else {
        var dv = [];
        if (Math.abs(e - 30) > tol) dv.push("쉬움 " + trimNum(e) + "%(기준 30±" + tol + ")");
        if (Math.abs(n - 50) > tol) dv.push("보통 " + trimNum(n) + "%(기준 50±" + tol + ")");
        if (Math.abs(h - 20) > tol) dv.push("어려움 " + trimNum(h) + "%(기준 20±" + tol + ")");
        detail = "기준(30·50·20%)에서 벗어났습니다 — " + dv.join(", ");
      }
      add({
        id: "difficulty", label: "난이도 비율 3:5:2 (쉬움·보통·어려움)", ok: ok,
        value: "쉬움 " + (isFinite(e) ? trimNum(e) : "–") + "% · 보통 " + (isFinite(n) ? trimNum(n) : "–") + "% · 어려움 " + (isFinite(h) ? trimNum(h) : "–") + "% (합 " + trimNum(sum) + "%)",
        detail: detail,
        short: "난이도 비율을 쉬움:보통:어려움 = 3:5:2(30·50·20%, ±5%p)로 조정해 주세요.",
        guide: "문항정보표의 난이도 비율이 쉬움 " + (isFinite(e) ? trimNum(e) : "–") + "%, 보통 " + (isFinite(n) ? trimNum(n) : "–") + "%, 어려움 " + (isFinite(h) ? trimNum(h) : "–") + "%입니다. 쉬움:보통:어려움 = 3:5:2(쉬움 30% · 보통 50% · 어려움 20%, 허용 ±" + tol + "%p)에 맞도록 조정해 주세요. 비율(%)의 합은 100%여야 합니다.",
        source: SRC.diff
      }, "exam");
    })();

    /* 9. 역배점 금지 — 배점별 난이도 (높은 배점=어려움, 낮은 배점=쉬움) */
    (function () {
      var rows = (plan.items || []).map(function (r) {
        return { p: numOrNaN(r.p), e: numOrNaN(r.e) || 0, n: numOrNaN(r.n) || 0, h: numOrNaN(r.h) || 0 };
      }).filter(function (r) { return isFinite(r.p) && (r.e + r.n + r.h) > 0; });
      var total = rows.reduce(function (a, r) { return a + r.e + r.n + r.h; }, 0);
      if (!total) {
        add({
          id: "reverse", label: "역배점 금지 (배점별 난이도)", ok: false,
          value: "배점별 난이도 입력 없음",
          detail: "문항정보표의 배점별 문항 수를 입력해 주세요.",
          short: "문항정보표의 배점별 난이도를 입력해 역배점을 확인해 주세요.",
          guide: "배점별 난이도가 입력되지 않아 역배점을 확인하지 못했습니다. 문항정보표의 배점(2·3·4·5점)별 문항 수를 입력해 주세요.",
          source: SRC.rev
        }, "exam");
        return;
      }
      function avg(level) {
        var sp = 0, c = 0;
        rows.forEach(function (r) { sp += r.p * r[level]; c += r[level]; });
        return c ? sp / c : null;
      }
      var mE = avg("e"), mN = avg("n"), mH = avg("h");
      var pts = rows.map(function (r) { return r.p; });
      var minP = Math.min.apply(null, pts), maxP = Math.max.apply(null, pts);
      var distinct = pts.filter(function (v, i, a) { return a.indexOf(v) === i; });
      var viol = [];
      if (mE != null && mN != null && mE > mN + 1e-9) viol.push("쉬움 평균 배점 " + fmt(mE, 1) + "점 > 보통 " + fmt(mN, 1) + "점");
      if (mN != null && mH != null && mN > mH + 1e-9) viol.push("보통 평균 배점 " + fmt(mN, 1) + "점 > 어려움 " + fmt(mH, 1) + "점");
      if (mE != null && mH != null && mE > mH + 1e-9 && !(mN != null && (mE > mN + 1e-9 || mN > mH + 1e-9))) viol.push("쉬움 평균 배점 " + fmt(mE, 1) + "점 > 어려움 " + fmt(mH, 1) + "점");
      /* 명백한 역배점: 낮은 배점(어려움) ↔ 높은 배점(쉬움) */
      var pairHit = false;
      rows.forEach(function (a) {
        rows.forEach(function (b) {
          if (a.p < b.p && a.h > 0 && b.e > 0) {
            pairHit = true;
            viol.push(trimNum(a.p) + "점(어려움) ↔ " + trimNum(b.p) + "점(쉬움)");
          }
        });
      });
      if (distinct.length > 1) {
        rows.forEach(function (r) {
          if (r.p === minP && r.h > 0) viol.push("최저 배점 " + trimNum(minP) + "점 문항이 어려움에 배치됨");
        });
      }
      viol = viol.filter(function (v, i, a) { return a.indexOf(v) === i; });
      var ok = viol.length === 0;
      var avgTxt = "쉬움 " + (mE != null ? fmt(mE, 1) + "점" : "–") + " · 보통 " + (mN != null ? fmt(mN, 1) + "점" : "–") + " · 어려움 " + (mH != null ? fmt(mH, 1) + "점" : "–") + " (평균 배점, 문항 " + total + "개 · " + trimNum(minP) + "~" + trimNum(maxP) + "점)";
      add({
        id: "reverse", label: "역배점 금지 (배점별 난이도)", ok: ok,
        value: avgTxt,
        detail: ok ? "높은 배점일수록 어려움에 배치되었습니다. 역배점이 없습니다." : "역배점 확인: " + viol.join(" / "),
        short: "높은 배점은 어려움, 중간 배점은 보통, 낮은 배점은 쉬움으로 배치해 주세요(역배점 금지).",
        guide: "역배점이 확인되었습니다 — " + viol.join(" / ") + ". 높은 배점 문항은 어려움에, 낮은 배점 문항은 쉬움에 배치해야 합니다. 예: 5점은 어려움·보통, 4점은 보통·어려움, 3점은 쉬움·보통, 2점은 어려움에 배치하지 않습니다.",
        source: SRC.rev
      }, "exam");
    })();

    var failed = checks.filter(function (c) { return !c.ok; });
    var planChecks = checks.filter(function (c) { return c.group === "plan"; });
    var examChecks = checks.filter(function (c) { return c.group === "exam"; });
    return {
      checks: checks, failed: failed, passed: checks.length - failed.length, total: checks.length,
      groups: [
        { key: "plan", title: "평가계획 검토", checks: planChecks, passed: planChecks.filter(function (c) { return c.ok; }).length, total: planChecks.length },
        { key: "exam", title: "고사원안 검토", checks: examChecks, passed: examChecks.filter(function (c) { return c.ok; }).length, total: examChecks.length }
      ]
    };
  }

  function guidanceText(plan, review) {
    var subj = getSubject(plan.subject);
    var failed = review.failed;
    var lines = [];
    lines.push("[평가계획 · 고사원안 검토 결과] 2027학년도 " + plan.grade + " " + subj.id + " · 2022 개정");
    lines.push("");
    if (!failed.length) {
      lines.push("자동 검증 " + review.total + "항목을 모두 통과했습니다. 원안 제출을 진행해 주세요.");
      return lines.join("\n");
    }
    lines.push("수정이 필요한 항목 " + failed.length + "건 (전체 " + review.total + "항목 중 " + review.passed + "항목 통과)");
    failed.forEach(function (c, i) {
      lines.push((i + 1) + ") [" + (c.group === "exam" ? "고사원안" : "평가계획") + "] " + c.label + " — " + c.value);
      lines.push("   → " + c.guide);
    });
    lines.push("");
    lines.push("확인 완료: " + review.checks.filter(function (c) { return c.ok; }).map(function (c) { return c.label; }).join(", "));
    lines.push("※ 이 문구는 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    lines.push("근거: 부산광역시교육청 2025학년도 중학교 학업성적관리 시행지침 · 주례중학교 고사원안 검토 확인사항");
    return lines.join("\n");
  }

  /* 배점별 문항표에서 난이도 비율(%) 계산 (배점 합 기준) */
  function ratioFromItems(items) {
    var s = { e: 0, n: 0, h: 0 }, tot = 0;
    (items || []).forEach(function (r) {
      var p = Number(r.p) || 0;
      s.e += p * (Number(r.e) || 0); s.n += p * (Number(r.n) || 0); s.h += p * (Number(r.h) || 0);
    });
    tot = s.e + s.n + s.h;
    if (!tot) return null;
    return { easy: Math.round(s.e / tot * 1000) / 10, normal: Math.round(s.n / tot * 1000) / 10, hard: Math.round(s.h / tot * 1000) / 10 };
  }

  global.ENGINE = {
    META: META, SRC: SRC, SUBJECTS: SUBJECTS, NO_EXAM_SUBJECTS: NO_EXAM_SUBJECTS, getSubject: getSubject, sampleCodes: sampleCodes, subjectCard: subjectCard,
    sampleText: sampleText, parseScores: parseScores, computeStats: computeStats,
    buildSentences: buildSentences, templateValues: templateValues,
    reviewPlan: reviewPlan, guidanceText: guidanceText, ratioFromItems: ratioFromItems,
    fmt: fmt, pct: pct, signed: signed
  };
})(window);
