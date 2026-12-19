/* 주례중학교 과정부 평가 도우미 — 화면 동작 (시안 A · 클린 학교 행정 보드)
 *  · 모든 계산·파일 처리는 이 브라우저 안에서만 합니다. 서버로 보내는 요청은 없습니다.
 *  · 올린 원본 .hwpx 양식만 이 브라우저 IndexedDB(localStorage 대체)에 저장하고 초기화로 지웁니다.
 */
(function () {
  "use strict";

  var E = window.ENGINE;
  var H = window.HWPXT;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function numFmt(v) { return String(Math.round(v * 100) / 100); }

  var state = {
    tab: "grade",
    stats: null,
    template: null,          // { name, parsed }
    meta: { exam: "2027학년도 1학기 기말고사", grade: "1학년", subject: "과학" },
    plan: {
      grade: "1학년", subject: "과학",
      specialValues: { "국어": 25, "영어": 10, "과학": 50 }
    },
    autoSent: { analysis: "", action: "", gap: "" },
    lastReview: null, lastPlan: null, lastSent: null
  };

  function dateLabel() {
    var d = new Date();
    return d.getFullYear() + ". " + (d.getMonth() + 1) + ". " + d.getDate() + ".";
  }
  function toast(msg) {
    var t = $("toast"); t.textContent = msg; t.classList.add("is-on");
    clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove("is-on"); }, 2800);
  }

  /* ───────── 탭 전환 ───────── */
  document.querySelectorAll(".tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.tab = btn.dataset.tab;
      document.querySelectorAll(".tab").forEach(function (b) {
        var on = b === btn; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", on ? "true" : "false");
      });
      $("panelGrade").hidden = state.tab !== "grade";
      $("panelPlan").hidden = state.tab !== "plan";
    });
  });

  /* ───────── 탭 ② 성적분석 · 교과협의록 ───────── */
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

  /* ───────── 원본 .hwpx 양식 (IndexedDB 로컬 저장) ───────── */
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
    if (/\.hwp$/i.test(file.name)) { toast("옛 .hwp는 한글에서 .hwpx로 저장한 뒤 올려 주세요"); return; }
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
    if (!state.stats) { toast("먼저 점수를 붙여넣어 주세요"); return; }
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

  /* ───────── 탭 ① 평가계획 · 원안 검토 ───────── */
  var ITEM_DEFAULTS = { 2: [5, 2, 0], 3: [3, 4, 0], 4: [1, 4, 1], 5: [0, 2, 3] };
  function initSubjectChips() {
    $("subjChips").innerHTML = E.SUBJECTS.map(function (s) {
      return '<button type="button" class="chip-btn' + (s.id === state.plan.subject ? " is-on" : "") + '" data-subj="' + esc(s.id) + '" aria-pressed="' + (s.id === state.plan.subject) + '">' + esc(s.id) + "</button>";
    }).join("");
  }
  function initItems() {
    var host = $("diffItems"), html = host.innerHTML;
    [2, 3, 4, 5].forEach(function (p) {
      var d = ITEM_DEFAULTS[p];
      html += '<div class="item-row" data-p="' + p + '"><span class="ip">' + p + '점</span>' +
        '<div class="inp"><input type="number" min="0" max="60" step="1" data-lvl="e" value="' + d[0] + '" aria-label="' + p + '점 쉬움 문항 수"></div>' +
        '<div class="inp"><input type="number" min="0" max="60" step="1" data-lvl="n" value="' + d[1] + '" aria-label="' + p + '점 보통 문항 수"></div>' +
        '<div class="inp"><input type="number" min="0" max="60" step="1" data-lvl="h" value="' + d[2] + '" aria-label="' + p + '점 어려움 문항 수"></div></div>';
    });
    host.innerHTML = html;
  }
  function readItems() {
    var rows = [];
    document.querySelectorAll("#diffItems .item-row").forEach(function (row) {
      rows.push({
        p: Number(row.dataset.p),
        e: Number(row.querySelector('[data-lvl="e"]').value) || 0,
        n: Number(row.querySelector('[data-lvl="n"]').value) || 0,
        h: Number(row.querySelector('[data-lvl="h"]').value) || 0
      });
    });
    return rows;
  }
  function readPlan() {
    return {
      grade: state.plan.grade, subject: state.plan.subject,
      exam: $("inpExam").value, perf: $("inpPerf").value, essay: $("inpEssay").value,
      codes: $("inpCodes").value, areas: $("inpAreas").value,
      dPlan: $("inpDefPlan").value, dRubric: $("inpDefRubric").value,
      special: $("inpSpecial").value,
      diff: { easy: $("inpDiffEasy").value, normal: $("inpDiffNormal").value, hard: $("inpDiffHard").value },
      items: readItems()
    };
  }

  function applySubjectUI() {
    var s = E.getSubject(state.plan.subject);
    $("essayHint").textContent = s.essay ? "기준 40% 이상 · 지필 만점 대비" : "교과협의회 결정 · 기준 없음";
    $("codeHint").textContent = "[" + (s.code ? s.code[0] : "9과") + "01-01] 형식";
    if (s.special) {
      $("specialField").hidden = false; $("specialNone").hidden = true;
      $("specialLabel").textContent = s.special.inputLabel;
      $("specialHint").textContent = "기준 " + (s.special.kind === "min" ? s.special.min + "% 이상" : s.special.max + "% 이내");
      var v = state.plan.specialValues[s.id];
      $("inpSpecial").value = (v == null ? "" : v);
      $("specialNote").textContent = s.special.rule + " (" + s.special.src + ")" + (s.special.note ? " · " + s.special.note : "");
    } else {
      $("specialField").hidden = true; $("specialNone").hidden = false;
      $("specialNone").innerHTML = "<b>" + esc(s.id) + "</b>은(는) 시행지침에 교과별 추가 비중 기준이 없습니다 — 공통 기준만 적용합니다." + (s.note ? " (" + esc(s.note) + ")" : "");
    }
    var card = E.subjectCard(s.id);
    $("criteriaTitle").textContent = card.title;
    $("criteriaList").innerHTML = card.lines.map(function (l) {
      return '<li class="' + (l.strong ? "strong" : l.soft ? "soft" : "") + '"><p>' + esc(l.text) + '</p><span>' + esc(l.src) + "</span></li>";
    }).join("");
  }

  function checkHTML(c) {
    var idx = state.lastReview.checks.indexOf(c);
    return '<div class="check ' + (c.ok ? "pass" : "fail") + '" data-check="' + esc(c.id) + '">' +
      '<div class="chk-top"><span class="chk-ico">' + (c.ok ? "✓" : "!") + '</span><span class="chk-label">' + esc(c.label) + "</span></div>" +
      '<div class="chk-val">' + esc(c.value) + "</div>" +
      '<div class="chk-detail">' + esc(c.detail) + "</div>" +
      (!c.ok ? '<div class="chk-guide">↳ ' + esc(c.short) + '</div><div class="chk-foot"><button class="btn btn--copy" type="button" data-copy="' + idx + '">이 항목 안내 복사</button></div>' : "") +
      '<div class="chk-src">근거: ' + esc(c.source || "") + "</div>" +
      "</div>";
  }

  function renderPlan() {
    var p = readPlan();
    var rv = E.reviewPlan(p);
    state.lastReview = rv; state.lastPlan = p;
    $("revTotal").textContent = rv.total + "항목";
    $("revBig").innerHTML = "<em>" + rv.passed + "</em> / " + rv.total + " 통과";
    var badge = $("revBadge");
    if (rv.failed.length) { badge.textContent = rv.failed.length + "건 수정 필요"; badge.className = "rev-badge bad"; }
    else { badge.textContent = "모두 통과 · 제출 가능"; badge.className = "rev-badge ok"; }
    var gp = rv.groups[0], ge = rv.groups[1];
    $("grpPlan").textContent = gp.passed + " / " + gp.total;
    $("grpExam").textContent = ge.passed + " / " + ge.total;
    $("checksPlan").innerHTML = gp.checks.map(checkHTML).join("");
    $("checksExam").innerHTML = ge.checks.map(checkHTML).join("");
  }

  $("segGrade").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.plan.grade = b.dataset.v;
    $("segGrade").querySelectorAll("button").forEach(function (x) { var on = x === b; x.classList.toggle("is-on", on); x.classList.toggle("acc", on); });
    renderPlan();
  });
  $("subjChips").addEventListener("click", function (e) {
    var b = e.target.closest("[data-subj]"); if (!b) return;
    var prev = state.plan.subject, next = b.dataset.subj;
    if (prev === next) return;
    var cur = E.getSubject(prev);
    if (cur.special) state.plan.specialValues[prev] = $("inpSpecial").value;
    state.plan.subject = next;
    $("subjChips").querySelectorAll(".chip-btn").forEach(function (x) { var on = x === b; x.classList.toggle("is-on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
    if ($("inpCodes").value.trim() === E.sampleCodes(prev)) $("inpCodes").value = E.sampleCodes(next);
    applySubjectUI();
    renderPlan();
    var s = E.getSubject(next);
    toast(next + "과 기준으로 전환 — " + (s.special ? s.special.short + " " + (s.special.kind === "min" ? s.special.min + "% 이상" : s.special.max + "% 이내") : "공통 기준 적용"));
  });
  ["inpExam", "inpPerf", "inpEssay", "inpCodes", "inpAreas", "inpDefPlan", "inpDefRubric", "inpSpecial", "inpDiffEasy", "inpDiffNormal", "inpDiffHard"].forEach(function (id) {
    $(id).addEventListener("input", function () { if (id === "inpSpecial") state.plan.specialValues[state.plan.subject] = $("inpSpecial").value; renderPlan(); });
  });
  $("diffItems").addEventListener("input", function (e) { if (e.target.matches("input")) renderPlan(); });
  $("btnRatioFromItems").addEventListener("click", function () {
    var r = E.ratioFromItems(readItems());
    if (!r) { toast("배점별 문항 수를 먼저 입력해 주세요"); return; }
    $("inpDiffEasy").value = r.easy; $("inpDiffNormal").value = r.normal; $("inpDiffHard").value = r.hard;
    renderPlan();
    toast("문항표의 배점 합으로 난이도 비율을 채웠습니다 (" + r.easy + " · " + r.normal + " · " + r.hard + "%)");
  });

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
  function onCopyClick(e) {
    var b = e.target.closest("[data-copy]"); if (!b) return;
    var c = state.lastReview.checks[Number(b.dataset.copy)];
    var head = "[평가계획·원안 검토 수정 안내] " + state.lastPlan.grade + " " + state.lastPlan.subject + " · " + c.label;
    copyText(head + "\n" + c.guide + (c.source ? "\n근거: " + c.source : ""), "안내 문구를 복사했습니다 — 메신저에 붙여넣으세요");
  }
  $("checksPlan").addEventListener("click", onCopyClick);
  $("checksExam").addEventListener("click", onCopyClick);
  $("btnCopyGuide").addEventListener("click", function () {
    copyText(E.guidanceText(state.lastPlan, state.lastReview), state.lastReview.failed.length ? "걸린 항목 " + state.lastReview.failed.length + "건 안내 문구를 복사했습니다" : "전체 통과 안내 문구를 복사했습니다");
  });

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

  initSubjectChips();
  initItems();
  $("scoreInput").value = E.sampleText();
  renderStats();
  applySubjectUI();
  renderPlan();
  initTemplate();
})();
