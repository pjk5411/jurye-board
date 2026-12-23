/* 주례중학교 과정부 평가 도우미 — 화면 동작
 *  ① 평가계획·수행평가 세부계획 교차검증  · ② 고사 원안 4종 세트 검토  · ③ 성적분석·교과협의록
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
  var DOC = window.DOCREADER;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function numFmt(v) { return String(Math.round(v * 100) / 100); }
  function trimN(x) { return String(Math.round(x * 100) / 100); }
  function numStr(v) { return (typeof v === "number" && isFinite(v)) ? String(Math.round(v * 1000) / 1000) : ""; }
  function numOrNaN(s) { var t = String(s == null ? "" : s).trim(); if (!t) return NaN; var v = Number(t); return isFinite(v) ? v : NaN; }
  function splitList(s) { return String(s || "").split(/[\n,，;；]+/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function cloneObj(o) { try { return structuredClone(o); } catch (e) { return JSON.parse(JSON.stringify(o)); } }
  function stripBrackets(c) { return String(c || "").replace(/[\[\]\s]/g, ""); }
  function parseNumList(s) { return splitList(s).map(function (x) { var v = parseFloat(x); return isFinite(v) ? v : null; }).filter(function (v) { return v != null; }); }
  function range1(n) { var a = []; for (var i = 1; i <= n; i++) a.push(i); return a; }

  /* 검토 기준 학년도 — 2014~2047학년도 범위를 ◀ ▶ 스텝퍼와 숫자 직접 입력으로 고르고, 기본값은 올해입니다. */
  var NOW_YEAR = new Date().getFullYear();
  var YEAR_MIN = 2014;
  var YEAR_MAX = Math.max(2047, NOW_YEAR + 1);

  var state = {
    tab: "plan",
    target: { year: String(NOW_YEAR), semester: "1학기" },
    examTarget: { year: String(NOW_YEAR), semester: "1학기", exam: "기말고사" },
    planFiles: [], planSeq: 0,
    planOcr: [], examOcr: [], ocrSeq: 0,
    schedule: null,
    pairs: [], planSel: null,
    examDocs: [], examSets: [], examSeq: 0, examSel: null,
    stats: null,
    template: null,
    meta: { exam: "2027학년도 1학기 기말고사", grade: "1학년", subject: "과학" },
    autoSent: { analysis: "", action: "", gap: "" }
  };
  function extOfName(name) { var t = String(name || ""); var i = t.lastIndexOf("."); return i < 0 ? "" : t.slice(i + 1).toLowerCase(); }

  function dateLabel() {
    var d = new Date();
    return d.getFullYear() + ". " + (d.getMonth() + 1) + ". " + d.getDate() + ".";
  }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("is-on");
    clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove("is-on"); }, 3200);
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
  function targetLabel() { return state.target.year + "학년도 " + state.target.semester; }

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
  function locHead(l) { return [l.role, l.page, l.where].filter(Boolean).join(" · "); }
  function locHTML(l) {
    return '<div class="chk-loc"><span class="loc-pin">위치</span><span class="loc-txt">' + esc(locHead(l)) +
      (l.excerpt ? ' — <span class="loc-ex">“' + esc(l.excerpt) + '”</span>' : "") + "</span></div>";
  }
  function locCopyText(c) {
    return (c.locations || []).map(function (l) { return "   위치: " + locHead(l) + (l.excerpt ? ' — "' + l.excerpt + '"' : ""); }).join("\n");
  }
  function checkHTML(c, docId) {
    var cls = c.ok ? "pass" : c.unknown ? "warn" : "fail";
    var ico = c.ok ? "✓" : c.unknown ? "?" : "!";
    return '<div class="check ' + cls + '" data-check="' + esc(c.id) + '">' +
      '<div class="chk-top"><span class="chk-ico">' + ico + '</span><span class="chk-label">' + esc(c.label) + "</span></div>" +
      '<div class="chk-val">' + esc(c.value) + "</div>" +
      '<div class="chk-detail">' + esc(c.detail) + "</div>" +
      (c.locations && c.locations.length ? '<div class="chk-locs">' + c.locations.map(locHTML).join("") + "</div>" : "") +
      (!c.ok ? '<div class="chk-guide">↳ ' + esc(c.short || "직접 확인이 필요합니다") + "</div>" : "") +
      (!c.ok ? '<div class="chk-foot"><button class="btn btn--copy" type="button" data-copy="' + esc(c.id) + '" data-doc="' + docId + '">이 항목 안내 복사</button></div>' : "") +
      '<div class="chk-src">근거: ' + esc(c.source || "") + "</div>" +
      "</div>";
  }
  function countByStatus(list) {
    var c = { pass: 0, fail: 0, check: 0 };
    list.forEach(function (d) { c[d.status] = (c[d.status] || 0) + 1; });
    return c;
  }
  function renderChips(el, list, unit) {
    var c = countByStatus(list);
    el.innerHTML = '<span class="schip">' + unit + ' <b>' + list.length + "</b></span>" +
      '<span class="schip ok">통과 <b>' + c.pass + "</b></span>" +
      '<span class="schip bad">주의 <b>' + c.fail + "</b></span>" +
      '<span class="schip warn">확인 필요 <b>' + c.check + "</b></span>";
  }

  /* ══════════════ ① 평가계획 · 수행평가 세부계획 교차검증 ══════════════ */
  function pairKeyOf(p) { return (p.grade || "?") + "|" + (p.subject || "?") + "|" + (p.semester || "?"); }
  function rebuildPairs() {
    var plans = {}, details = {}, notes = [];
    state.planFiles.forEach(function (f) {
      if ((f.kind === "plan" || f.kind === "mixed") && f.plan) {
        var k = pairKeyOf(f.plan);
        if (plans[k] && plans[k].fileName !== f.plan.fileName) notes.push((f.plan.grade || "?") + " " + (f.plan.subject || "?") + " 평가계획서가 새로 올라와 교체했습니다");
        plans[k] = f.plan;
      }
      if ((f.kind === "detail" || f.kind === "mixed") && f.detail) {
        var k2 = pairKeyOf(f.detail);
        if (details[k2] && details[k2].fileName !== f.detail.fileName) notes.push((f.detail.grade || "?") + " " + (f.detail.subject || "?") + " 수행평가 세부계획이 새로 올라와 교체했습니다");
        details[k2] = f.detail;
      }
    });
    var keys = [], seen = {};
    Object.keys(plans).concat(Object.keys(details)).forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });
    keys.sort(function (a, b) {
      var ga = parseInt(a, 10) || 9, gb = parseInt(b, 10) || 9; if (ga !== gb) return ga - gb;
      return a.localeCompare(b);
    });
    state.pairs = keys.map(function (k) {
      var r = A.crossCheck(plans[k] || null, details[k] || null, state.target);
      r.key = k; r.manual = false; r.autoPlan = plans[k] || null; r.autoDetail = details[k] || null;
      return r;
    });
    if (!state.pairs.some(function (r) { return r.key === state.planSel; })) state.planSel = state.pairs.length ? state.pairs[0].key : null;
    return notes;
  }
  function recomputeOne(r) {
    var nc = A.crossCheck(r.plan, r.detail, state.target);
    r.checks = nc.checks; r.total = nc.total; r.passed = nc.passed; r.failed = nc.failed; r.unknown = nc.unknown;
    r.status = nc.status; r.summary = nc.summary; r.grade = nc.grade; r.subject = nc.subject; r.semester = nc.semester; r.year = nc.year;
  }
  function findPair(key) { for (var i = 0; i < state.pairs.length; i++) if (state.pairs[i].key === key) return state.pairs[i]; return null; }

  async function handlePlanFiles(files) {
    if (!files.length) return;
    var added = 0, hwpSkipped = false, failed = [], unknown = [], mixedNames = [], badType = [], ocrAdded = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var ext = extOfName(f.name);
      if (ext === "hwp") { hwpSkipped = true; continue; }
      if (["hwpx", "pdf", "jpg", "jpeg", "png"].indexOf(ext) < 0) { badType.push(f.name); continue; }
      try {
        var r = await DOC.readFile(f, function (st) { showOcrProg("plan", st.text, st.pct); });
        hideOcrProg("plan");
        var doc = r.doc;
        var cls = A.classifyDoc(doc, f.name);
        state.planFiles = state.planFiles.filter(function (x) { return x.name !== f.name; });
        state.planOcr = state.planOcr.filter(function (d) { return d.name !== f.name; });
        var rec = { id: ++state.planSeq, name: f.name, kind: cls.kind, cls: cls, doc: doc, plan: null, detail: null, source: r.source, ocr: !!r.ocr, draftId: null };
        if (r.ocr && r.draft) {
          var did = ++state.ocrSeq;
          state.planOcr.push({ id: did, name: f.name, pages: r.draft.pages, kind: r.source === "ocr" ? "image" : "pdf" });
          rec.draftId = did; ocrAdded++;
        }
        if (cls.kind === "plan" || cls.kind === "mixed") rec.plan = A.parsePlan(doc, f.name);
        if (cls.kind === "detail" || cls.kind === "mixed") rec.detail = A.parseDetail(doc, f.name);
        if (cls.kind === "mixed") mixedNames.push(f.name);
        if (cls.kind === "unknown") { unknown.push(f.name); continue; }
        state.planFiles.push(rec);
        added++;
      } catch (e) { hideOcrProg("plan"); failed.push(f.name + (e && e.message ? " — " + e.message : "")); }
    }
    renderOcrCard("plan");
    if (hwpSkipped) toast(OLD_HWP_MSG);
    else if (badType.length && !added && !unknown.length) toast("지원하지 않는 형식: " + badType[0] + " — .hwpx · .pdf · .jpg/.png");
    else if (failed.length && !added && !unknown.length) toast("파일을 읽지 못했습니다: " + failed[0]);
    else if (unknown.length && !added) toast("평가계획서·수행평가 세부계획으로 인식하지 못했습니다" + (ocrAdded ? " — 아래에서 글자를 고쳐 다시 분석해 보세요: " + unknown[0] : ": " + unknown[0]));
    if (added) {
      rebuildPairs();
      renderPlanAll(true);
      var c = countByStatus(state.pairs);
      toast(added + "개 분석 완료 — " + state.pairs.length + "쌍 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check + (ocrAdded ? " · 사진 " + ocrAdded + "장은 오타 확인 필요" : ""));
      if (mixedNames.length) setTimeout(function () { toast("한 파일에 평가계획과 세부계획이 함께 있습니다 — 분리해 주세요: " + mixedNames[0]); }, 3400);
    }
  }
  async function handlePlanFilesByName(arr) {
    var files = arr.map(function (o) { return { name: o.name, arrayBuffer: function () { return fetch(o.url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); }); } }; });
    await handlePlanFiles(files);
  }

  function renderPlanChips() {
    var el = $("planChips"), c = countByStatus(state.pairs);
    el.innerHTML = '<span class="schip">과목·학년 <b>' + state.pairs.length + "</b>쌍</span>" +
      '<span class="schip ok">통과 <b>' + c.pass + "</b></span>" +
      '<span class="schip bad">주의 <b>' + c.fail + "</b></span>" +
      '<span class="schip warn">확인 필요 <b>' + c.check + "</b></span>";
  }
  function planRatioText(r) {
    var p = r.plan;
    if (!p) return "평가계획서 없음";
    if (p.examCount === 0 && !p.hasWeights) return "자유학기제 · 지필 없음";
    var bits = [];
    if (p.examCount) bits.push("지필 " + p.examCount + "회 " + (isFinite(p.examTotal) ? trimN(p.examTotal) + "%" : "?"));
    else bits.push("지필 0회");
    bits.push("수행 " + (isFinite(p.perfTotal) ? trimN(p.perfTotal) + "%" : "?") + "(" + p.perfAreas.length + "영역)");
    return bits.join(" · ");
  }
  function crossMini(r) {
    var map = {}; r.checks.forEach(function (c) { map[c.id] = c; });
    if (!r.detail) return '<span class="mini wait" title="수행평가 세부계획 .hwpx를 올리면 성취기준·단계·배점을 자동으로 대조합니다">세부계획 파일 대기</span>';
    var parts = [];
    ["codes", "steps", "points"].forEach(function (id) {
      var c = map[id];
      var nm = id === "codes" ? "성취기준" : id === "steps" ? "단계↔채점표" : "배점·미제출";
      parts.push('<span class="mini ' + (c.ok ? "ok" : c.unknown ? "warn" : "bad") + '">' + nm + " " + (c.ok ? "✓" : c.unknown ? "?" : "!") + "</span>");
    });
    return parts.join("");
  }
  function renderPlanMatrix() {
    var pairs = state.pairs;
    renderPlanChips();
    $("planMatrixCard").hidden = pairs.length === 0;
    renderPlanFiles();
    if (!pairs.length) { $("planMatrix").innerHTML = ""; return; }
    $("planMatrixCnt").textContent = "· " + pairs.length + "쌍";
    var html = '<div class="mrow mrow--cross mrow--head" role="row"><span>학년/과목</span><span>문서</span><span>지필·수행</span><span>교차 점검</span><span>결과</span><span></span></div>';
    pairs.forEach(function (r) {
      var docs = (r.hasPlan ? '<span class="dbadge ok">계획 ✓</span>' : '<span class="dbadge bad">계획 –</span>') +
        (r.hasDetail ? '<span class="dbadge ok">세부 ✓</span>' : '<span class="dbadge bad">세부 –</span>');
      html += '<div class="mrow mrow--cross' + (r.key === state.planSel ? " is-sel" : "") + '" role="row" data-key="' + esc(r.key) + '" tabindex="0">' +
        '<span class="mc mc-subj" data-label="학년/과목"><b>' + esc((r.grade || "학년 미상") + " " + (r.subject || "과목 미상")) + "</b><small>" + esc((r.year || "?") + "학년도 " + (r.semester || "?")) + "</small></span>" +
        '<span class="mc mc-docs" data-label="문서">' + docs + "</span>" +
        '<span class="mc mc-ratio" data-label="지필·수행">' + esc(planRatioText(r)) + "</span>" +
        '<span class="mc mc-mini" data-label="교차 점검">' + crossMini(r) + "</span>" +
        '<span class="mc mc-stat" data-label="결과">' + statusBadge(r.status) + "</span>" +
        '<span class="mc mc-del"><button class="rowdel" type="button" data-del="' + esc(r.key) + '" aria-label="이 쌍의 파일 빼기">✕</button></span>' +
        '<span class="mc mc-sum" data-label="요약">' + esc(r.summary) + "</span>" +
        "</div>";
    });
    $("planMatrix").innerHTML = html;
  }
  function renderPlanFiles() {
    var el = $("planFiles");
    if (!state.planFiles.length) { el.innerHTML = ""; return; }
    var kindName = { plan: "평가계획서", detail: "수행평가 세부계획", mixed: "평가계획+세부계획 혼재" };
    el.innerHTML = '<span class="fchips-lab">업로드한 파일</span>' + state.planFiles.map(function (f) {
      var c = f.cls;
      var meta = (c.year || "?") + "학년도 " + (c.semester || "?") + " · " + (c.grade || "?") + " " + (c.subject || "?");
      return '<span class="fchip' + (f.kind === "mixed" ? " warn" : "") + '"><b>' + esc(kindName[f.kind] || f.kind) + (f.ocr ? " · 사진OCR" : (f.source === "pdf" ? " · PDF" : "")) + "</b> " + esc(meta) + " · " + esc(f.name.length > 34 ? f.name.slice(0, 30) + "…" : f.name) + "</span>";
    }).join("");
  }

  function crossRows(r) {
    var p = r.plan || {}, d = r.detail || {};
    function v(x) { return esc(x == null || x === "" ? "–" : x); }
    var rows = [];
    var pPeriod = [(p.year || "?") + "학년도", (p.semester || "?"), (p.grade || "?"), (p.subject || "?")].join(" · ");
    var dPeriod = [(d.year || "?") + "학년도", (d.semester || "?"), (d.grade || "?"), (d.subject || "?")].join(" · ");
    var cPeriod = r.checks[0];
    rows.push({ item: "학년도·학기·학년·과목", plan: pPeriod, detail: dPeriod, verdict: cPeriod.status === "pass" ? "일치" : cPeriod.status === "fail" ? "불일치" : "확인 필요", ok: cPeriod.status });
    var examTxt = p.examAreas && p.examAreas.length ? p.examAreas.map(function (a) { return a.name + " " + (isFinite(a.weight) ? trimN(a.weight) + "%" : "비율없음"); }).join(" · ") + (isFinite(p.essay) ? " · 서·논술형 " + trimN(p.essay) + "%" : "") : (p.examCount === 0 ? "지필 없음" : "–");
    rows.push({ item: "지필평가 (횟수·비율·서·논술형)", plan: examTxt, detail: "–", verdict: r.checks[1].status === "pass" ? "기준 충족" : r.checks[1].status === "fail" ? "기준 미달" : "확인 필요", ok: r.checks[1].status });
    var perfTxt = p.perfAreas && p.perfAreas.length ? p.perfAreas.map(function (a) { return a.name + (isFinite(a.weight) ? "(" + trimN(a.weight) + "%)" : ""); }).join(", ") + (isFinite(p.perfTotal) ? " = " + trimN(p.perfTotal) + "%" : "") : "–";
    var dPerf = d.projects && d.projects.length ? d.projects.map(function (x) { return x.name + (isFinite(x.ratio) ? "(" + trimN(x.ratio) + "%)" : ""); }).join(", ") + (isFinite(d.ratioTotal) ? " = " + trimN(d.ratioTotal) + "%" : "") : "–";
    rows.push({ item: "수행평가 영역(비중)", plan: perfTxt, detail: dPerf, verdict: (isFinite(p.perfTotal) && isFinite(d.ratioTotal) && Math.abs(p.perfTotal - d.ratioTotal) < 0.01) ? "합계 일치" : (!p.hasWeights ? "자유학기제" : "확인"), ok: (isFinite(p.perfTotal) && isFinite(d.ratioTotal) && Math.abs(p.perfTotal - d.ratioTotal) < 0.01) ? "pass" : "check" });
    rows.push({ item: "교과별 필수 비율", plan: r.checks[2].value, detail: "–", verdict: r.checks[2].status === "pass" ? "기준 충족" : r.checks[2].status === "fail" ? "기준 미달" : "확인 필요", ok: r.checks[2].status });
    rows.push({ item: "성취기준 코드 (수행)", plan: (p.codesPerf || []).join(", ") || "–", detail: (d.codes || []).join(", ") || "–", verdict: r.checks[3].status === "pass" ? "일치 " + (p.codesPerf || []).length + "/" + (d.codes || []).length : r.checks[3].status === "fail" ? "불일치" : "확인 필요", ok: r.checks[3].status });
    var pAreas = (p.perfAreas || []).length, dProjs = (d.projects || []).length;
    rows.push({ item: "수행 영역 ↔ 세부 프로젝트", plan: pAreas ? pAreas + "개 영역" : "–", detail: dProjs ? dProjs + "개 프로젝트" : "–", verdict: (pAreas && dProjs && pAreas === dProjs) ? "일치" : (!dProjs ? "세부계획 없음" : "확인 필요"), ok: (pAreas && dProjs && pAreas === dProjs) ? "pass" : "check" });
    var stepTxt = (d.projects || []).map(function (x) { return x.name + " " + (isFinite(x.declaredSteps) ? x.declaredSteps : "?") + "단계↔" + (isFinite(x.rubricSteps) ? x.rubricSteps : "?") + "행"; }).join(" · ") || "–";
    rows.push({ item: "단계 수 ↔ 채점기준표 행", plan: "–", detail: stepTxt, verdict: r.checks[4].status === "pass" ? "일치" : r.checks[4].status === "fail" ? "불일치" : "확인 필요", ok: r.checks[4].status });
    var ptTxt = (d.projects || []).map(function (x) { return x.name + " 배점 " + (isFinite(x.stepMaxSum) ? trimN(x.stepMaxSum) : "–") + "점 · 최하점 " + (isFinite(x.defaultMin) ? trimN(x.defaultMin) : "–") + "점"; }).join(" · ") || "–";
    rows.push({ item: "배점 합계 100점 · 미제출 기본점수", plan: isFinite(p.defaultScore) ? "계획서 기본점수 " + trimN(p.defaultScore) + "점" : "계획서 기본점수 표기 없음", detail: ptTxt + (isFinite(d.statedDefault) ? " · 본문 " + trimN(d.statedDefault) + "점" : ""), verdict: r.checks[5].status === "pass" ? "일치" : r.checks[5].status === "fail" ? "불일치" : "확인 필요", ok: r.checks[5].status });
    rows.push({ item: "총괄표 반영", plan: r.checks[6].status === "pass" ? r.checks[6].value.replace(/^총괄표 반영 — /, "") : "–", detail: "–", verdict: r.checks[6].status === "pass" ? "반영됨" : "확인 필요", ok: r.checks[6].status });
    return rows;
  }
  function renderCrossTable(r) {
    var rows = crossRows(r);
    var html = '<div class="xrow xrow--head"><span>항목</span><span>평가계획서</span><span>수행평가 세부계획</span><span>판정</span></div>';
    rows.forEach(function (row) {
      var cls = row.ok === "pass" ? "ok" : row.ok === "fail" ? "bad" : "warn";
      html += '<div class="xrow"><span class="xc-item">' + esc(row.item) + "</span>" +
        '<span class="xc-plan" data-label="평가계획서">' + esc(row.plan) + "</span>" +
        '<span class="xc-detail" data-label="세부계획">' + esc(row.detail) + "</span>" +
        '<span class="xc-verdict"><span class="vtag ' + cls + '">' + esc(row.verdict) + "</span></span></div>";
    });
    $("planCross").innerHTML = html;
  }
  function planMetaChips(r) {
    var p = r.plan, d = r.detail, chips = [];
    if (p) {
      if (p.orientation) chips.push("평가표 <b>" + (p.orientation === "row" ? "가로형(라벨 행)" : "세로형(머리글 열)") + "</b>");
      if (p.examCount === 0 && !p.hasWeights) chips.push("자유학기제(지필·비율 없음)");
      if (isFinite(p.examTotal) || isFinite(p.perfTotal)) chips.push("지필 <b>" + (isFinite(p.examTotal) ? trimN(p.examTotal) : "–") + "%</b> + 수행 <b>" + (isFinite(p.perfTotal) ? trimN(p.perfTotal) : "–") + "%</b>");
      if (isFinite(p.essay)) chips.push("서·논술형 <b>" + trimN(p.essay) + "%</b>");
      chips.push("성취기준 <b>" + (p.codesPerf || []).length + "개</b>");
      chips.push("수행 영역 <b>" + (p.perfAreas || []).length + "개</b>");
    }
    if (d) chips.push("세부 프로젝트 <b>" + (d.projects || []).length + "개</b>");
    if (!chips.length) return '<span class="mchip mchip--none">자동으로 읽은 값이 없습니다 — 값 직접 확인·수정에서 넣어 주세요</span>';
    return chips.map(function (c) { return '<span class="mchip">' + c + "</span>"; }).join("");
  }
  function renderPlanDetail(refillManual) {
    var r = findPair(state.planSel);
    if (!r) { $("planDetail").hidden = true; return; }
    $("planDetail").hidden = false;
    var names = [r.plan && r.plan.fileName, r.detail && r.detail.fileName].filter(Boolean);
    $("planDetailTitle").textContent = (r.grade || "학년 미상") + " " + (r.subject || "과목 미상") + " — 교차검증 상세";
    $("planDetailSub").textContent = (names.length ? names.join(" ↔ ") : "파일 없음") + (r.manual ? " · 직접 수정값 적용 중" : "");
    setBadge($("planDetailBadge"), r);
    $("planMetaStrip").innerHTML = planMetaChips(r);
    renderCrossTable(r);
    $("planChecks").innerHTML = r.checks.map(function (c) { return checkHTML(c, r.key); }).join("");
    if (!$("planManual").hidden && refillManual) fillPlanManual(r);
  }
  function renderPlanSummary() {
    var rows = A.buildSummaryRows(state.pairs);
    $("planSummaryCard").hidden = rows.length === 0;
    if (!rows.length) { $("planSummaryTable").innerHTML = ""; return; }
    $("planSummaryCnt").textContent = "· " + rows.length + "과목(학년)";
    var head = ["교과", "학년", "1학기 중간", "1학기 기말", "2학기 중간", "2학기 기말", "과정중심수행평가 영역(%)", "점검상태"];
    var html = "<thead><tr>" + head.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (row) {
      var perf = row.perf.map(function (a) { return a.name + (a.weight ? "(" + trimN(a.weight) + "%)" : ""); }).join(", ");
      if (row.freeSemester) perf = "자유학기제 — " + perf;
      var cells = [row.subject, row.grade, row.m1 || "-", row.f1 || "-", row.m2 || "-", row.f2 || "-", perf || "-",
        '<span class="stat ' + (row.status === "pass" ? "ok" : row.status === "fail" ? "bad" : "warn") + '">' + (row.status === "pass" ? "통과" : row.status === "fail" ? "주의" : "확인 필요") + "</span>"];
      html += "<tr>" + cells.map(function (c, i) { return "<td data-label=\"" + esc(head[i]) + "\">" + (i === 7 ? c : esc(c)) + "</td>"; }).join("") + "</tr>";
    });
    html += "</tbody>";
    $("planSummaryTable").innerHTML = html;
  }
  function renderPlanAll(refillManual) {
    renderPlanMatrix();
    renderPlanDetail(refillManual !== false);
    renderPlanSummary();
  }

  /* ── 검토 기준(학년도·학기) — ◀ 2026학년도 ▶ 스텝퍼 + 숫자 직접 입력 ── */
  function allYears() { var a = []; for (var y = YEAR_MAX; y >= YEAR_MIN; y--) a.push(String(y)); return a; }
  function clampYear(n) { n = Math.round(n); return Math.min(YEAR_MAX, Math.max(YEAR_MIN, n)); }
  function parseYear(raw) {
    var t = String(raw == null ? "" : raw).trim();
    if (!/^\d+$/.test(t)) return NaN;
    var n = parseInt(t, 10);
    return isFinite(n) ? n : NaN;
  }
  function buildYearControls() {
    var years = allYears();
    $("pmYear").innerHTML = '<option value="">표기 없음</option>' + years.map(function (y) {
      return '<option value="' + y + '">' + y + '학년도</option>';
    }).join("");
    var inp = $("targetYearInput");
    inp.setAttribute("min", String(YEAR_MIN)); inp.setAttribute("max", String(YEAR_MAX));
    inp.setAttribute("aria-label", "학년도 직접 입력 (" + YEAR_MIN + "~" + YEAR_MAX + ")");
    $("targetYearStepper").setAttribute("aria-label", "검토 기준 학년도 (" + YEAR_MIN + "~" + YEAR_MAX + ")");
    var exInp = $("examYearInput");
    if (exInp) {
      exInp.setAttribute("min", String(YEAR_MIN)); exInp.setAttribute("max", String(YEAR_MAX));
      exInp.setAttribute("aria-label", "학년도 직접 입력 (" + YEAR_MIN + "~" + YEAR_MAX + ")");
    }
    var exStep = $("examYearStepper");
    if (exStep) exStep.setAttribute("aria-label", "검토 기준 학년도 (" + YEAR_MIN + "~" + YEAR_MAX + ")");
  }
  function syncTargetUI() {
    var year = state.target.year, sem = state.target.semester;
    $("segTargetSem").querySelectorAll("button").forEach(function (x) {
      var on = x.dataset.v === sem;
      x.classList.toggle("is-on", on); x.classList.toggle("acc", on);
      x.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var inp = $("targetYearInput"); if (inp.value !== String(year)) inp.value = year;
    var n = Number(year);
    $("targetYearPrev").disabled = !(n > YEAR_MIN);
    $("targetYearNext").disabled = !(n < YEAR_MAX);
    $("targetYearStepper").dataset.year = String(year);
    $("targetNote").textContent = "기준: " + targetLabel();
  }
  function setTarget(year, sem) {
    state.target.year = String(year); state.target.semester = sem;
    syncTargetUI();
  }
  function bindTarget() {
    function applyTarget(year, sem) {
      if (year != null) state.target.year = String(year);
      if (sem != null) state.target.semester = sem;
      syncTargetUI();
      state.pairs.forEach(recomputeOne);
      renderPlanAll(false);
      if (state.pairs.length) {
        var c = countByStatus(state.pairs);
        toast("검토 기준 " + targetLabel() + " 적용 — 주의 " + c.fail + " · 확인 필요 " + c.check);
      }
    }
    function stepYear(delta) {
      var cur = Number(state.target.year); if (!isFinite(cur)) cur = NOW_YEAR;
      var nxt = clampYear(cur + delta);
      if (nxt !== cur) applyTarget(String(nxt), null);
    }
    function commitYearInput() {
      var inp = $("targetYearInput");
      var typed = parseYear(inp.value);
      if (!isFinite(typed)) { /* 빈칸·숫자가 아니면 직전 유효 연도로 안전 복귀 */
        syncTargetUI();
        toast("학년도는 " + YEAR_MIN + "~" + YEAR_MAX + " 사이 숫자로 넣어 주세요 — " + state.target.year + "학년도로 되돌렸습니다");
        return;
      }
      var nxt = clampYear(typed);
      if (String(nxt) !== String(state.target.year)) applyTarget(String(nxt), null);
      else syncTargetUI(); /* 입력칸 표기를 유효 연도로 정리(예: 02026) */
      if (nxt !== typed) toast("학년도는 " + YEAR_MIN + "~" + YEAR_MAX + " 범위라 " + nxt + "학년도로 맞췄습니다");
    }
    $("targetYearPrev").addEventListener("click", function () { stepYear(-1); });
    $("targetYearNext").addEventListener("click", function () { stepYear(1); });
    var yin = $("targetYearInput");
    yin.addEventListener("change", commitYearInput);
    yin.addEventListener("blur", commitYearInput);
    yin.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); commitYearInput(); this.blur(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); stepYear(1); }
      else if (e.key === "ArrowDown") { e.preventDefault(); stepYear(-1); }
    });
    $("segTargetSem").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      applyTarget(null, b.dataset.v);
    });
  }

  /* ══════════════ OCR 진행 표시 · 사진에서 읽은 글자 미리보기 ══════════════ */
  function showOcrProg(which, text, pct) {
    var el = $(which + "OcrProg"); if (!el) return;
    el.hidden = false;
    el.querySelector(".ocr-prog-txt").textContent = text || "사진 글자 읽는 중… 0%";
    var bar = el.querySelector(".ocr-prog-bar i"); if (bar) bar.style.width = Math.max(0, Math.min(100, pct || 0)) + "%";
  }
  function hideOcrProg(which) { var el = $(which + "OcrProg"); if (el) el.hidden = true; }

  function ocrListOf(tab) { return tab === "plan" ? state.planOcr : state.examOcr; }
  function renderOcrCard(tab) {
    var list = ocrListOf(tab), card = $(tab + "OcrCard"), el = $(tab + "OcrList"), cnt = $(tab + "OcrCnt");
    if (!card) return;
    if (!list.length) { card.hidden = true; el.innerHTML = ""; return; }
    card.hidden = false; cnt.textContent = "· " + list.length + "장";
    el.innerHTML = list.map(function (d) {
      var txt = DOC.draftText(d.pages);
      var meta = d.pages.length > 1 ? d.pages.length + "쪽" : (d.kind === "pdf" ? "스캔 PDF 1쪽" : "사진 1장");
      return '<div class="ocr-item" data-ocr-id="' + d.id + '">' +
        '<div class="ocr-item-h"><b>' + esc(d.name) + '</b><span class="ocr-meta">' + meta + ' · 읽은 글자 ' + txt.replace(/\s/g, "").length + '자</span>' +
        '<button class="btn btn--copy" type="button" data-ocr-redo="' + d.id + '">고친 글자로 다시 분석</button>' +
        '<button class="btn btn--ghost btn--sm" type="button" data-ocr-del="' + d.id + '">빼기</button></div>' +
        '<textarea class="ocr-text" data-ocr-text="' + d.id + '" rows="5" spellcheck="false" aria-label="' + esc(d.name) + ' OCR 글자 수정">' + esc(txt) + '</textarea></div>';
    }).join("");
  }
  function reanalyzeOcrDoc(tab, d) {
    try {
      var doc = DOC.docFromDraft(d.pages);
      if (tab === "plan") {
        var cls = A.classifyDoc(doc, d.name);
        var rec = null; state.planFiles.forEach(function (x) { if (x.draftId === d.id) rec = x; });
        if (cls.kind === "unknown") {
          state.planFiles = state.planFiles.filter(function (x) { return x.draftId !== d.id; });
          rebuildPairs(); renderPlanAll(true);
          toast("읽은 글자로는 평가계획서로 인식하지 못했습니다 — 글자를 더 고쳐 보세요");
          return;
        }
        if (!rec) { rec = { id: ++state.planSeq, name: d.name, draftId: d.id, source: "ocr", ocr: true }; state.planFiles.push(rec); }
        rec.doc = doc; rec.kind = cls.kind; rec.cls = cls; rec.plan = null; rec.detail = null; rec.ocr = true;
        if (cls.kind === "plan" || cls.kind === "mixed") rec.plan = A.parsePlan(doc, d.name);
        if (cls.kind === "detail" || cls.kind === "mixed") rec.detail = A.parseDetail(doc, d.name);
        rebuildPairs(); renderPlanAll(true);
        var c = countByStatus(state.pairs);
        toast(cls.kind === "unknown" ? "읽은 글자로는 평가계획서로 인식하지 못했습니다 — 글자를 더 고쳐 보세요" : "고친 글자로 다시 분석했습니다 — " + state.pairs.length + "쌍 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check);
      } else {
        var parsed = A.parseExamDoc(doc, d.name);
        parsed.source = "ocr"; parsed.ocr = true;
        var rec2 = null; state.examDocs.forEach(function (x) { if (x.draftId === d.id) rec2 = x; });
        if (parsed.kind === "unknown") {
          state.examDocs = state.examDocs.filter(function (x) { return x.draftId !== d.id; });
          rebuildExamSets(); renderExamAll(true);
          toast("읽은 글자로는 고사 원안 4종으로 인식하지 못했습니다 — 글자를 더 고쳐 보세요");
          return;
        }
        if (!rec2) { rec2 = { id: ++state.examSeq, fileName: d.name, draftId: d.id, source: "ocr", ocr: true }; state.examDocs.push(rec2); }
        rec2.doc = doc; rec2.kind = parsed.kind; rec2.parsed = parsed;
        rebuildExamSets(); renderExamAll(true);
        var c2 = countByStatus(state.examSets.map(function (x) { return x.res; }));
        toast(parsed.kind === "unknown" ? "읽은 글자로는 고사 원안 4종으로 인식하지 못했습니다 — 글자를 더 고쳐 보세요" : "고친 글자로 다시 분석했습니다 — " + state.examSets.length + "세트 · 주의 " + c2.fail + " · 확인 필요 " + c2.check);
      }
    } catch (err) { toast("다시 분석하지 못했습니다: " + err.message); }
  }
  function bindOcrList(tab) {
    var el = $(tab + "OcrList"); if (!el) return;
    el.addEventListener("click", function (e) {
      var redo = e.target.closest("[data-ocr-redo]"), del = e.target.closest("[data-ocr-del]");
      var list = ocrListOf(tab), d = null;
      if (redo) {
        var id = Number(redo.dataset.ocrRedo);
        list.forEach(function (x) { if (x.id === id) d = x; });
        if (!d) return;
        var ta = el.querySelector('textarea[data-ocr-text="' + id + '"]');
        d.pages = DOC.pagesFromDraftText(ta ? ta.value : "", d.pages[0] ? d.pages[0].label : "사진 1");
        reanalyzeOcrDoc(tab, d);
      } else if (del) {
        var did = Number(del.dataset.ocrDel);
        if (tab === "plan") {
          state.planOcr = state.planOcr.filter(function (x) { return x.id !== did; });
          state.planFiles = state.planFiles.filter(function (x) { return x.draftId !== did; });
          rebuildPairs(); renderPlanAll(true);
        } else {
          state.examOcr = state.examOcr.filter(function (x) { return x.id !== did; });
          state.examDocs = state.examDocs.filter(function (x) { return x.draftId !== did; });
          rebuildExamSets(); renderExamAll(true);
        }
        renderOcrCard(tab);
        toast("사진 문서를 뺐습니다");
      }
    });
  }

  /* ══════════════ 탭② 검토 기준(학년도·학기·고사) ══════════════ */
  function examTargetLabel() { return state.examTarget.year + "학년도 " + state.examTarget.semester + " " + state.examTarget.exam; }
  function syncExamTargetUI() {
    var t = state.examTarget;
    $("segExamSem").querySelectorAll("button").forEach(function (x) { var on = x.dataset.v === t.semester; x.classList.toggle("is-on", on); x.classList.toggle("acc", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
    $("segExamName").querySelectorAll("button").forEach(function (x) { var on = x.dataset.v === t.exam; x.classList.toggle("is-on", on); x.classList.toggle("acc", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
    var inp = $("examYearInput"); if (inp.value !== String(t.year)) inp.value = t.year;
    var n = Number(t.year);
    $("examYearPrev").disabled = !(n > YEAR_MIN);
    $("examYearNext").disabled = !(n < YEAR_MAX);
    $("examYearStepper").dataset.year = String(t.year);
    $("examTargetNote").textContent = "기준: " + examTargetLabel();
  }
  function applyExamTarget(year, sem, exam) {
    if (year != null) state.examTarget.year = String(year);
    if (sem != null) state.examTarget.semester = sem;
    if (exam != null) state.examTarget.exam = exam;
    syncExamTargetUI();
    state.examSets.forEach(recomputeExamSet);
    renderExamAll(false);
    if (state.examSets.length) {
      var c = countByStatus(state.examSets.map(function (s) { return s.res; }));
      toast("검토 기준 " + examTargetLabel() + " 적용 — 주의 " + c.fail + " · 확인 필요 " + c.check);
    }
  }
  function bindExamTarget() {
    function stepYear(delta) {
      var cur = Number(state.examTarget.year); if (!isFinite(cur)) cur = NOW_YEAR;
      var nxt = clampYear(cur + delta);
      if (nxt !== cur) applyExamTarget(String(nxt), null, null);
    }
    function commitYearInput() {
      var inp = $("examYearInput");
      var typed = parseYear(inp.value);
      if (!isFinite(typed)) {
        syncExamTargetUI();
        toast("학년도는 " + YEAR_MIN + "~" + YEAR_MAX + " 사이 숫자로 넣어 주세요 — " + state.examTarget.year + "학년도로 되돌렸습니다");
        return;
      }
      var nxt = clampYear(typed);
      if (String(nxt) !== String(state.examTarget.year)) applyExamTarget(String(nxt), null, null);
      else syncExamTargetUI();
      if (nxt !== typed) toast("학년도는 " + YEAR_MIN + "~" + YEAR_MAX + " 범위라 " + nxt + "학년도로 맞췄습니다");
    }
    $("examYearPrev").addEventListener("click", function () { stepYear(-1); });
    $("examYearNext").addEventListener("click", function () { stepYear(1); });
    var yin = $("examYearInput");
    yin.addEventListener("change", commitYearInput);
    yin.addEventListener("blur", commitYearInput);
    yin.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); commitYearInput(); this.blur(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); stepYear(1); }
      else if (e.key === "ArrowDown") { e.preventDefault(); stepYear(-1); }
    });
    $("segExamSem").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) applyExamTarget(null, b.dataset.v, null); });
    $("segExamName").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) applyExamTarget(null, null, b.dataset.v); });
  }

  /* ══════════════ 학교 시험일정표 — 업로드·수정 미리보기·대조 ══════════════ */
  function scheduleCtxYear() { return state.examTarget && state.examTarget.year ? state.examTarget.year : String(NOW_YEAR); }
  function scheduleRowsChanged() { state.examSets.forEach(recomputeExamSet); renderExamAll(false); }
  function renderSchedule() {
    var sc = state.schedule;
    var wrap = $("schedPreviewWrap"), note = $("schedEmptyNote"), tbl = $("schedTable");
    if (!sc) {
      wrap.hidden = true; note.hidden = false; tbl.innerHTML = "";
      $("schedChips").innerHTML = '<span class="schip">일정 <b>0</b>행</span>';
      $("schedOcrBox").hidden = true;
      $("schedZeroWarn").hidden = true;
      $("schedPeriodNotice").hidden = true;
      return;
    }
    var rows = sc.rows || [];
    wrap.hidden = false; note.hidden = true;
    var zeroWarn = !!(sc.fileName && rows.length === 0);
    $("schedZeroWarn").hidden = !zeroWarn;
    if (zeroWarn) {
      $("schedZeroWarn").innerHTML = '⚠ 시험일정표를 올렸지만 읽은 일정이 0행입니다 — 표를 직접 확인·추가하기 전에는 시행일·교시 대조가 되지 않습니다' +
        (sc.parseError ? ' <span class="sched-warn-sub">(' + esc(sc.parseError) + ')</span>' : "");
    }
    $("schedChips").innerHTML = '<span class="schip' + (zeroWarn ? ' warn' : '') + '">일정 <b>' + rows.length + '</b>행</span>' +
      (sc.fileName ? '<span class="schip">' + esc(sc.fileName.length > 30 ? sc.fileName.slice(0, 27) + "…" : sc.fileName) + '</span>' : "") +
      (sc.ocr ? '<span class="schip warn">사진에서 읽음(OCR)</span>' : "") +
      (sc.periodInferred && sc.periodConfirmed ? '<span class="schip ok">교시 추정 확인됨</span>' : "");
    $("schedOcrBox").hidden = !sc.ocr;
    if (sc.ocr) $("schedOcrText").value = sc.ocrText || "";
    /* 교시 머리글이 잘려 추정한 경우 — 교시 번호를 확인/미세 조정하도록 안내 */
    var pNotice = $("schedPeriodNotice");
    if (sc.periodInferred && !sc.periodConfirmed) {
      pNotice.hidden = false;
      var fp = sc.firstPeriod || 1;
      $("schedFirstPeriodLabel").textContent = "왼쪽 첫 칸 = " + fp + "교시";
      $("schedShiftPrev").disabled = fp <= 1;
      $("schedShiftNext").disabled = fp >= 8;
    } else pNotice.hidden = true;
    var html = '<thead><tr><th>#</th><th>학년</th><th>과목</th><th>시행일 (YYYY-MM-DD)</th><th>교시</th><th></th></tr></thead><tbody>';
    rows.forEach(function (r, i) {
      html += '<tr data-row="' + i + '">' +
        '<td class="sched-rowno" data-label="#">' + (i + 1) + '</td>' +
        '<td data-label="학년"><input class="sched-grade" data-field="grade" data-row="' + i + '" value="' + esc(r.grade || "") + '" aria-label="' + (i + 1) + '행 학년"></td>' +
        '<td data-label="과목"><input class="sched-subject" data-field="subject" data-row="' + i + '" value="' + esc(r.subject || "") + '" aria-label="' + (i + 1) + '행 과목"></td>' +
        '<td data-label="시행일"><input class="sched-date" data-field="date" data-row="' + i + '" value="' + esc(r.date || "") + '" placeholder="YYYY-MM-DD" aria-label="' + (i + 1) + '행 시행일"></td>' +
        '<td data-label="교시"><input class="sched-period" data-field="period" data-row="' + i + '" value="' + esc(r.period || "") + '" placeholder="3교시" aria-label="' + (i + 1) + '행 교시"></td>' +
        '<td class="sched-actions"><button class="rowdel" type="button" data-sched-del="' + i + '" aria-label="' + (i + 1) + '행 삭제">✕</button></td></tr>';
    });
    html += "</tbody>";
    tbl.innerHTML = html;
  }
  var SCHED_SAMPLE = [
    { grade: "1학년", subject: "국어", date: "2027-07-06", period: "1교시" },
    { grade: "1학년", subject: "수학", date: "2027-07-06", period: "2교시" },
    { grade: "1학년", subject: "과학", date: "2027-07-07", period: "2교시" },
    { grade: "2학년", subject: "과학", date: "2027-07-07", period: "3교시" },
    { grade: "3학년", subject: "과학", date: "2027-07-07", period: "4교시" }
  ];
  async function handleScheduleFiles(files) {
    var f = files && files[0]; if (!f) return;
    var ext = extOfName(f.name);
    try {
      if (ext === "hwp") { toast(OLD_HWP_MSG); return; }
      var res = null, ocr = false, ocrText = "";
      showOcrProg("sched", "시험일정표 읽는 중… 0%", 5);
      if (ext === "hwpx") {
        var buf = await f.arrayBuffer();
        var hdoc = await X.load(buf);
        res = A.parseScheduleFromDoc(hdoc, { year: scheduleCtxYear() });
      } else if (ext === "xlsx" || ext === "xls") {
        var xbuf = await f.arrayBuffer();
        var wb = XLSX.read(xbuf, { type: "array" });
        var rows2D = [];
        wb.SheetNames.forEach(function (sn) { var arr = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: "" }); rows2D = rows2D.concat(arr); });
        res = A.parseScheduleFromRows2D(rows2D, { year: scheduleCtxYear() });
      } else if (ext === "csv") {
        var cbuf = await f.arrayBuffer();
        res = A.parseScheduleFromCsvText(decodeCsv(cbuf), { year: scheduleCtxYear() });
      } else if (ext === "pdf" || ext === "jpg" || ext === "jpeg" || ext === "png") {
        var r = await DOC.readFile(f, function (st) { showOcrProg("sched", st.text, st.pct); }, { gridTable: true });
        res = A.parseScheduleFromDoc(r.doc, { year: scheduleCtxYear() });
        ocr = !!r.ocr; ocrText = r.draft ? DOC.draftText(r.draft.pages) : "";
      } else {
        hideOcrProg("sched");
        toast("시험일정표는 .hwpx · .xlsx · .csv · .pdf · .jpg/.png 파일을 지원합니다");
        return;
      }
      hideOcrProg("sched");
      var rows = (res && res.rows) || [];
      state.schedule = {
        fileName: f.name, rows: rows, ocr: ocr, ocrText: ocrText, parseError: null,
        periodInferred: !!(res && res.periodInferred), periodConfirmed: false, firstPeriod: 1
      };
      renderSchedule();
      scheduleRowsChanged();
      if (rows.length) toast("시험일정표 " + rows.length + "행을 읽었습니다 — 4종 세트와 대조합니다" + (ocr ? " · 사진이므로 오타를 확인해 주세요" : ""));
      else toast("시험일정표에서 학년·과목·시행일·교시 행을 찾지 못했습니다 — 표에서 직접 추가하거나 고쳐 주세요");
    } catch (err) {
      hideOcrProg("sched");
      state.schedule = { fileName: f.name, rows: [], ocr: false, ocrText: "", parseError: err.message, periodInferred: false, periodConfirmed: false, firstPeriod: 1 };
      renderSchedule(); scheduleRowsChanged();
      toast("시험일정표를 읽지 못했습니다: " + err.message);
    }
  }
  function bindScheduleEvents() {
    bindDropzone($("schedDrop"), $("schedInput"), handleScheduleFiles);
    $("schedSampleBtn").addEventListener("click", function () {
      applyExamTarget("2027", "1학기", "기말고사");
      state.schedule = { fileName: "예시 시험일정(2027학년도 1학기 기말고사)", rows: SCHED_SAMPLE.map(function (r) { return { grade: r.grade, subject: r.subject, date: r.date, period: r.period }; }), ocr: false, ocrText: "", parseError: null, periodInferred: false, periodConfirmed: false, firstPeriod: 1 };
      renderSchedule(); scheduleRowsChanged();
      toast("예시 시험일정 5행을 불러왔습니다 — 검토 기준도 2027학년도 1학기 기말고사로 맞췄습니다");
    });
    $("schedAddRow").addEventListener("click", function () {
      if (!state.schedule) state.schedule = { fileName: "", rows: [], ocr: false, ocrText: "", parseError: null, periodInferred: false, periodConfirmed: false, firstPeriod: 1 };
      state.schedule.rows.push({ grade: "", subject: "", date: "", period: "" });
      renderSchedule(); scheduleRowsChanged();
    });
    $("schedClear").addEventListener("click", function () {
      state.schedule = null; renderSchedule(); scheduleRowsChanged();
      toast("시험일정표를 비웠습니다 — 4종 세트 내부 대조만 합니다");
    });
    $("schedTable").addEventListener("input", function (e) {
      var inp = e.target.closest("input[data-field]"); if (!inp || !state.schedule) return;
      var i = Number(inp.dataset.row), fld = inp.dataset.field;
      if (!state.schedule.rows[i]) return;
      state.schedule.rows[i][fld] = inp.value.trim();
      scheduleRowsChanged();
    });
    $("schedTable").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sched-del]"); if (!b || !state.schedule) return;
      state.schedule.rows.splice(Number(b.dataset.schedDel), 1);
      renderSchedule(); scheduleRowsChanged();
    });
    $("schedOcrRedo").addEventListener("click", function () {
      if (!state.schedule) return;
      var text = $("schedOcrText").value;
      var res = A.parseScheduleFromText(text, { year: scheduleCtxYear() });
      state.schedule.rows = res.rows || []; state.schedule.ocrText = text; state.schedule.parseError = null;
      state.schedule.periodInferred = !!res.periodInferred; state.schedule.periodConfirmed = false; state.schedule.firstPeriod = 1;
      renderSchedule(); scheduleRowsChanged();
      toast("고친 글자로 시험일정표 " + state.schedule.rows.length + "행을 다시 읽었습니다");
    });
    /* 교시 머리글이 잘린 사진 — 교시 번호를 한 칸씩 당기거나 밀어 확인 */
    function shiftSchedulePeriods(delta) {
      if (!state.schedule) return;
      var fp = state.schedule.firstPeriod || 1;
      var nf = Math.max(1, Math.min(8, fp + delta));
      if (nf === fp) return;
      state.schedule.firstPeriod = nf;
      (state.schedule.rows || []).forEach(function (r) {
        var m = String(r.period || "").match(/^(\d+)교시$/); if (!m) return;
        var n = Math.max(1, Math.min(9, parseInt(m[1], 10) + delta));
        r.period = n + "교시";
      });
      renderSchedule(); scheduleRowsChanged();
      toast("교시를 한 칸 " + (delta > 0 ? "밀었습니다" : "당겼습니다") + " — 왼쪽 첫 칸 = " + nf + "교시");
    }
    $("schedShiftPrev").addEventListener("click", function () { shiftSchedulePeriods(-1); });
    $("schedShiftNext").addEventListener("click", function () { shiftSchedulePeriods(1); });
    $("schedPeriodOk").addEventListener("click", function () {
      if (!state.schedule) return;
      state.schedule.periodConfirmed = true;
      renderSchedule();
      toast("교시 번호 추정을 확인했습니다");
    });
  }

  /* ── 평가계획 직접 확인·수정 ── */
  function initPlanSubjectSelect() {
    $("pmSubject").innerHTML = '<option value="">과목 미상</option>' + E.SUBJECTS.map(function (s) { return '<option value="' + esc(s.id) + '">' + esc(s.id) + "</option>"; }).join("");
  }
  function updatePlanManualHint(subjId) {
    var s = E.getSubject(subjId || "");
    $("pmSpecialLabel").textContent = s.special ? s.special.inputLabel : "과목 특례 비중(해당 없음)";
  }
  function fillPlanManual(r) {
    var p = r.plan || {}, d = r.detail || {};
    $("pmYear").value = p.year || ""; $("pmSemester").value = p.semester || ""; $("pmGrade").value = p.grade || ""; $("pmSubject").value = p.subject || "";
    $("pmExam").value = numStr(p.examTotal); $("pmPerf").value = numStr(p.perfTotal); $("pmExamCount").value = numStr(p.examCount);
    $("pmEssay").value = numStr(p.essay); $("pmSpecial").value = numStr(p.specialOverride);
    $("pmAreas").value = (p.perfAreas || []).map(function (a) { return a.name + (isFinite(a.weight) ? ":" + trimN(a.weight) : ""); }).join(", ");
    $("pmPlanCodes").value = (p.codesPerf || []).map(function (c) { return "[" + c + "]"; }).join(", ");
    $("pmDetailCodes").value = (d.codes || []).map(function (c) { return "[" + c + "]"; }).join(", ");
    $("pmStepsDecl").value = (d.projects || []).map(function (x) { return isFinite(x.declaredSteps) ? x.declaredSteps : ""; }).join(", ");
    $("pmStepsRub").value = (d.projects || []).map(function (x) { return isFinite(x.rubricSteps) ? x.rubricSteps : ""; }).join(", ");
    $("pmPoints").value = (d.projects || []).map(function (x) { return isFinite(x.stepMaxSum) ? trimN(x.stepMaxSum) : ""; }).join(", ");
    $("pmDefStated").value = numStr(d.statedDefault);
    $("pmDefRubric").value = (d.projects && d.projects.length && isFinite(d.projects[0].defaultMin)) ? numStr(d.projects[0].defaultMin) : "";
    updatePlanManualHint(p.subject || "");
  }
  function planManualApply() {
    var r = findPair(state.planSel); if (!r || !r.autoPlan) return;
    var p = cloneObj(r.autoPlan);
    p.year = $("pmYear").value; p.semester = $("pmSemester").value; p.grade = $("pmGrade").value; p.subject = $("pmSubject").value;
    p.examTotal = numOrNaN($("pmExam").value); p.perfTotal = numOrNaN($("pmPerf").value);
    var ec = numOrNaN($("pmExamCount").value); if (isFinite(ec)) p.examCount = ec;
    p.essay = numOrNaN($("pmEssay").value);
    p.specialOverride = numOrNaN($("pmSpecial").value);
    var areasTxt = $("pmAreas").value.trim();
    if (areasTxt) {
      p.perfAreas = splitList(areasTxt).map(function (t) {
        var i = t.lastIndexOf(":"); var nm = i > 0 ? t.slice(0, i).trim() : t.trim(); var w = i > 0 ? parseFloat(t.slice(i + 1)) : NaN;
        return { name: nm, cat: "perf", weight: isFinite(w) ? w : NaN, method: "", points: NaN, when: "", count: "", codes: [], unit: "" };
      });
    }
    p.codesPerf = splitList($("pmPlanCodes").value).map(stripBrackets);
    if (isFinite(p.examTotal) || isFinite(p.perfTotal)) p.hasWeights = true;
    if (isFinite(p.examTotal) && isFinite(p.perfTotal)) p.totalWeight = p.examTotal + p.perfTotal;

    var d = r.autoDetail ? cloneObj(r.autoDetail) : null;
    if (d) {
      d.year = p.year; d.semester = p.semester; d.grade = p.grade; d.subject = p.subject;
      d.codes = splitList($("pmDetailCodes").value).map(stripBrackets);
      var decl = parseNumList($("pmStepsDecl").value), rub = parseNumList($("pmStepsRub").value), ptsL = parseNumList($("pmPoints").value);
      if (decl.length || rub.length || ptsL.length) {
        var n = Math.max(decl.length, rub.length, ptsL.length, (d.projects || []).length);
        var used = splitList($("pmAreas").value);
        var projs = [];
        for (var i = 0; i < n; i++) {
          var old = (d.projects || [])[i] || {};
          var nm = old.name || (used[i] ? used[i].split(":")[0] : ("영역 " + (i + 1)));
          var dd = decl[i] != null ? decl[i] : NaN, rb = rub[i] != null ? rub[i] : NaN, ps = ptsL[i] != null ? ptsL[i] : NaN;
          projs.push({
            name: nm, ratio: old.ratio != null ? old.ratio : NaN, declaredSteps: dd, taskSteps: isFinite(dd) ? range1(dd) : (old.taskSteps || []),
            rubricSteps: isFinite(rb) ? rb : old.rubricSteps, hasRubric: true,
            stepMaxSum: isFinite(ps) ? ps : old.stepMaxSum, defaultMin: isFinite(old.defaultMin) ? old.defaultMin : NaN,
            elemMaxOk: true, hasPoints: isFinite(ps) ? true : !!old.hasPoints, steps: old.steps || []
          });
        }
        d.projects = projs;
      }
      var ds = numOrNaN($("pmDefStated").value); if (isFinite(ds)) d.statedDefault = ds;
      var dr = numOrNaN($("pmDefRubric").value);
      if (isFinite(dr)) (d.projects || []).forEach(function (pr) { pr.defaultMin = dr; });
    }
    r.plan = p; r.detail = d; r.manual = true;
    recomputeOne(r);
    renderPlanMatrix(); renderPlanDetail(false); renderPlanSummary();
  }
  function restorePlanManual() {
    var r = findPair(state.planSel); if (!r) return;
    r.plan = r.autoPlan ? cloneObj(r.autoPlan) : null;
    r.detail = r.autoDetail ? cloneObj(r.autoDetail) : null;
    r.manual = false;
    recomputeOne(r);
    renderPlanAll(true);
    toast("자동 판독값으로 되돌렸습니다");
  }
  function planAllSummary() {
    var c = countByStatus(state.pairs);
    var lines = ["[평가계획·수행평가 세부계획 교차검증 요약] 기준 " + targetLabel() + " · " + state.pairs.length + "쌍 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check];
    state.pairs.forEach(function (r, i) {
      var stat = r.status === "pass" ? "통과" : r.status === "fail" ? "주의" : "확인 필요";
      lines.push((i + 1) + ") " + (r.grade || "학년 미상") + " " + (r.subject || "과목 미상") + " — " + stat + " (" + r.summary + ")");
    });
    if (c.fail) lines.push("※ 주의 항목이 있는 과목은 행을 눌러 '교사 안내 문구 복사'로 담당 교사에게 보낼 문구를 확인하세요.");
    lines.push("※ 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    return lines.join("\n");
  }
  function bindPlanEvents() {
    bindDropzone($("planDrop"), $("planInput"), handlePlanFiles);
    $("planSampleBtn").addEventListener("click", function () {
      setTarget("2027", "1학기");
      $("planSampleBtn").disabled = true;
      handlePlanFilesByName(PLAN_SAMPLES).then(function(){ $("planSampleBtn").disabled = false; });
    });
    $("planClear").addEventListener("click", function () { state.planFiles = []; state.planSel = null; rebuildPairs(); renderPlanAll(true); toast("평가계획 목록을 비웠습니다"); });
    $("planMatrix").addEventListener("click", function (e) {
      var del = e.target.closest("[data-del]");
      if (del) {
        var key = del.dataset.del; var r = findPair(key);
        var names = [r && r.plan && r.plan.fileName, r && r.detail && r.detail.fileName].filter(Boolean);
        state.planFiles = state.planFiles.filter(function (f) { return names.indexOf(f.name) < 0; });
        rebuildPairs(); renderPlanAll(true); return;
      }
      var row = e.target.closest(".mrow[data-key]"); if (!row) return;
      state.planSel = row.dataset.key; renderPlanAll(true);
    });
    $("planMatrix").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var row = e.target.closest(".mrow[data-key]"); if (!row) return;
      e.preventDefault(); state.planSel = row.dataset.key; renderPlanAll(true);
    });
    $("btnPlanCopy").addEventListener("click", function () {
      var r = findPair(state.planSel); if (!r) return;
      copyText(A.planGuide(r), r.failed.length ? "수정이 필요한 항목 " + r.failed.length + "건 안내 문구를 복사했습니다" : r.status === "pass" ? "전체 통과 안내 문구를 복사했습니다" : "확인 필요 항목 안내 문구를 복사했습니다");
    });
    $("planCopyAll").addEventListener("click", function () {
      if (!state.pairs.length) return;
      copyText(planAllSummary(), "전체 요약을 복사했습니다 — 메신저에 붙여넣으세요");
    });
    $("planChecks").addEventListener("click", function (e) {
      var b = e.target.closest("[data-copy]"); if (!b) return;
      var r = findPair(b.dataset.doc); if (!r) return;
      var c = null; r.checks.forEach(function (x) { if (x.id === b.dataset.copy) c = x; });
      if (!c) return;
      var title = (r.grade || "학년 미상") + " " + (r.subject || "과목 미상") + " (" + (r.year || "?") + "학년도 " + (r.semester || "?") + ")";
      copyText("[평가계획·세부계획 교차검증 교정 안내] " + title + " · " + c.label + "\n" + (c.guide || c.detail) + (c.locations && c.locations.length ? "\n" + locCopyText(c) : "") + (c.source ? "\n근거: " + c.source : ""), "이 항목 안내 문구를 복사했습니다 — 메신저에 붙여넣으세요");
    });
    $("planSummaryCopy").addEventListener("click", function () {
      var rows = A.buildSummaryRows(state.pairs); if (!rows.length) return;
      copyText(A.summaryTableText(rows), "총괄표를 복사했습니다 — 엑셀·한글에 붙여넣으세요");
    });
    $("planSummaryCsv").addEventListener("click", function () {
      var rows = A.buildSummaryRows(state.pairs); if (!rows.length) return;
      var csv = A.summaryCsv(rows);
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = state.target.year + "학년도_" + state.target.semester + "_지필평가_및_수행평가_계획_총괄표.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      toast("총괄표 CSV를 저장했습니다 — 엑셀에서 열어 편집할 수 있습니다");
    });
    $("btnPlanManual").addEventListener("click", function () {
      var r = findPair(state.planSel); if (!r) return;
      var open = $("planManual").hidden;
      $("planManual").hidden = !open;
      $("btnPlanManual").setAttribute("aria-expanded", open ? "true" : "false");
      $("btnPlanManual").textContent = open ? "값 직접 확인·수정 닫기" : "값 직접 확인·수정";
      if (open) fillPlanManual(r);
    });
    ["pmYear", "pmSemester", "pmGrade", "pmSubject", "pmExam", "pmPerf", "pmExamCount", "pmEssay", "pmSpecial", "pmAreas", "pmPlanCodes", "pmDetailCodes", "pmStepsDecl", "pmStepsRub", "pmPoints", "pmDefStated", "pmDefRubric"].forEach(function (id) {
      $(id).addEventListener("input", function () { if (id === "pmSubject") updatePlanManualHint($("pmSubject").value); planManualApply(); });
      $(id).addEventListener("change", function () { if (id === "pmSubject") updatePlanManualHint($("pmSubject").value); planManualApply(); });
    });
    $("btnPlanRestore").addEventListener("click", restorePlanManual);
  }

  /* ══════════════ ② 고사 원안 4종 세트 검토 ══════════════ */
  async function handleExamFiles(files) {
    if (!files.length) return;
    var added = 0, hwpSkipped = false, failed = [], unknown = [], badType = [], ocrAdded = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var ext = extOfName(f.name);
      if (ext === "hwp") { hwpSkipped = true; continue; }
      if (["hwpx", "pdf", "jpg", "jpeg", "png"].indexOf(ext) < 0) { badType.push(f.name); continue; }
      try {
        var r = await DOC.readFile(f, function (st) { showOcrProg("exam", st.text, st.pct); });
        hideOcrProg("exam");
        var doc = r.doc;
        var parsed = A.parseExamDoc(doc, f.name);
        parsed.source = r.source; parsed.ocr = !!r.ocr;
        state.examDocs = state.examDocs.filter(function (x) { return x.fileName !== f.name; });
        state.examOcr = state.examOcr.filter(function (d) { return d.name !== f.name; });
        var rec = { id: ++state.examSeq, fileName: f.name, kind: parsed.kind, parsed: parsed, doc: doc, source: r.source, ocr: !!r.ocr, draftId: null };
        if (r.ocr && r.draft) {
          var did = ++state.ocrSeq;
          state.examOcr.push({ id: did, name: f.name, pages: r.draft.pages, kind: r.source === "ocr" ? "image" : "pdf" });
          rec.draftId = did; ocrAdded++;
        }
        if (parsed.kind === "unknown") { unknown.push(f.name); continue; }
        state.examDocs.push(rec);
        added++;
      } catch (e) { hideOcrProg("exam"); failed.push(f.name + (e && e.message ? " — " + e.message : "")); }
    }
    renderOcrCard("exam");
    if (hwpSkipped) toast(OLD_HWP_MSG);
    else if (badType.length && !added && !unknown.length) toast("지원하지 않는 형식: " + badType[0] + " — .hwpx · .pdf · .jpg/.png");
    else if (failed.length && !added && !unknown.length) toast("파일을 읽지 못했습니다: " + failed[0]);
    else if (unknown.length && !added) toast("고사 원안 4종으로 인식하지 못했습니다" + (ocrAdded ? " — 아래에서 글자를 고쳐 다시 분석해 보세요: " + unknown[0] : ": " + unknown[0]));
    if (added) {
      rebuildExamSets();
      renderExamAll(true);
      var c = countByStatus(state.examSets.map(function (s) { return s.res; }));
      toast(added + "개 분석 완료 — " + state.examSets.length + "세트 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check + (ocrAdded ? " · 사진 " + ocrAdded + "장은 오타 확인 필요" : ""));
    }
  }
  async function handleExamFilesByName(arr) {
    var files = arr.map(function (o) { return { name: o.name, arrayBuffer: function () { return fetch(o.url).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); }); } }; });
    await handleExamFiles(files);
  }
  function examOpts() { return { target: state.examTarget, schedule: state.schedule }; }
  function rebuildExamSets() {
    var groups = A.groupExamSets(state.examDocs.map(function (d) { return d.parsed; }));
    state.examSets = groups.map(function (g) {
      var prev = findExamSet(g.key);
      var set = A.buildExamSet({ key: g.key, files: g.files });
      if (prev && prev.override) set.override = prev.override;
      var res = A.examSetResult(set, examOpts());
      return { key: g.key, files: g.files, override: set.override || null, res: res };
    });
    if (!state.examSets.some(function (s) { return s.key === state.examSel; })) state.examSel = state.examSets.length ? state.examSets[0].key : null;
  }
  function findExamSet(key) { for (var i = 0; i < state.examSets.length; i++) if (state.examSets[i].key === key) return state.examSets[i]; return null; }
  function recomputeExamSet(s) {
    var set = A.buildExamSet({ key: s.key, files: s.files });
    set.override = s.override || null;
    s.res = A.examSetResult(set, examOpts());
  }
  var EXAM_KIND_NAMES = { paper: "시험지", spec: "문항정보표", rubric: "채점기준표", answer: "답안지" };
  function examSetTitleOf(s) {
    var res = s.res;
    if (res && res.title && /\?/.test(res.title)) return s.files.map(function (f) { return f.fileName; }).join(" · ");
    return res.title || s.key;
  }
  function examSetFilesBadges(s) {
    var have = {}; s.files.forEach(function (f) { have[f.kind] = 1; });
    return ["paper", "spec", "rubric", "answer"].map(function (k) {
      return '<span class="dbadge ' + (have[k] ? "ok" : "bad") + '">' + EXAM_KIND_NAMES[k] + (have[k] ? " ✓" : " –") + "</span>";
    }).join("");
  }
  function renderExamMatrix() {
    var sets = state.examSets;
    renderChips($("examChips"), sets.map(function (s) { return s.res; }), "세트");
    $("examMatrixCard").hidden = sets.length === 0;
    if (!sets.length) { $("examMatrix").innerHTML = ""; return; }
    $("examMatrixCnt").textContent = "· " + sets.length + "세트";
    var html = '<div class="mrow mrow--exam mrow--head" role="row"><span>세트 (학년도·학년·학기·고사·과목)</span><span>4종 구비</span><span>걸린 항목 요약</span><span>결과</span><span></span></div>';
    sets.forEach(function (s) {
      var res = s.res;
      html += '<div class="mrow mrow--exam' + (s.key === state.examSel ? " is-sel" : "") + '" role="row" data-key="' + esc(s.key) + '" tabindex="0">' +
        '<span class="mc mc-file"><span class="file-ico">한</span><span class="fname">' + esc(examSetTitleOf(s)) + "</span></span>" +
        '<span class="mc mc-docs" data-label="4종 구비">' + examSetFilesBadges(s) + "</span>" +
        '<span class="mc mc-sum" data-label="걸린 항목">' + esc(res.summary) + "</span>" +
        '<span class="mc mc-stat" data-label="결과">' + statusBadge(res.status) + "</span>" +
        '<span class="mc mc-del"><button class="rowdel" type="button" data-del="' + esc(s.key) + '" aria-label="이 세트 빼기">✕</button></span>' +
        "</div>";
    });
    $("examMatrix").innerHTML = html;
  }
  function examMetaChips(res) {
    var h = res.header || {}, chips = [];
    if (res.title) chips.push(esc(res.title));
    var srcFiles = (res.set && res.set.files) || [];
    if (srcFiles.some(function (f) { return f.ocr; })) chips.push("<b>사진 OCR</b>로 읽음 — 오타 확인");
    else if (srcFiles.some(function (f) { return f.source === "pdf"; })) chips.push("PDF에서 읽음");
    if (h.subjectCode) chips.push("과목코드 <b>" + esc(h.subjectCode) + "</b>" + (A.EXAM_SUBJECT_CODES[h.subject] ? " (기준 " + A.EXAM_SUBJECT_CODES[h.subject] + ")" : ""));
    if (h.dateRaw || h.date) chips.push("시행일 <b>" + esc(h.date || h.dateRaw) + "</b>" + (h.period ? " " + esc(h.period) : ""));
    if (res.sum) chips.push("총점 <b>" + trimN(res.sum) + "점</b> · 문항 <b>" + res.items.length + "개</b>");
    else if (res.set && res.set.paper) {
      var pqs = res.set.paper.questions || [], pb = res.set.paper.header || {};
      var psum = pqs.reduce(function (a, q) { return a + (isFinite(q.points) ? q.points : 0); }, 0);
      if (pqs.length) chips.push("시험지 <b>" + pqs.length + "문항 " + trimN(psum) + "점</b>" + (isFinite(pb.declaredTotal) && Math.abs(pb.declaredTotal - psum) > 0.01 ? " (표기 " + pb.declaredTotal + "점·" + (pb.declaredCount || "?") + "문항)" : ""));
    }
    var d = res.diff || {};
    if (isFinite(d.easy) || isFinite(d.normal) || isFinite(d.hard)) chips.push("난이도 <b>" + (isFinite(d.easy) ? trimN(d.easy) : "–") + " : " + (isFinite(d.normal) ? trimN(d.normal) : "–") + " : " + (isFinite(d.hard) ? trimN(d.hard) : "–") + "</b>%");
    if (h.pageMarks && h.pageMarks.length) chips.push("쪽수 <b>" + esc(h.pageMarks.join(", ")) + "</b>");
    if (!chips.length) return '<span class="mchip mchip--none">자동으로 읽은 값이 없습니다 — 값 직접 확인·수정에서 넣어 주세요</span>';
    return chips.map(function (c) { return '<span class="mchip">' + c + "</span>"; }).join("");
  }
  function renderExamPointTable(res) {
    var rows = res.byPoint || [];
    if (!rows.length) { $("examPointTable").innerHTML = '<span class="mchip mchip--none">문항정보표를 찾지 못해 배점별 난이도 표가 없습니다</span>'; return; }
    var html = '<div class="pt-row pt-row--head"><span>배점</span><span>쉬움</span><span>보통</span><span>어려움</span></div>';
    rows.forEach(function (r) {
      html += '<div class="pt-row"><span class="pt-p">' + trimN(r.p) + '점</span><span class="' + (r.e ? "" : "dim") + '">' + r.e + '</span><span class="' + (r.n ? "" : "dim") + '">' + r.n + '</span><span class="' + (r.h ? "" : "dim") + '">' + r.h + "</span></div>";
    });
    $("examPointTable").innerHTML = html;
  }
  function renderExamDetail(refillManual) {
    var s = findExamSet(state.examSel);
    if (!s) { $("examDetail").hidden = true; return; }
    $("examDetail").hidden = false;
    var res = s.res;
    $("examDetailTitle").textContent = examSetTitleOf(s);
    $("examDetailSub").textContent = (s.files || []).map(function (f) { return f.fileName; }).join(" · ") + (s.override ? " · 직접 수정값 적용 중" : "");
    setBadge($("examDetailBadge"), res);
    $("examMetaStrip").innerHTML = examMetaChips(res);
    renderExamPointTable(res);
    $("examChecks").innerHTML = res.checks.map(function (c) { return checkHTML(c, s.key); }).join("");
    if (!$("examManual").hidden && refillManual) fillExamManual(s);
  }
  function renderExamAll(refillManual) {
    renderExamMatrix();
    renderExamDetail(refillManual !== false);
  }
  function buildXmItems(points) {
    var html = '<div class="item-head"><span>배점</span><span>쉬움</span><span>보통</span><span>어려움</span></div>';
    points.forEach(function (p) {
      html += '<div class="item-row" data-p="' + p + '"><span class="ip">' + p + '점</span>' +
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
  function diffFromByPoint(rows) {
    var s = 0, e = 0, n = 0, h = 0;
    rows.forEach(function (r) { s += r.p * (r.e + r.n + r.h); e += r.p * r.e; n += r.p * r.n; h += r.p * r.h; });
    if (!s) return { easy: NaN, normal: NaN, hard: NaN };
    return { easy: Math.round(e / s * 1000) / 10, normal: Math.round(n / s * 1000) / 10, hard: Math.round(h / s * 1000) / 10 };
  }
  function fillExamManual(s) {
    var res = s.res, ov = s.override;
    $("xmEasy").value = ov && ov.diff ? numStr(ov.diff.easy) : numStr(res.diff && res.diff.easy);
    $("xmNormal").value = ov && ov.diff ? numStr(ov.diff.normal) : numStr(res.diff && res.diff.normal);
    $("xmHard").value = ov && ov.diff ? numStr(ov.diff.hard) : numStr(res.diff && res.diff.hard);
    var pts = [2, 3, 4, 5];
    (res.byPoint || []).forEach(function (r) { if (pts.indexOf(r.p) < 0) pts.push(r.p); });
    pts.sort(function (a, b) { return a - b; });
    buildXmItems(pts);
    var map = {}; (res.byPoint || []).forEach(function (r) { map[r.p] = r; });
    pts.forEach(function (pt) {
      var r = map[pt] || { e: 0, n: 0, h: 0 };
      var row = document.querySelector('#xmItems .item-row[data-p="' + pt + '"]');
      row.querySelector('[data-lvl="e"]').value = r.e || 0;
      row.querySelector('[data-lvl="n"]').value = r.n || 0;
      row.querySelector('[data-lvl="h"]').value = r.h || 0;
    });
  }
  function examManualApply() {
    var s = findExamSet(state.examSel); if (!s) return;
    var items = readXmItems();
    var diff = { easy: numOrNaN($("xmEasy").value), normal: numOrNaN($("xmNormal").value), hard: numOrNaN($("xmHard").value) };
    if (!isFinite(diff.easy) || !isFinite(diff.normal) || !isFinite(diff.hard)) diff = diffFromByPoint(items);
    s.override = { diff: diff, byPoint: items };
    recomputeExamSet(s);
    renderExamMatrix(); renderExamDetail(false);
  }
  function restoreExamManual() {
    var s = findExamSet(state.examSel); if (!s) return;
    s.override = null;
    recomputeExamSet(s);
    renderExamAll(true);
    toast("자동 판독값으로 되돌렸습니다");
  }
  function examAllSummary() {
    var c = countByStatus(state.examSets.map(function (s) { return s.res; }));
    var lines = ["[고사 원안 4종 세트 검토 요약] " + state.examSets.length + "세트 · 통과 " + c.pass + " · 주의 " + c.fail + " · 확인 필요 " + c.check];
    state.examSets.forEach(function (s, i) {
      var res = s.res;
      var stat = res.status === "pass" ? "통과" : res.status === "fail" ? "주의" : "확인 필요";
      lines.push((i + 1) + ") " + examSetTitleOf(s) + " — " + stat + " (" + res.summary + ")");
    });
    if (c.fail) lines.push("※ 주의 세트는 행을 눌러 '교사 안내 문구 복사'로 출제 교사에게 보낼 문구를 확인하세요.");
    lines.push("※ 브라우저에서 자동으로 만든 초안입니다. 제출 전 한 번 더 확인해 주세요.");
    return lines.join("\n");
  }
  function bindExamEvents() {
    bindDropzone($("examDrop"), $("examInput"), handleExamFiles);
    $("examSampleBtn").addEventListener("click", function () { applyExamTarget("2027", "1학기", "기말고사"); $("examSampleBtn").disabled = true; handleExamFilesByName(EXAM_SAMPLES).then(function(){ $("examSampleBtn").disabled = false; }); });
    $("examClear").addEventListener("click", function () { state.examDocs = []; state.examSets = []; state.examSel = null; renderExamAll(true); toast("고사 원안 목록을 비웠습니다"); });
    $("examMatrix").addEventListener("click", function (e) {
      var del = e.target.closest("[data-del]");
      if (del) {
        var key = del.dataset.del; var s = findExamSet(key);
        var names = s ? s.files.map(function (f) { return f.fileName; }) : [];
        state.examDocs = state.examDocs.filter(function (d) { return names.indexOf(d.fileName) < 0; });
        rebuildExamSets(); renderExamAll(true); return;
      }
      var row = e.target.closest(".mrow[data-key]"); if (!row) return;
      state.examSel = row.dataset.key; renderExamAll(true);
    });
    $("examMatrix").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var row = e.target.closest(".mrow[data-key]"); if (!row) return;
      e.preventDefault(); state.examSel = row.dataset.key; renderExamAll(true);
    });
    $("btnExamCopy").addEventListener("click", function () {
      var s = findExamSet(state.examSel); if (!s) return;
      copyText(A.examGuide(s.res), s.res.failed.length ? "수정이 필요한 항목 " + s.res.failed.length + "건 안내 문구를 복사했습니다" : s.res.status === "pass" ? "전체 통과 안내 문구를 복사했습니다" : "확인 필요 항목 안내 문구를 복사했습니다");
    });
    $("examCopyAll").addEventListener("click", function () {
      if (!state.examSets.length) return;
      copyText(examAllSummary(), "전체 요약을 복사했습니다 — 메신저에 붙여넣으세요");
    });
    $("examChecks").addEventListener("click", function (e) {
      var b = e.target.closest("[data-copy]"); if (!b) return;
      var s = findExamSet(b.dataset.doc); if (!s) return;
      var c = null; s.res.checks.forEach(function (x) { if (x.id === b.dataset.copy) c = x; });
      if (!c) return;
      copyText("[고사 원안 검토 교정 안내] " + examSetTitleOf(s) + " · " + c.label + "\n" + (c.guide || c.detail) + (c.locations && c.locations.length ? "\n" + locCopyText(c) : "") + (c.source ? "\n근거: " + c.source : ""), "이 항목 안내 문구를 복사했습니다 — 메신저에 붙여넣으세요");
    });
    $("btnExamManual").addEventListener("click", function () {
      var s = findExamSet(state.examSel); if (!s) return;
      var open = $("examManual").hidden;
      $("examManual").hidden = !open;
      $("btnExamManual").setAttribute("aria-expanded", open ? "true" : "false");
      $("btnExamManual").textContent = open ? "값 직접 확인·수정 닫기" : "값 직접 확인·수정";
      if (open) fillExamManual(s);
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
      return '<div class="band-row' + low + '"><span class="bl">' + bd.label + "</span>" +
        '<div class="btrack"><i style="width:' + w.toFixed(1) + '%"></i></div>' +
        '<span class="bn">' + bd.n + "명</span><span class=\"bp\">" + E.pct(bd.pct) + "</span></div>";
    }).join("");

    $("classes").innerHTML = st.classes.map(function (c) {
      var cls = c.dev > 0.05 ? "plus" : c.dev < -0.05 ? "minus" : "zero";
      if (c.cls === "반 미상") cls = "zero";
      return '<div class="ctile ' + cls + '"><span class="cc">' + esc(c.cls) + '</span><span class="cm">' + E.fmt(c.mean) + '</span><span class="cd">' + E.signed(c.dev) + "</span></div>";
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

  /* ───────── 시작 ───────── */
  var PLAN_SAMPLES = [
    { name: "예시_2027_1학기_2학년_과학_교수학습_및_평가계획.hwpx", url: "samples/sample_plan_2grade.hwpx" },
    { name: "예시_2027_1학기_2학년_과학_수행평가_세부계획.hwpx", url: "samples/sample_detail_2grade.hwpx" }
  ];
  var EXAM_SAMPLES = [
    { name: "예시_2027학년도_1학년_1학기_기말고사_과학_시험지.hwpx", url: "samples/exam_paper.hwpx" },
    { name: "예시_2027학년도_1학년_1학기_기말고사_과학_이원목적분류표.hwpx", url: "samples/exam_spec.hwpx" },
    { name: "예시_2027학년도_1학년_1학기_기말고사_과학_채점기준표.hwpx", url: "samples/exam_rubric.hwpx" },
    { name: "예시_2027학년도_1학년_1학기_기말고사_과학_서답형답안지.hwpx", url: "samples/exam_answer.hwpx" }
  ];

  initPlanSubjectSelect();
  buildYearControls();
  setTarget(String(NOW_YEAR), "1학기");
  syncExamTargetUI();
  bindTarget();
  bindExamTarget();
  bindPlanEvents();
  bindExamEvents();
  bindScheduleEvents();
  bindOcrList("plan");
  bindOcrList("exam");
  renderSchedule();
  renderOcrCard("plan");
  renderOcrCard("exam");
  switchTab("plan");
  $("scoreInput").value = E.sampleText();
  renderStats();
  initTemplate();
  rebuildPairs(); renderPlanAll(true);
  rebuildExamSets(); renderExamAll(true);
})();
