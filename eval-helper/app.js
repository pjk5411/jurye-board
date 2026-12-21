/* 주례중학교 과정부 평가 도우미 — 화면 동작 (3개 탭 · 파일 일괄 업로드)
 *  ① 평가계획 검토(3월 초)  · ② 고사원안 검토(시험 2주 전)  · ③ 성적분석·교과협의록(시험 후)
 *  · 모든 계산·파일 처리는 이 브라우저 안에서만 합니다. 서버로 보내는 요청은 없습니다.
 *  · 올린 원본 .hwpx 교과협의록 양식만 이 브라우저 IndexedDB(localStorage 대체)에 저장하고 초기화로 지웁니다.
 *  · 점수 파일에서 이름(성명) 칸은 읽지 않고 반·번호·점수만 씁니다.
 */
(function () {
  "use strict";

  var E = window.ENGINE;
  var H = window.HWPXT;
  var X = window.HWPXX;
  var A = window.ANALYZER;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function numFmt(v) { return String(Math.round(v * 100) / 100); }
  function trimN(x) { return String(Math.round(x * 100) / 100); }
  function numStr(v) { return (typeof v === "number" && isFinite(v)) ? String(Math.round(v * 1000) / 1000) : ""; }
  function numOrNaN(s) { var t = String(s == null ? "" : s).trim(); if (!t) return NaN; var v = Number(t); return isFinite(v) ? v : NaN; }
  function splitList(s) { return String(s || "").split(/[\n,，;；]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function cloneObj(o) { try { return structuredClone(o); } catch (e) { return JSON.parse(JSON.stringify(o)); } }

  var state = {
    tab: "plan",
    planDocs: [], planSel: null, planSeq: 0,
    examDocs: [], examSel: null, examSeq: 0,
    stats: null,
    template: null,
    meta: { exam: "2027학년도 1학기 기말고사", grade: "1학년", subject: "과학" },
    autoSent: { analysis: "", action: "", gap: "" }
  };

  function dateLabel() {
    var d = new Date();
    return d.getFullYear() + ". " + (d.getMonth() + 1) + ". " + d.getDate() + ".";
  }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("is-on");
    clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove("is-on"); }, 3000);
  }
  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove(); toast(ok ? okMsg : "복사하지 못했습니다 — 문구를 길게 눌러 직접 복사해 주세요");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }

  /* ───────── 탭 전환 ───────── */
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tab").forEach(function (b) {
      var on = b.dataset.tab === tab;
      b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("panelPlan").hidden = tab !== "plan";
    $("panelExam").hidden = tab !== "exam";
    $("panelGrade").hidden = tab !== "grade";
  }
  document.querySelectorAll(".tab").forEach(function (btn) {
    btn.addEventListener("click", function () { switchTab(btn.dataset.tab); });
  });

  /* ───────── 파일 선택·드래그 공통 ───────── */
  function bindDropzone(zone, input, handler) {
    zone.addEventListener("click", function (e) { if (e.target.closest("button")) return; input.click(); });
    zone.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
    input.addEventListener("change", function () { var files = input.files; var arr = files ? Array.prototype.slice.call(files) : []; input.value = ""; handler(arr); });
    ["dragenter", "dragover"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove("is-over"); }); });
    zone.addEventListener("drop", function (e) { var files = e.dataTransfer && e.dataTransfer.files; handler(files ? Array.prototype.slice.call(files) : []); });
  }
  var OLD_HWP_MSG = "옛 .hwp는 한글에서 .hwpx로 저장한 뒤 올려 주세요";

  function statusBadge(status) {
    if (status === "pass") return '<span class="stat ok">통과</span>';
    if (status === "fail") return '<span class="stat bad">주의</span>';
    return '<span class="stat warn">확인 필요</span>';
  }
  function setBadge(el, res) {
    if (res.status === "pass") { el.textContent = "모두 통과"; el.className = "rev-badge ok"; }
    else if (res.status === "fail") { el.textContent = res.failed.length + "건 수정 필요"; el.className = "rev-badge bad"; }
    else { el.textContent = "확인 필요 " + res.unknown.length + "건"; el.className = "rev-badge warn"; }
  }
  function checkHTML(c, docId) {
    var cls = c.ok ? "pass" : c.unknown ? "warn" : "fail";
    var ico = c.ok ? "✓" : c.unknown ? "?" : "!";
    return '<div class="check ' + cls + '" data-check="' + esc(c.id) + '">' +
      '<div class="chk-top"><span class="chk-ico">' + ico + '</span><span class="chk-label">' + esc(c.label) + "</span></div>" +
      '<div class="chk-val">' + esc(c.value) + "</div>" +
      '<div class="chk-detail">' + esc(c.detail) + "</div>" +
      (!c.ok ? '<div class="chk-guide">↳ ' + esc(c.unknown ? "직접 확인이 필요합니다 — '값 직접 확인·수정'에서 이 항목을 넣어 주세요" : c.short) + "</div>" : "") +
      ((!c.ok && !c.unknown) ? '<div class="chk-foot"><button class="btn btn--copy" type="button" data-copy="' + esc(c.id) + '" data-doc="' + docId + '">이 항목 안내 복사</button></div>' : "") +
      '<div class="chk-src">근거: ' + esc(c.source || "") + "</div>" +
      "</div>";
  }
  function findDoc(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function countByStatus(docs) {
    var c = { pass: 0, fail: 0, check: 0 };
    docs.forEach(function (d) { c[d.res.status] = (c[d.res.status] || 0) + 1; });
    return c;
  }
  function renderChips(el, docs) {
    var c = countByStatus(docs);
    el.innerHTML = '<span class="schip">총 <b>' + docs.length + "</b>개</span>" +
      '<span class="schip ok">통과 <b>' + c.pass + "</b></span>" +
      '<span class="schip bad">주의 <b>' + c.fail + "</b></span>" +
      '<span class="schip warn">확인 필요 <b>' + c.check + "</b></span>";
  }

  /* ══════════════ ① 평가계획 검토 ══════════════ */
  var PLAN_SAMPLES = [
    { file: "plan_science_pass.hwpx", name: "예시_1학년_과학_평가계획.hwpx" },
    { file: "plan_korean_fail.hwpx", name: "예시_1학년_국어_평가계획.hwpx" },
    { file: "plan_pe_check.hwpx", name: "예시_3학년_체육_평가계획.hwpx" }
  ];
  function buildPlanRecord(name, doc) {
    var parsed = A.analyzePlanDoc(doc, name);
    var res = A.planResult(parsed);
    return { id: ++state.planSeq, name: name, autoParsed: cloneObj(parsed), parsed: cloneObj(parsed), res: res, manual: false };
  }
  async function handlePlanFiles(files) {
    if (!files.length) return;
    var added = 0, hwpSkipped = false, failed = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (/\.hwp$/i.test(f.name)) { hwpSkipped = true; continue; }
      if (!/\.hwpx$/i.test(f.name)) { failed.push(f.name); continue; }
      try {
        var buf = await f.arrayBuffer();
        var doc = await X.load(buf);
        state.planDocs.push(buildPlanRecord(f.name, doc));
        added++;
      } catch (e) { failed.push(f.name); }
    }
    if (hwpSkipped) toast(OLD_HWP_MSG);
    if (failed.length && !added && !hwpSkipped) toast("파일을 읽지 못했습니다: " + failed[0]);
    if (added) {
      if (state.planSel == null) state.planSel = state.planDocs[0].id;
      renderPlanAll(true);
      var c = countByStatus(state.planDocs);
      toast(added + "개 분석 완료 — 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check);
    }
  }
  async function handlePlanFilesByName(arr) {
    var files = arr.map(function (o) { return { name: o.name, arrayBuffer: function () { return fetch(o.url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); }); } }; });
    await handlePlanFiles(files);
  }

  function planMetaChips(p) {
    var chips = [];
    if (isFinite(p.exam) || isFinite(p.perf)) chips.push("지필 <b>" + (isFinite(p.exam) ? trimN(p.exam) : "–") + "%</b> + 수행 <b>" + (isFinite(p.perf) ? trimN(p.perf) : "–") + "%</b>");
    if (isFinite(p.essay)) chips.push("서·논술형 <b>" + trimN(p.essay) + "%</b>");
    if (p.codes && p.codes.length) chips.push("성취기준 <b>" + p.codes.length + "개</b>");
    if (p.areas && p.areas.length) chips.push("수행 영역 <b>" + p.areas.length + "개</b>");
    if (isFinite(p.dPlan) || isFinite(p.dRubric)) chips.push("미제출자 <b>" + (isFinite(p.dPlan) ? trimN(p.dPlan) : "–") + (isFinite(p.dRubric) && p.dRubric !== p.dPlan ? " / " + trimN(p.dRubric) : "") + "점</b>");
    if (isFinite(p.special) && E.getSubject(p.subject).special) chips.push(esc(p.specialTag || "과목 특례"));
    if (!chips.length) return '<span class="mchip mchip--none">자동으로 읽은 값이 없습니다 — 값 직접 확인·수정에서 넣어 주세요</span>';
    return chips.map(function (c) { return '<span class="mchip">' + c + "</span>"; }).join("");
  }

  function renderPlanMatrix() {
    var docs = state.planDocs;
    renderChips($("planChips"), docs);
    $("planMatrixCard").hidden = docs.length === 0;
    if (!docs.length) { $("planMatrix").innerHTML = ""; return; }
    $("planMatrixCnt").textContent = "· " + docs.length + "개";
    var html = '<div class="mrow mrow--head" role="row"><span class="mc mc-file">파일명</span><span class="mc mc-meta">학년/과목</span><span class="mc mc-stat">결과</span><span class="mc mc-sum">걸린 항목 요약</span><span class="mc mc-del"></span></div>';
    docs.forEach(function (d) {
      var p = d.parsed, r = d.res;
      var meta = (p.grade || "학년 미상") + " " + (p.subject || "과목 미상");
      html += '<div class="mrow' + (d.id === state.planSel ? " is-sel" : "") + '" role="row" data-id="' + d.id + '" tabindex="0">' +
        '<span class="mc mc-file"><span class="file-ico">한</span><span class="fname">' + esc(d.name) + "</span></span>" +
        '<span class="mc mc-meta" data-label="학년/과목">' + esc(meta) + "</span>" +
        '<span class="mc mc-stat" data-label="결과">' + statusBadge(r.status) + "</span>" +
        '<span class="mc mc-sum" data-label="걸린 항목">' + esc(r.summary) + "</span>" +
        '<span class="mc mc-del"><button class="rowdel" type="button" data-del="' + d.id + '" aria-label="파일 빼기">✕</button></span>' +
        "</div>";
    });
    $("planMatrix").innerHTML = html;
  }

  function renderPlanDetail(refillManual) {
    var d = findDoc(state.planDocs, state.planSel);
    if (!d) { $("planDetail").hidden = true; return; }
    $("planDetail").hidden = false;
    var p = d.parsed, r = d.res;
    $("planDetailTitle").textContent = d.name;
    $("planDetailSub").textContent = (p.grade || "학년 미상") + " " + (p.subject || "과목 미상") + " · 평가계획 .hwpx" + (d.manual ? " · 직접 수정값 적용 중" : "");
    setBadge($("planDetailBadge"), r);
    $("planMetaStrip").innerHTML = planMetaChips(p);
    $("planChecks").innerHTML = r.checks.map(function (c) { return checkHTML(c, d.id); }).join("");
    if (!$("planManual").hidden && refillManual) fillPlanManual(d);
  }
  function renderPlanAll(refillManual) {
    renderPlanMatrix();
    renderPlanDetail(refillManual !== false);
  }

  /* ── 평가계획 직접 확인·수정 ── */
  function initPlanSubjectSelect() {
    $("pmSubject").innerHTML = '<option value="">과목 미상</option>' + E.SUBJECTS.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.id) + "</option>"; }).join("");
  }
  function planSpecialTag(p) {
    if (p.subject === "과학") return "실험 수행 " + (isFinite(p.special) ? trimN(p.special) + "%" : "비중");
    if (p.subject === "국어") return "한 권 읽기 " + (isFinite(p.special) ? trimN(p.special) + "%" : "비중");
    if (p.subject === "영어") return "듣기 " + (isFinite(p.special) ? trimN(p.special) + "%" : "비중");
    return "";
  }
  function updatePlanManualHints(subjId) {
    var s = E.getSubject(subjId || "");
    $("pmEssayHint").textContent = s.essay ? "지필 만점의 40% 이상" : "교과협의회 결정";
    $("pmCodeHint").textContent = "[" + (s.code ? s.code[0] : "9과") + "01-01] 형식 · 쉼표로 구분";
    if (s.special) {
      $("pmSpecialField").hidden = false;
      $("pmSpecialLabel").textContent = s.special.inputLabel;
      $("pmSpecialHint").textContent = "기준 " + (s.special.kind === "min" ? s.special.min + "% 이상" : s.special.max + "% 이내");
    } else {
      $("pmSpecialField").hidden = true;
    }
  }
  function fillPlanManual(d) {
    var p = d.parsed;
    $("pmGrade").value = p.grade || "";
    $("pmSubject").value = p.subject || "";
    $("pmExam").value = numStr(p.exam);
    $("pmPerf").value = numStr(p.perf);
    $("pmEssay").value = numStr(p.essay);
    $("pmSpecial").value = numStr(p.special);
    $("pmCodes").value = (p.codes || []).join(", ");
    $("pmAreas").value = (p.areas || []).map(function (a) { return a.name; }).join(", ");
    $("pmDefPlan").value = numStr(p.dPlan);
    $("pmDefRubric").value = numStr(p.dRubric);
    updatePlanManualHints(p.subject || "");
  }
  function planManualApply() {
    var d = findDoc(state.planDocs, state.planSel); if (!d) return;
    var base = cloneObj(d.autoParsed);
    var subj = $("pmSubject").value || "";
    base.subject = subj;
    base.grade = $("pmGrade").value || "";
    base.exam = numOrNaN($("pmExam").value);
    base.perf = numOrNaN($("pmPerf").value);
    base.essay = numOrNaN($("pmEssay").value);
    base.special = numOrNaN($("pmSpecial").value);
    base.codes = splitList($("pmCodes").value);
    var areas = splitList($("pmAreas").value);
    base.areas = areas.map(function (n) { return { name: n, weight: 0 }; });
    base.areasExtracted = areas.length > 0;
    base.dPlan = numOrNaN($("pmDefPlan").value);
    base.dRubric = numOrNaN($("pmDefRubric").value);
    base.specialTag = planSpecialTag(base);
    var sp = E.getSubject(subj).special;
    base.missing = {
      sum: !isFinite(base.exam) || !isFinite(base.perf),
      perf: !isFinite(base.perf),
      areas: !base.areasExtracted,
      codes: base.codes.length === 0,
      essay: !isFinite(base.essay),
      defaults: !isFinite(base.dPlan) || !isFinite(base.dRubric),
      special: !!(sp && !isFinite(base.special))
    };
    d.parsed = base;
    d.res = A.planResult(base);
    d.manual = true;
    renderPlanMatrix();
    renderPlanDetail(false);
  }
  function restorePlanManual() {
    var d = findDoc(state.planDocs, state.planSel); if (!d) return;
    d.parsed = cloneObj(d.autoParsed);
    d.res = A.planResult(d.parsed);
    d.manual = false;
    renderPlanAll(true);
    toast("자동 판독값으로 되돌렸습니다");
  }
  function planAllSummary() {
    var docs = state.planDocs, c = countByStatus(docs);
    var lines = ["[평가계획 일괄 검토 요약] 총 " + docs.length + "개 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check];
    docs.forEach(function (d, i) {
      var p = d.parsed, r = d.res;
      var stat = r.status === "pass" ? "통과" : r.status === "fail" ? "주의" : "확인 필요";
      lines.push((i + 1) + ") " + (p.grade || "학년 미상") + " " + (p.subject || "과목 미상") + " · " + d.name + " — " + stat + " (" + r.summary + ")");
    });
    if (c.fail) lines.push("※ 주의 파일은 행을 눌러 '교사 안내 문구 복사'로 담당 교사에게 보낼 문구를 확인하세요.");
    lines.push("※ 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    return lines.join("\n");
  }

  /* ══════════════ ② 고사원안 검토 ══════════════ */
  var EXAM_SAMPLES = [
    { file: "exam_science_pass.hwpx", name: "예시_1학년_과학_고사원안.hwpx" },
    { file: "exam_math_reverse.hwpx", name: "예시_2학년_수학_고사원안_역배점.hwpx" },
    { file: "exam_english_check.hwpx", name: "예시_3학년_영어_고사원안_판독불가.hwpx" }
  ];
  function buildExamRecord(name, doc) {
    var parsed = A.analyzeExamDoc(doc, name);
    var res = A.examResult(parsed);
    return { id: ++state.examSeq, name: name, autoParsed: cloneObj(parsed), parsed: cloneObj(parsed), res: res, manual: false };
  }
  async function handleExamFiles(files) {
    if (!files.length) return;
    var added = 0, hwpSkipped = false, failed = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (/\.hwp$/i.test(f.name)) { hwpSkipped = true; continue; }
      if (!/\.hwpx$/i.test(f.name)) { failed.push(f.name); continue; }
      try {
        var buf = await f.arrayBuffer();
        var doc = await X.load(buf);
        state.examDocs.push(buildExamRecord(f.name, doc));
        added++;
      } catch (e) { failed.push(f.name); }
    }
    if (hwpSkipped) toast(OLD_HWP_MSG);
    if (failed.length && !added && !hwpSkipped) toast("파일을 읽지 못했습니다: " + failed[0]);
    if (added) {
      if (state.examSel == null) state.examSel = state.examDocs[0].id;
      renderExamAll(true);
      var c = countByStatus(state.examDocs);
      toast(added + "개 분석 완료 — 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check);
    }
  }
  async function handleExamFilesByName(arr) {
    var files = arr.map(function (o) { return { name: o.name, arrayBuffer: function () { return fetch(o.url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); }); } }; });
    await handleExamFiles(files);
  }

  function examMetaChips(p) {
    var chips = [];
    var total = 0, cnt = 0;
    if (p.byPoint && p.byPoint.length) {
      p.byPoint.forEach(function (r) { var c = (r.e || 0) + (r.n || 0) + (r.h || 0); cnt += c; total += c * r.p; });
      chips.push("문항 <b>" + cnt + "개</b>");
      chips.push("배점 합 <b>" + trimN(total) + "점</b>");
    } else if (p.items && p.items.length) {
      var s = 0; p.items.forEach(function (it) { s += it.p; });
      chips.push("문항 <b>" + p.items.length + "개</b>");
      chips.push("배점 합 <b>" + trimN(s) + "점</b>");
    }
    var d = p.diff || {};
    if (isFinite(d.easy) || isFinite(d.normal) || isFinite(d.hard)) {
      chips.push("난이도 <b>" + (isFinite(d.easy) ? trimN(d.easy) : "–") + " : " + (isFinite(d.normal) ? trimN(d.normal) : "–") + " : " + (isFinite(d.hard) ? trimN(d.hard) : "–") + "</b>%");
    }
    if (p.countDist) chips.push("문항 수 기준 <b>" + trimN(p.countDist.easy) + " : " + trimN(p.countDist.normal) + " : " + trimN(p.countDist.hard) + "</b>%");
    if (!chips.length) return '<span class="mchip mchip--none">문항정보표(난이도·배점 열)를 찾지 못했습니다 — 값 직접 확인·수정에서 넣어 주세요</span>';
    return chips.map(function (c) { return '<span class="mchip">' + c + "</span>"; }).join("");
  }
  function renderExamPointTable(p) {
    var rows = p.byPoint || [];
    if (!rows.length) {
      $("examPointTable").innerHTML = '<span class="mchip mchip--none">문항정보표를 찾지 못해 배점별 난이도 표가 없습니다</span>';
      return;
    }
    var html = '<div class="pt-row pt-row--head"><span>배점</span><span>쉬움</span><span>보통</span><span>어려움</span></div>';
    rows.forEach(function (r) {
      html += '<div class="pt-row"><span class="pt-p">' + trimN(r.p) + '점</span><span class="' + (r.e ? "" : "dim") + '">' + r.e + "</span><span>" + r.n + "</span><span>" + r.h + "</span></div>";
    });
    $("examPointTable").innerHTML = html;
  }

  function renderExamMatrix() {
    var docs = state.examDocs;
    renderChips($("examChips"), docs);
    $("examMatrixCard").hidden = docs.length === 0;
    if (!docs.length) { $("examMatrix").innerHTML = ""; return; }
    $("examMatrixCnt").textContent = "· " + docs.length + "개";
    var html = '<div class="mrow mrow--head" role="row"><span class="mc mc-file">파일명</span><span class="mc mc-meta">학년/과목</span><span class="mc mc-stat">결과</span><span class="mc mc-sum">걸린 항목 요약</span><span class="mc mc-del"></span></div>';
    docs.forEach(function (d) {
      var p = d.parsed, r = d.res;
      var meta = (p.grade || "학년 미상") + " " + (p.subject || "과목 미상");
      html += '<div class="mrow' + (d.id === state.examSel ? " is-sel" : "") + '" role="row" data-id="' + d.id + '" tabindex="0">' +
        '<span class="mc mc-file"><span class="file-ico">한</span><span class="fname">' + esc(d.name) + "</span></span>" +
        '<span class="mc mc-meta" data-label="학년/과목">' + esc(meta) + "</span>" +
        '<span class="mc mc-stat" data-label="결과">' + statusBadge(r.status) + "</span>" +
        '<span class="mc mc-sum" data-label="걸린 항목">' + esc(r.summary) + "</span>" +
        '<span class="mc mc-del"><button class="rowdel" type="button" data-del="' + d.id + '" aria-label="파일 빼기">✕</button></span>' +
        "</div>";
    });
    $("examMatrix").innerHTML = html;
  }

  function renderExamDetail(refillManual) {
    var d = findDoc(state.examDocs, state.examSel);
    if (!d) { $("examDetail").hidden = true; return; }
    $("examDetail").hidden = false;
    var p = d.parsed, r = d.res;
    $("examDetailTitle").textContent = d.name;
    $("examDetailSub").textContent = (p.grade || "학년 미상") + " " + (p.subject || "과목 미상") + (p.examName ? " · " + p.examName : "") + (d.manual ? " · 직접 수정값 적용 중" : "");
    setBadge($("examDetailBadge"), r);
    $("examMetaStrip").innerHTML = examMetaChips(p);
    renderExamPointTable(p);
    $("examChecks").innerHTML = r.checks.map(function (c) { return checkHTML(c, d.id); }).join("");
    if (!$("examManual").hidden && refillManual) fillExamManual(d);
  }
  function renderExamAll(refillManual) {
    renderExamMatrix();
    renderExamDetail(refillManual !== false);
  }

  /* ── 고사원안 직접 확인·수정 ── */
  function buildXmItems(points) {
    var html = '<div class="item-head"><span>배점</span><span>쉬움</span><span>보통</span><span>어려움</span></div>';
    points.forEach(function (p) {
      html += '<div class="item-row" data-p="' + p + '"><span class="ip">' + p + "점</span>" +
        '<div class="inp"><input type="number" min="0" max="90" step="1" data-lvl="e" value="0" aria-label="' + p + '점 쉬움 문항 수"></div>' +
        '<div class="inp"><input type="number" min="0" max="90" step="1" data-lvl="n" value="0" aria-label="' + p + '점 보통 문항 수"></div>' +
        '<div class="inp"><input type="number" min="0" max="90" step="1" data-lvl="h" value="0" aria-label="' + p + '점 어려움 문항 수"></div></div>';
    });
    $("xmItems").innerHTML = html;
  }
  function readXmItems() {
    var rows = [];
    document.querySelectorAll("#xmItems .item-row").forEach(function (row) {
      var p = Number(row.dataset.p) || 0;
      var e = Number(row.querySelector('[data-lvl="e"]').value) || 0;
      var n = Number(row.querySelector('[data-lvl="n"]').value) || 0;
      var h = Number(row.querySelector('[data-lvl="h"]').value) || 0;
      if (e + n + h > 0) rows.push({ p: p, e: e, n: n, h: h });
    });
    return rows;
  }
  function fillExamManual(d) {
    var p = d.parsed, dp = d.autoParsed;
    var diff = p.diff || {};
    $("xmEasy").value = numStr(diff.easy); $("xmNormal").value = numStr(diff.normal); $("xmHard").value = numStr(diff.hard);
    var pts = [2, 3, 4, 5];
    (dp.byPoint || []).forEach(function (r) { if (pts.indexOf(r.p) < 0) pts.push(r.p); });
    (p.byPoint || []).forEach(function (r) { if (pts.indexOf(r.p) < 0) pts.push(r.p); });
    pts.sort(function (a, b) { return a - b; });
    buildXmItems(pts);
    var map = {}; (p.byPoint || []).forEach(function (r) { map[r.p] = r; });
    pts.forEach(function (pt) {
      var r = map[pt] || { e: 0, n: 0, h: 0 };
      var row = document.querySelector('#xmItems .item-row[data-p="' + pt + '"]');
      row.querySelector('[data-lvl="e"]').value = r.e || 0;
      row.querySelector('[data-lvl="n"]').value = r.n || 0;
      row.querySelector('[data-lvl="h"]').value = r.h || 0;
    });
  }
  function examManualApply() {
    var d = findDoc(state.examDocs, state.examSel); if (!d) return;
    var base = cloneObj(d.autoParsed);
    base.diff = { easy: numOrNaN($("xmEasy").value), normal: numOrNaN($("xmNormal").value), hard: numOrNaN($("xmHard").value) };
    base.byPoint = readXmItems();
    base.missing = {
      difficulty: !isFinite(base.diff.easy) || !isFinite(base.diff.normal) || !isFinite(base.diff.hard),
      reverse: base.byPoint.length === 0
    };
    d.parsed = base;
    d.res = A.examResult(base);
    d.manual = true;
    renderExamMatrix();
    renderExamDetail(false);
  }
  function restoreExamManual() {
    var d = findDoc(state.examDocs, state.examSel); if (!d) return;
    d.parsed = cloneObj(d.autoParsed);
    d.res = A.examResult(d.parsed);
    d.manual = false;
    renderExamAll(true);
    toast("자동 판독값으로 되돌렸습니다");
  }
  function examAllSummary() {
    var docs = state.examDocs, c = countByStatus(docs);
    var lines = ["[고사원안 일괄 검토 요약] 총 " + docs.length + "개 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check];
    docs.forEach(function (d, i) {
      var p = d.parsed, r = d.res;
      var stat = r.status === "pass" ? "통과" : r.status === "fail" ? "주의" : "확인 필요";
      lines.push((i + 1) + ") " + (p.grade || "학년 미상") + " " + (p.subject || "과목 미상") + " · " + d.name + " — " + stat + " (" + r.summary + ")");
    });
    if (c.fail) lines.push("※ 주의 파일은 행을 눌러 '교사 안내 문구 복사'로 담당 교사에게 보낼 문구를 확인하세요.");
    lines.push("※ 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    return lines.join("\n");
  }

  /* ══════════════ 탭 ①② 이벤트 연결 ══════════════ */
  bindDropzone($("planDrop"), $("planInput"), handlePlanFiles);
  bindDropzone($("examDrop"), $("examInput"), handleExamFiles);
  $("planSampleBtn").addEventListener("click", function () {
    handlePlanFilesByName(PLAN_SAMPLES.map(function (o) { return { name: o.name, url: "samples/" + o.file }; }));
  });
  $("examSampleBtn").addEventListener("click", function () {
    handleExamFilesByName(EXAM_SAMPLES.map(function (o) { return { name: o.name, url: "samples/" + o.file }; }));
  });
  $("planClear").addEventListener("click", function () {
    state.planDocs = []; state.planSel = null; renderPlanAll(true); toast("평가계획 목록을 비웠습니다");
  });
  $("examClear").addEventListener("click", function () {
    state.examDocs = []; state.examSel = null; renderExamAll(true); toast("고사원안 목록을 비웠습니다");
  });
  $("planMatrix").addEventListener("click", function (e) {
    var del = e.target.closest("[data-del]");
    if (del) {
      var id = Number(del.dataset.del);
      state.planDocs = state.planDocs.filter(function (d) { return d.id !== id; });
      if (state.planSel === id) state.planSel = state.planDocs.length ? state.planDocs[0].id : null;
      renderPlanAll(true); return;
    }
    var row = e.target.closest(".mrow[data-id]"); if (!row) return;
    state.planSel = Number(row.dataset.id); renderPlanAll(true);
  });
  $("planMatrix").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var row = e.target.closest(".mrow[data-id]"); if (!row) return;
    e.preventDefault(); state.planSel = Number(row.dataset.id); renderPlanAll(true);
  });
  $("examMatrix").addEventListener("click", function (e) {
    var del = e.target.closest("[data-del]");
    if (del) {
      var id = Number(del.dataset.del);
      state.examDocs = state.examDocs.filter(function (d) { return d.id !== id; });
      if (state.examSel === id) state.examSel = state.examDocs.length ? state.examDocs[0].id : null;
      renderExamAll(true); return;
    }
    var row = e.target.closest(".mrow[data-id]"); if (!row) return;
    state.examSel = Number(row.dataset.id); renderExamAll(true);
  });
  $("examMatrix").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var row = e.target.closest(".mrow[data-id]"); if (!row) return;
    e.preventDefault(); state.examSel = Number(row.dataset.id); renderExamAll(true);
  });

  $("btnPlanCopy").addEventListener("click", function () {
    var d = findDoc(state.planDocs, state.planSel); if (!d) return;
    copyText(A.planGuide(d.parsed, d.res), d.res.failed.length ? "수정이 필요한 항목 " + d.res.failed.length + "건 안내 문구를 복사했습니다" : d.res.status === "pass" ? "전체 통과 안내 문구를 복사했습니다" : "확인 필요 항목 안내 문구를 복사했습니다");
  });
  $("btnExamCopy").addEventListener("click", function () {
    var d = findDoc(state.examDocs, state.examSel); if (!d) return;
    copyText(A.examGuide(d.parsed, d.res), d.res.failed.length ? "수정이 필요한 항목 " + d.res.failed.length + "건 안내 문구를 복사했습니다" : d.res.status === "pass" ? "전체 통과 안내 문구를 복사했습니다" : "확인 필요 항목 안내 문구를 복사했습니다");
  });
  $("planCopyAll").addEventListener("click", function () {
    if (!state.planDocs.length) return;
    copyText(planAllSummary(), "전체 요약을 복사했습니다 — 메신저에 붙여넣으세요");
  });
  $("examCopyAll").addEventListener("click", function () {
    if (!state.examDocs.length) return;
    copyText(examAllSummary(), "전체 요약을 복사했습니다 — 메신저에 붙여넣으세요");
  });
  $("planChecks").addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy]"); if (!b) return;
    var d = findDoc(state.planDocs, Number(b.dataset.doc)); if (!d) return;
    var c = null; d.res.checks.forEach(function (x) { if (x.id === b.dataset.copy) c = x; });
    if (!c) return;
    var title = (d.parsed.grade || "학년 미상") + " " + (d.parsed.subject || "과목 미상");
    copyText("[평가계획 검토 수정 안내] " + title + " · " + c.label + "\n" + c.guide + (c.source ? "\n근거: " + c.source : ""), "이 항목 안내 문구를 복사했습니다 — 메신저에 붙여넣으세요");
  });
  $("examChecks").addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy]"); if (!b) return;
    var d = findDoc(state.examDocs, Number(b.dataset.doc)); if (!d) return;
    var c = null; d.res.checks.forEach(function (x) { if (x.id === b.dataset.copy) c = x; });
    if (!c) return;
    var title = (d.parsed.grade || "학년 미상") + " " + (d.parsed.subject || "과목 미상");
    copyText("[고사원안 검토 수정 안내] " + title + " · " + c.label + "\n" + c.guide + (c.source ? "\n근거: " + c.source : ""), "이 항목 안내 문구를 복사했습니다 — 메신저에 붙여넣으세요");
  });

  function bindPlanManual() {
    $("btnPlanManual").addEventListener("click", function () {
      var d = findDoc(state.planDocs, state.planSel); if (!d) return;
      var open = $("planManual").hidden;
      $("planManual").hidden = !open;
      $("btnPlanManual").setAttribute("aria-expanded", open ? "true" : "false");
      $("btnPlanManual").textContent = open ? "값 직접 확인·수정 닫기" : "값 직접 확인·수정";
      if (open) fillPlanManual(d);
    });
    ["pmExam", "pmPerf", "pmEssay", "pmSpecial", "pmCodes", "pmAreas", "pmDefPlan", "pmDefRubric", "pmSubject", "pmGrade"].forEach(function (id) {
      $(id).addEventListener("input", function () {
        if (id === "pmSubject") updatePlanManualHints($("pmSubject").value);
        planManualApply();
      });
      $(id).addEventListener("change", function () {
        if (id === "pmSubject") {
          updatePlanManualHints($("pmSubject").value);
          $("pmSpecial").value = "";   /* 과목이 바뀌면 특례 비중의 뜻이 달라지므로 비워서 다시 확인하게 함 */
        }
        planManualApply();
      });
    });
    $("btnPlanRestore").addEventListener("click", restorePlanManual);
  }
  function bindExamManual() {
    $("btnExamManual").addEventListener("click", function () {
      var d = findDoc(state.examDocs, state.examSel); if (!d) return;
      var open = $("examManual").hidden;
      $("examManual").hidden = !open;
      $("btnExamManual").setAttribute("aria-expanded", open ? "true" : "false");
      $("btnExamManual").textContent = open ? "값 직접 확인·수정 닫기" : "값 직접 확인·수정";
      if (open) fillExamManual(d);
    });
    ["xmEasy", "xmNormal", "xmHard"].forEach(function (id) { $(id).addEventListener("input", examManualApply); });
    $("xmItems").addEventListener("input", function (e) { if (e.target.matches("input")) examManualApply(); });
    $("btnExamRestore").addEventListener("click", restoreExamManual);
  }

  /* ══════════════ ③ 성적분석 · 교과협의록 ══════════════ */
  function fullMeta() {
    return {
      year: "2027학년도", school: "주례중학교",
      exam: state.meta.exam || "2027학년도 1학기 기말고사",
      grade: state.meta.grade, subject: state.meta.subject || "과학",
      author: (state.meta.subject || "과학") + " 담당 교사"
    };
  }
  function currentSentences() {
    return { analysis: $("sentAnalysis").value, action: $("sentAction").value, gap: $("sentGap").value };
  }
  function autoGrow(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.max(44, Math.min(320, el.scrollHeight + 6)) + "px";
  }
  function applySentences(ns, force) {
    var prev = state.autoSent || { analysis: "", action: "", gap: "" };
    var els = { analysis: $("sentAnalysis"), action: $("sentAction"), gap: $("sentGap") };
    ["analysis", "action", "gap"].forEach(function (k) {
      if (force || !els[k].value || els[k].value === prev[k]) els[k].value = ns[k];
      autoGrow(els[k]);
    });
    state.autoSent = ns;
  }

  function renderStats() {
    var parsed = E.parseScores($("scoreInput").value);
    var st = E.computeStats(parsed.rows);
    state.stats = st;
    var msg = $("parseMsg");
    if (!st) {
      msg.textContent = "점수를 붙여넣어 주세요"; msg.className = "parse-bad";
      $("bands").innerHTML = ""; $("classes").innerHTML = ""; $("kpiExtra").innerHTML = "";
      $("kpiN").innerHTML = "0<small>명</small>"; $("kpiMean").innerHTML = "–<small>점</small>"; $("kpiSd").textContent = "–";
      applySentences({ analysis: "", action: "", gap: "" }, true);
      scheduleSub();
      return;
    }
    msg.textContent = st.n + "명 인식 · " + (parsed.bad ? "확인 필요 " + parsed.bad + "줄" : "오류 0줄");
    msg.className = parsed.bad ? "parse-bad" : "parse-ok";
    $("kpiN").innerHTML = st.n + "<small>명</small>";
    $("kpiMean").innerHTML = E.fmt(st.mean) + "<small>점</small>";
    $("kpiSd").textContent = E.fmt(st.sd);

    var b = {}; st.bands.forEach(function (x) { b[x.key] = x; });
    var pass80 = b["90"].n + b["80"].n;
    $("kpiExtra").innerHTML = "최고 <b>" + numFmt(st.max) + "점</b> · 최저 <b>" + numFmt(st.min) + "점</b>" +
      " · 80점 이상 <b>" + pass80 + "명(" + E.pct(pass80 / st.n * 100) + ")</b>" +
      " · 60점 미만 <b>" + b["50"].n + "명(" + E.pct(b["50"].pct) + ")</b>";

    var maxPct = Math.max.apply(null, st.bands.map(function (x) { return x.pct; }));
    $("bands").innerHTML = st.bands.map(function (bd) {
      var w = maxPct ? (bd.pct / maxPct * 100) : 0;
      var low = bd.key === "50" ? " low" : "";
      return '<div class="band-row' + low + '"><span class="bl">' + bd.label + '</span>' +
        '<div class="btrack"><i style="width:' + w.toFixed(1) + '%"></i></div>' +
        '<span class="bn">' + bd.n + '명</span><span class="bp">' + E.pct(bd.pct) + '</span></div>';
    }).join("");

    $("classes").innerHTML = st.classes.map(function (c) {
      var cls = c.dev > 0.05 ? "plus" : c.dev < -0.05 ? "minus" : "zero";
      if (c.cls === "반 미상") cls = "zero";
      return '<div class="ctile ' + cls + '"><span class="cc">' + esc(c.cls) + '</span><span class="cm">' + E.fmt(c.mean) + '</span><span class="cd">' + E.signed(c.dev) + '</span></div>';
    }).join("");

    var ns = E.buildSentences(st, fullMeta());
    applySentences(ns, true);
    scheduleSub();
  }

  var deb;
  $("scoreInput").addEventListener("input", function () { clearTimeout(deb); deb = setTimeout(renderStats, 140); });
  $("btnSample").addEventListener("click", function () { $("scoreInput").value = E.sampleText(); renderStats(); toast("예시 점수 218명을 다시 넣었습니다"); });

  function onMetaChange() {
    state.meta.exam = $("inpExamName").value.trim() || "시험명";
    state.meta.subject = $("inpExamSubject").value.trim() || "과학";
    var st = state.stats;
    if (st) applySentences(E.buildSentences(st, fullMeta()), false);
    scheduleSub();
  }
  $("inpExamName").addEventListener("input", onMetaChange);
  $("inpExamSubject").addEventListener("input", onMetaChange);
  $("segExamGrade").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.meta.grade = b.dataset.v;
    $("segExamGrade").querySelectorAll("button").forEach(function (x) { var on = x === b; x.classList.toggle("is-on", on); x.classList.toggle("acc", on); });
    onMetaChange();
  });
  ["sentAnalysis", "sentAction", "sentGap"].forEach(function (id) { $(id).addEventListener("input", function () { autoGrow($(id)); scheduleSub(); }); });

  /* ── 점수 파일 업로드 (나이스 엑셀 · CSV · 한글) ── */
  function decodeCsv(buf) {
    var u8 = new Uint8Array(buf);
    var text = "";
    try { text = new TextDecoder("utf-8").decode(u8); } catch (e) { text = ""; }
    if (text.indexOf("\uFFFD") >= 0 || !text) {
      try { text = new TextDecoder("euc-kr").decode(u8); } catch (e2) { /* 그대로 */ }
    }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    return text;
  }
  function filesLabelHtml(names) { return names.map(esc).join(", "); }
  function showScoreFile(names, msg, ico) {
    $("scoreFileBox").hidden = false;
    $("scoreFileName").textContent = names.length === 1 ? names[0] : names[0] + " 외 " + (names.length - 1) + "개";
    $("scoreFileMsg").textContent = msg;
    $("scoreFileIco").textContent = ico;
  }
  async function handleScoreFiles(files) {
    if (!files.length) return;
    var all = [], names = [], nameCols = [], labels = [], ico = "X", hwpSkipped = false, failed = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var ext = (String(f.name).split(".").pop() || "").toLowerCase();
      if (ext === "hwp") { hwpSkipped = true; continue; }
      if (["xlsx", "xls", "csv", "hwpx"].indexOf(ext) < 0) { failed.push(f.name); continue; }
      try {
        var buf = await f.arrayBuffer();
        var r;
        if (ext === "xlsx" || ext === "xls") r = A.scoresFromXlsx(buf);
        else if (ext === "csv") r = A.scoresFromCsvText(decodeCsv(buf));
        else { var doc = await X.load(buf); r = A.scoresFromHwpxDoc(doc); }
        if (!r.rows.length) { failed.push(f.name); continue; }
        names.push(f.name); if (ext === "csv") ico = "C"; else if (ext === "hwpx") ico = "한";
        r.rows.forEach(function (x) { all.push(x); });
        r.nameCols.forEach(function (n) { if (nameCols.indexOf(n) < 0) nameCols.push(n); });
        if (r.scoreLabel && labels.indexOf(r.scoreLabel) < 0) labels.push(r.scoreLabel);
      } catch (e) { failed.push(f.name); }
    }
    if (hwpSkipped) toast(OLD_HWP_MSG);
    if (!all.length) {
      if (failed.length && !hwpSkipped) toast("점수를 찾지 못했습니다: " + failed[0] + " — 머리글에 반·번호·성명·점수 열이 있는지 확인해 주세요");
      return;
    }
    var seen = {}, rows = [];
    all.forEach(function (r) { var k = r.cls + "-" + r.no; if (seen[k] && seen[k] === r.score) return; seen[k] = r.score; rows.push(r); });
    $("scoreInput").value = A.scoreLines(rows);
    renderStats();
    var msgtxt = rows.length + "명 추출 · 이름 칸 자동 제외" + (nameCols.length ? " (" + nameCols.join("·") + " 열 무시)" : "") + (labels.length ? " · 점수 열: " + labels[0] : "");
    showScoreFile(names, msgtxt, ico);
    var subj = A.detectSubject("", names.join(" "));
    if (subj) { $("inpExamSubject").value = subj; onMetaChange(); }
    toast(rows.length + "명 추출 — 이름 칸은 버리고 반·번호·점수만 채웠습니다");
  }
  $("scoreFileClear").addEventListener("click", function () {
    $("scoreFileBox").hidden = true; $("scoreInput").value = ""; renderStats(); toast("올린 점수 파일을 비웠습니다");
  });
  bindDropzone($("scoreDrop"), $("scoreFileInput"), handleScoreFiles);

  /* ───────── 교과협의록 원본 .hwpx 양식 (IndexedDB 로컬 저장) ───────── */
  var DB_NAME = "jurye-eval-helper", STORE = "files", KEY = "template", LS_KEY = "juryeEvalHelperTemplate";
  function idbOpen() {
    return new Promise(function (res, rej) {
      if (!("indexedDB" in window)) { rej(new Error("IndexedDB 없음")); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { rej(req.error || new Error("IndexedDB 열기 실패")); };
    });
  }
  function idbGet(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readonly");
        var rq = tx.objectStore(STORE).get(key);
        rq.onsuccess = function () { db.close(); res(rq.result); };
        rq.onerror = function () { db.close(); rej(rq.error); };
      });
    });
  }
  function idbPut(key, val) {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = function () { db.close(); res(); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      });
    });
  }
  function idbDel(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = function () { db.close(); res(); };
        tx.onerror = function () { db.close(); rej(tx.error); };
      });
    });
  }
  function bufToB64(buf) {
    var bytes = new Uint8Array(buf), s = "", chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }
  function b64ToBuf(b64) {
    var bin = atob(b64), len = bin.length, bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  async function saveTemplate(name, buf) {
    try { await idbPut(KEY, { name: name, data: buf, savedAt: Date.now() }); return true; } catch (e) { /* 아래 localStorage 대체 */ }
    try { localStorage.setItem(LS_KEY, JSON.stringify({ name: name, b64: bufToB64(buf) })); return "ls"; } catch (e2) { return false; }
  }
  async function loadSavedTemplate() {
    try { var v = await idbGet(KEY); if (v && v.data) return v; } catch (e) { /* 무시 */ }
    try {
      var s = localStorage.getItem(LS_KEY);
      if (s) { var o = JSON.parse(s); return { name: o.name, data: b64ToBuf(o.b64) }; }
    } catch (e2) { /* 무시 */ }
    return null;
  }
  async function clearSavedTemplate() {
    try { await idbDel(KEY); } catch (e) { /* 무시 */ }
    try { localStorage.removeItem(LS_KEY); } catch (e2) { /* 무시 */ }
  }

  function buildV() {
    var meta = fullMeta();
    var V = E.templateValues(state.stats, currentSentences(), meta, dateLabel());
    if (state.stats) {
      V.__stats = state.stats;
      V.__fmt = function (x) { return E.fmt(x); };
      V.__signed = function (x) { return E.signed(x); };
    }
    return V;
  }
  function totalFill(s) { return s.placeholders + s.labels + s.bands + s.classes; }
  function fillSummary(s) {
    var p = [];
    if (s.placeholders) p.push("{{}} " + s.placeholders);
    if (s.labels) p.push("라벨 " + s.labels);
    if (s.bands) p.push("구간표 " + s.bands);
    if (s.classes) p.push("학급 " + s.classes);
    return p.join(" · ");
  }
  function tryTemplateFill() {
    if (!state.template) return null;
    try { return H.fill(state.template.parsed, buildV()); }
    catch (e) { return { ok: false, error: e.message }; }
  }
  function refreshTemplateUI() {
    if (state.template) {
      $("hwpxZone").classList.add("is-on");
      $("hwpxFile").textContent = state.template.name + " 적용됨";
      var r = tryTemplateFill();
      if (r && r.ok && r.matched) $("hwpxSub").textContent = "원본 양식 적용 — 자동 매칭 " + totalFill(r.stats) + "곳 (" + fillSummary(r.stats) + ")";
      else if (r && r.ok) $("hwpxSub").textContent = "자동 매칭 0곳 — 표준 교과협의록 양식으로 생성됩니다";
      else $("hwpxSub").textContent = "양식을 해석하지 못했습니다 — 표준 양식으로 생성됩니다";
      $("hwpxReset").hidden = false;
    } else {
      $("hwpxZone").classList.remove("is-on");
      $("hwpxFile").textContent = "표준 교과협의록 양식 사용 중";
      $("hwpxSub").textContent = "학교 원본 .hwpx 양식 업로드 · 끌어다 놓기 / 클릭";
      $("hwpxReset").hidden = true;
    }
  }
  var subTimer;
  function scheduleSub() { clearTimeout(subTimer); subTimer = setTimeout(refreshTemplateUI, 220); }

  async function applyTemplateFile(file) {
    if (!file) return;
    if (/\.hwp$/i.test(file.name)) { toast(OLD_HWP_MSG); return; }
    if (!/\.hwpx$/i.test(file.name)) { toast(".hwpx 파일만 양식으로 쓸 수 있습니다"); return; }
    try {
      var buf = await file.arrayBuffer();
      var parsed = await H.load(buf);
      state.template = { name: file.name, parsed: parsed };
      await saveTemplate(file.name, buf);
      refreshTemplateUI();
      var r = tryTemplateFill();
      if (r && r.ok && r.matched) toast(file.name + " 양식 적용 — 자동 매칭 " + totalFill(r.stats) + "곳 · 표·글씨체·결재란 유지");
      else toast(file.name + " 양식을 열었지만 채울 곳을 찾지 못했습니다 — 표준 양식으로 생성됩니다");
    } catch (err) {
      toast("양식을 읽지 못했습니다: " + err.message);
    }
  }
  var zone = $("hwpxZone"), fin = $("hwpxInput");
  zone.addEventListener("click", function (e) { if (e.target.closest("button")) return; fin.click(); });
  $("hwpxChange").addEventListener("click", function (e) { e.stopPropagation(); fin.click(); });
  $("hwpxReset").addEventListener("click", async function (e) {
    e.stopPropagation();
    state.template = null;
    await clearSavedTemplate();
    refreshTemplateUI();
    toast("원본 양식 설정을 초기화했습니다 — 표준 교과협의록 양식으로 생성합니다");
  });
  fin.addEventListener("change", function () { applyTemplateFile(fin.files && fin.files[0]); fin.value = ""; });
  ["dragenter", "dragover"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("is-over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove("is-over"); }); });
  zone.addEventListener("drop", function (e) { applyTemplateFile(e.dataTransfer.files && e.dataTransfer.files[0]); });

  /* ───────── .hwpx 다운로드 ───────── */
  function saveBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  async function onDownload() {
    if (!state.stats) { toast("먼저 점수를 붙여넣거나 파일을 올려 주세요"); return; }
    var V = buildV();
    var sent = currentSentences();
    try {
      if (state.template) {
        var r = await H.buildBlob(state.template.parsed, V, "교과협의록 — " + state.meta.grade + " " + state.meta.subject + "\n" + (sent.analysis || ""));
        if (r.ok && r.matched) {
          var fn = window.HWPDOC.filenameFor(state.template.name);
          saveBlob(r.blob, fn);
          $("hwpxSub").textContent = "원본 양식 적용 — 자동 매칭 " + totalFill(r.stats) + "곳 (" + fillSummary(r.stats) + ")";
          toast(fn + " 저장 시작 — 원본 양식 " + totalFill(r.stats) + "곳 치환 · 표·글씨체·결재란 유지");
          return;
        }
        var fb = window.HWPDOC.build({ stats: state.stats, sentences: sent, meta: fullMeta(), date: dateLabel() });
        var fn2 = window.HWPDOC.filenameFor("주례중_교과협의록_양식.hwpx");
        saveBlob(fb, fn2);
        toast("원본 양식에서 채울 곳을 찾지 못해 표준 교과협의록 양식으로 저장: " + fn2);
        return;
      }
      var blob = window.HWPDOC.build({ stats: state.stats, sentences: sent, meta: fullMeta(), date: dateLabel() });
      var name = window.HWPDOC.filenameFor("주례중_교과협의록_양식.hwpx");
      saveBlob(blob, name);
      toast(name + " 저장 시작 — 표준 양식 · 원본 양식을 올리면 그 틀 그대로 채웁니다");
    } catch (err) { toast("다운로드 준비 중 문제가 생겼습니다: " + err.message); }
  }
  $("btnDownload").addEventListener("click", onDownload);

  /* ───────── 시작 ───────── */
  async function initTemplate() {
    var saved = null;
    try { saved = await loadSavedTemplate(); } catch (e) { saved = null; }
    if (saved) {
      try {
        var parsed = await H.load(saved.data);
        state.template = { name: saved.name, parsed: parsed };
      } catch (e) { state.template = null; }
    }
    refreshTemplateUI();
  }

  initPlanSubjectSelect();
  bindPlanManual();
  bindExamManual();
  switchTab("plan");
  $("scoreInput").value = E.sampleText();
  renderStats();
  initTemplate();
  renderPlanAll(true);
  renderExamAll(true);
})();
