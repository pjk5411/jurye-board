/* 주례중학교 과정부 평가 도우미 — 학교 원본 .hwpx 틀 유지 치환 엔진
 *  · 브라우저 안에서만 JSZip으로 .hwpx를 열어 Contents/section0.xml의 글자(<hp:t>)만 바꿔 끼웁니다.
 *    표·글씨체(charPr)·문단 모양(paraPr)·결재란·여백·페이지 설정은 XML을 손대지 않아 그대로 남습니다.
 *  · 지원 1) {{플레이스홀더}} 치환 (표 셀·문단)
 *          2) 라벨 옆/아래 셀 채우기 (응시 인원 · 평균 · 표준편차 · 최고 · 최저 · 분석 · 지도 대책 · 학급별 편차 · 교과/학년/시험명…)
 *          3) 구간표(90점 이상~60점 미만) 행·열 채우기, 학급별 평균/편차 표 채우기
 *          4) 문단 라벨("3. 종합 분석") 아래 문단 채우기
 *  · 매칭이 한 곳도 없으면 matched=false를 돌려주고, 앱은 표준 양식(hwpx-doc)으로 안전하게 대체합니다.
 */
(function (global) {
  "use strict";

  var HP_NS = "http://www.hancom.co.kr/hwpml/2011/paragraph";

  /* ── 원본 양식 불러오기 ─────────────────────────────────── */
  async function load(arrayBuffer) {
    if (!global.JSZip) throw new Error("JSZip을 불러오지 못했습니다");
    var zip = await global.JSZip.loadAsync(arrayBuffer);
    var sectionPath = null, names = Object.keys(zip.files);
    if (zip.file("Contents/section0.xml")) sectionPath = "Contents/section0.xml";
    else {
      for (var i = 0; i < names.length; i++) {
        if (/^Contents\/section\d+\.xml$/.test(names[i])) { sectionPath = names[i]; break; }
      }
    }
    if (!sectionPath) throw new Error("한글 .hwpx 파일이 아닙니다 (Contents/section0.xml 없음)");
    var xml = await zip.file(sectionPath).async("string");
    return { zip: zip, names: names, sectionPath: sectionPath, xml: xml };
  }

  /* ── DOM 도우미 ─────────────────────────────────────────── */
  function parseDoc(xml) {
    var doc = new DOMParser().parseFromString(xml, "application/xml");
    if (!doc || !doc.documentElement) return null;
    if (doc.documentElement.nodeName === "parsererror" || doc.getElementsByTagName("parsererror").length) return null;
    return doc;
  }
  function kids(el, local) {
    var out = [];
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === local) out.push(n);
    return out;
  }
  function tEls(node) { return node.getElementsByTagNameNS(HP_NS, "t"); }
  function textOf(node) {
    var ts = tEls(node), s = "";
    for (var i = 0; i < ts.length; i++) s += (ts[i].textContent || "");
    return s;
  }
  function setText(node, text) {
    var ts = tEls(node);
    if (!ts.length) return false;
    ts[0].textContent = text;
    for (var i = 1; i < ts.length; i++) ts[i].textContent = "";
    return true;
  }
  function norm(s) { return String(s == null ? "" : s).replace(/[\s\u00a0:：·•・\-–—()\[\]{}<>〈〉_/\\.,~]/g, ""); }
  function normKey(s) { return String(s == null ? "" : s).replace(/[\s\u00a0_\-]/g, "").toLowerCase(); }
  function stripHead(s) { return String(s == null ? "" : s).replace(/^\s*(?:[0-9]{1,2}\s*[.)]|[가-하]\s*[.)]|[①-⑳]|[-•·▪△○□])\s*/, ""); }

  /* ── 표 모델 ────────────────────────────────────────────── */
  function tableInfo(tbl) {
    var trs = kids(tbl, "tr"), cells = [], grid = {};
    trs.forEach(function (tr, ri) {
      kids(tr, "tc").forEach(function (tc) {
        var addr = tc.getElementsByTagNameNS(HP_NS, "cellAddr")[0];
        var span = tc.getElementsByTagNameNS(HP_NS, "cellSpan")[0];
        var r = addr ? Number(addr.getAttribute("rowAddr")) : ri;
        var c = addr ? Number(addr.getAttribute("colAddr")) : 0;
        if (!isFinite(r)) r = ri; if (!isFinite(c)) c = 0;
        var rs = span ? Math.max(1, Number(span.getAttribute("rowSpan")) || 1) : 1;
        var cs = span ? Math.max(1, Number(span.getAttribute("colSpan")) || 1) : 1;
        var cell = { tc: tc, r: r, c: c, rs: rs, cs: cs, text: textOf(tc), tbl: tbl };
        cells.push(cell);
        for (var dr = 0; dr < rs; dr++) for (var dc = 0; dc < cs; dc++) grid[(r + dr) + "," + (c + dc)] = cell;
      });
    });
    return { tbl: tbl, cells: cells, grid: grid };
  }

  /* ── 라벨 사전 (값은 치환값 사전 V에서 가져옴) ───────────── */
  var LABEL_DEFS = [
    { key: "응시인원", aliases: ["응시인원", "응시인원수", "응시학생수", "수험인원", "응시자수", "총인원", "평가인원", "인원"] },
    { key: "평균", aliases: ["전체평균", "평균", "평균점수", "과목평균", "전체평균점수", "평균값"] },
    { key: "표준편차", aliases: ["표준편차", "표준편차값"] },
    { key: "최고", aliases: ["최고점", "최고", "최고점수", "최고득점"] },
    { key: "최저", aliases: ["최저점", "최저", "최저점수", "최저득점"] },
    { key: "최고최저", aliases: ["최고최저", "최고최저점수", "최고최저점"] },
    { key: "80점이상", aliases: ["80점이상", "80이상", "팔십점이상"] },
    { key: "60점미만", aliases: ["60점미만", "60미만", "60점이하", "육십점미만"] },
    { key: "분석", aliases: ["종합분석", "성적분석", "분석", "총평", "분석결과", "결과분석", "평가분석", "총괄분석"] },
    { key: "지도대책", aliases: ["지도대책", "지도방안", "대책", "향후지도대책", "지도계획"] },
    { key: "학급별편차", aliases: ["학급별편차", "학급간편차", "학급별편차분석", "학급별분석", "학급간격차"] },
    { key: "교과", aliases: ["교과", "과목", "교과명", "과목명"] },
    { key: "학년", aliases: ["학년"] },
    { key: "시험명", aliases: ["시험명", "고사명", "평가명", "고사", "시험"] },
    { key: "학년도", aliases: ["학년도", "연도"] },
    { key: "학교", aliases: ["학교명", "학교"] },
    { key: "작성일", aliases: ["작성일", "작성일자", "날짜", "협의일", "협의일자"] },
    { key: "작성자", aliases: ["작성자", "담당교사", "담당교원", "교사명", "협의자", "작성교사", "교과담당교사"] }
  ];
  var ALIAS_INDEX = {};
  LABEL_DEFS.forEach(function (d) { d.aliases.forEach(function (a) { ALIAS_INDEX[norm(a)] = d; }); });
  var LONG_TEXT_KEYS = { "분석": 1, "지도대책": 1, "학급별편차": 1 };

  /* ── 값 사전 정규화 ─────────────────────────────────────── */
  function buildV(V) {
    var out = {};
    Object.keys(V || {}).forEach(function (k) {
      if (k.indexOf("__") === 0) return;
      var nk = normKey(k);
      if (out[nk] == null && V[k] != null && V[k] !== "") out[nk] = String(V[k]);
    });
    return out;
  }
  function lookupPlaceholder(name, VN) {
    var k = normKey(name);
    if (VN[k] != null) return VN[k];
    var n = norm(name);
    var keys = Object.keys(VN);
    for (var i = 0; i < keys.length; i++) {
      var kk = keys[i];
      if (kk === n) return VN[kk];
    }
    return null;
  }

  /* ── 구간 라벨 판별 ─────────────────────────────────────── */
  function bandKeyOf(text) {
    var t = String(text == null ? "" : text).replace(/[\s\u00a0]/g, "");
    if (!t) return null;
    if (/미만|이하|↓/.test(t)) return /60/.test(t) ? "50" : null;
    var nums = (t.match(/\d+/g) || []).map(Number);
    if (!nums.length) return null;
    if (nums.length >= 2) {
      var a = nums[0], b = nums[1];
      if (a === 100 && b === 90) return "90";
      if (a === 90 && (b === 100 || b === 99)) return "90";
      if (a === 89 && b === 80) return "80";
      if (a === 80 && (b === 89 || b === 90)) return "80";
      if (a === 79 && b === 70) return "70";
      if (a === 70 && (b === 79 || b === 80)) return "70";
      if (a === 69 && b === 60) return "60";
      if (a === 60 && (b === 69 || b === 70)) return "60";
      return null;
    }
    /* 한 숫자만 있는 경우: '90점 이상'만 구간 머리글로 인정(80·70·60점 이상은 의미가 갈려 제외) */
    if (/이상|↑|초과/.test(t) && nums[0] >= 90) return "90";
    return null;
  }

  function roleOfHeader(txt) {
    var n = norm(txt);
    if (!n) return null;
    if (/비율|백분율|%/.test(n)) return "pct";
    if (/인원|학생수|인수|명/.test(n)) return "cnt";
    return null;
  }
  function pctNum(b) { return (Math.round(b.pct * 10) / 10).toFixed(1); }

  /* ── 구간표 채우기 ──────────────────────────────────────── */
  function fillBandTable(ti, st, used, res) {
    var bandCells = ti.cells.filter(function (c) { return bandKeyOf(c.text) != null && !used.has(c.tc); });
    if (!bandCells.length) return 0;
    var bands = {}; st.bands.forEach(function (b) { bands[b.key] = b; });
    var perRow = {};
    bandCells.forEach(function (c) { (perRow[c.r] = perRow[c.r] || []).push(c); });
    var filled = 0;
    function setCell(cell, value) {
      if (!cell || used.has(cell.tc)) return false;
      if (setText(cell.tc, value)) { cell.text = value; filled++; res.cells++; return true; }
      return false;
    }
    var rowKeys = Object.keys(perRow);
    var transposed = rowKeys.some(function (r) { return perRow[r].length >= 2; });

    if (!transposed) {
      /* 행 하나에 구간 라벨 1개: 오른쪽 칸들 중 머리글(인원/비율)에 맞춰 채움 */
      bandCells.forEach(function (bc) {
        var b = bands[bandKeyOf(bc.text)]; if (!b) return;
        var cellsInRow = ti.cells.filter(function (c) { return c.r === bc.r && c.c > bc.c; });
        var roles = cellsInRow.map(function (c) {
          var head = "";
          ti.cells.forEach(function (h) { if (h.c === c.c && h.r < bc.r) head += " " + h.text; });
          return { cell: c, role: roleOfHeader(head), head: head };
        }).filter(function (x) { return x.role; });
        if (roles.length) {
          roles.forEach(function (ro) {
            if (ro.role === "cnt") setCell(ro.cell, /명/.test(ro.head) ? String(b.n) : b.n + "명");
            else setCell(ro.cell, /%/.test(ro.head) ? pctNum(b) : pctNum(b) + "%");
          });
        } else {
          var empties = cellsInRow.filter(function (c) { return !used.has(c.tc) && qualifies(c.text); });
          if (empties[0]) setCell(empties[0], b.n + "명");
          if (empties[1]) setCell(empties[1], pctNum(b) + "%");
        }
      });
      /* 합계 행 */
      ti.cells.forEach(function (c) {
        if (used.has(c.tc) || !/^(합계|계|전체)$/.test(norm(c.text))) return;
        ti.cells.filter(function (x) { return x.r === c.r && x.c > c.c && !used.has(x.tc); }).forEach(function (x) {
          var head = "";
          ti.cells.forEach(function (h) { if (h.c === x.c && h.r < c.r) head += " " + h.text; });
          var role = roleOfHeader(head);
          if (role === "cnt") setCell(x, /명/.test(head) ? String(st.n) : st.n + "명");
          else if (role === "pct") setCell(x, /%/.test(head) ? "100.0" : "100.0%");
        });
      });
    } else {
      /* 구간이 열 머리글(가로 배치): 아래 행의 '인원'·'비율' 행을 채움 */
      rowKeys.forEach(function (r) {
        if (perRow[r].length < 2) return;
        perRow[r].forEach(function (bc) {
          var b = bands[bandKeyOf(bc.text)]; if (!b) return;
          ti.cells.filter(function (c) { return c.c === bc.c && c.r > bc.r; }).forEach(function (cc) {
            var rowLabel = "";
            ti.cells.forEach(function (h) { if (h.r === cc.r && h.c < bc.c) rowLabel += " " + h.text; });
            var role = roleOfHeader(rowLabel);
            if (role === "cnt") setCell(cc, /명/.test(rowLabel) ? String(b.n) : b.n + "명");
            else if (role === "pct") setCell(cc, /%/.test(rowLabel) ? pctNum(b) : pctNum(b) + "%");
          });
        });
      });
    }
    if (filled) { ti.cells.forEach(function (c) { used.add(c.tc); }); res.bands++; }
    return filled;
  }

  function qualifies(t) {
    t = String(t || "").trim();
    if (!t) return true;
    return t.length <= 60;
  }

  /* ── 학급별 평균·편차 표 채우기 ─────────────────────────── */
  var MEAN_LABELS = { "평균": 1, "학급평균": 1, "반평균": 1, "평균점수": 1, "학급별평균": 1 };
  var DEV_LABELS = { "편차": 1, "학급편차": 1, "평균대비": 1, "전체평균대비": 1, "편차점수": 1, "평균과의편차": 1, "학급별편차": 1 };
  var CLASS_HEAD = { "학급": 1, "구분": 1, "반": 1, "학급명": 1, "반명": 1 };
  function fillClassTable(ti, st, fmt, signed, used, res) {
    var classes = (st.classes || []).filter(function (c) { return /^\d+반$/.test(c.cls); });
    if (!classes.length) return 0;
    var byCls = {}; classes.forEach(function (c) { byCls[norm(c.cls)] = c; });
    var classRe = /^\d{1,2}반$/;
    var filled = 0;
    function setCell(cell, value) {
      if (!cell || used.has(cell.tc)) return false;
      if (setText(cell.tc, value)) { cell.text = value; filled++; res.cells++; return true; }
      return false;
    }
    var rowsMap = {};
    ti.cells.forEach(function (c) { (rowsMap[c.r] = rowsMap[c.r] || []).push(c); });
    Object.keys(rowsMap).forEach(function (r) { rowsMap[r].sort(function (a, b) { return a.c - b.c; }); });
    var rowIdx = Object.keys(rowsMap).map(Number).sort(function (a, b) { return a - b; });

    /* 배치 A: 학급이 열(가로) — "학급 | 1반 | 2반 …" 행 아래 "평균"·"편차" 행 */
    var headerRow = null, headerCells = [];
    rowIdx.forEach(function (r) {
      if (headerRow != null) return;
      var cc = rowsMap[r].filter(function (c) { return classRe.test(norm(c.text)); });
      if (cc.length >= 2) { headerRow = r; headerCells = cc; }
    });
    if (headerRow != null) {
      rowIdx.forEach(function (r) {
        if (r <= headerRow) return;
        var rc = rowsMap[r];
        var left = rc.filter(function (x) { return x.c < headerCells[0].c; });
        var lab = norm((left.length ? left[0] : rc[0]).text);
        var isMean = !!MEAN_LABELS[lab], isDev = !!DEV_LABELS[lab];
        if (!isMean && !isDev) return;
        headerCells.forEach(function (hc) {
          var cls = byCls[norm(hc.text)]; if (!cls) return;
          setCell(ti.grid[r + "," + hc.c], isMean ? fmt(cls.mean) : signed(cls.dev));
        });
      });
    }

    /* 배치 B: 학급이 행(세로) — 머리글 행에 "평균"·"편차" 열 */
    var headerB = null;
    rowIdx.forEach(function (r) {
      if (headerB) return;
      var rc = rowsMap[r];
      var meanC = null, devC = null, hasClassHead = rc.some(function (c) { return !!CLASS_HEAD[norm(c.text)]; });
      rc.forEach(function (c) {
        var n = norm(c.text);
        if (MEAN_LABELS[n] && meanC == null) meanC = c.c;
        if (DEV_LABELS[n] && devC == null) devC = c.c;
      });
      if (meanC != null && (devC != null || hasClassHead) && rc.length >= 2) headerB = { r: r, meanC: meanC, devC: devC };
    });
    if (headerB && (headerRow == null || headerB.r !== headerRow)) {
      rowIdx.forEach(function (r) {
        if (r <= headerB.r) return;
        var rc = rowsMap[r];
        var cc = rc.filter(function (c) { return classRe.test(norm(c.text)); })[0];
        if (!cc) return;
        var cls = byCls[norm(cc.text)]; if (!cls) return;
        if (ti.grid[r + "," + headerB.meanC]) setCell(ti.grid[r + "," + headerB.meanC], fmt(cls.mean));
        if (headerB.devC != null && ti.grid[r + "," + headerB.devC]) setCell(ti.grid[r + "," + headerB.devC], signed(cls.dev));
      });
    }
    if (filled) { ti.cells.forEach(function (c) { used.add(c.tc); }); res.classes++; }
    return filled;
  }

  /* ── 플레이스홀더 / 인라인 라벨 ─────────────────────────── */
  function fillPlaceholders(node, text, VN, res) {
    var re = /\{\{\s*([^{}]+?)\s*\}\}/g;
    var hit = false;
    var replaced = text.replace(re, function (m, name) {
      var v = lookupPlaceholder(name, VN);
      if (v == null) { res.unmatched.push(String(name).trim()); return m; }
      hit = true; res.placeholders++;
      return v;
    });
    if (hit) { setText(node, replaced); res.cells++; return true; }
    return false;
  }

  function inlineReplace(text, aliasNorm, value) {
    var i = 0, k = 0;
    for (; i < text.length && k < aliasNorm.length; i++) {
      var ch = text[i];
      if (/\s/.test(ch)) continue;
      var n = norm(ch);
      if (n === "") continue;
      if (n.toLowerCase() === aliasNorm[k]) { k++; continue; }
      return null;
    }
    if (k < aliasNorm.length) return null;
    var rest = text.slice(i);
    if (!/^[\s:：]*[0-9.,%~+\-−()점명\s]*$/.test(rest)) return null;
    return text.slice(0, i).replace(/\s+$/, "") + " " + value;
  }

  /* ── 문단 라벨("3. 종합 분석") 아래 문단 채우기 ─────────── */
  function fillParagraphLabels(doc, VN, used, res) {
    var ps = doc.getElementsByTagNameNS(HP_NS, "p");
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      var inCell = false;
      for (var up = p.parentNode; up; up = up.parentNode) { if (up.localName === "tc") { inCell = true; break; } }
      if (inCell || used.has(p)) continue;
      if (p.getElementsByTagNameNS(HP_NS, "tbl").length) continue;
      var pt = textOf(p);
      if (!pt.trim()) continue;
      if (pt.indexOf("{{") >= 0) continue;
      var n = norm(stripHead(pt));
      if (!n) continue;
      var def = ALIAS_INDEX[n];
      if (def && LONG_TEXT_KEYS[def.key]) {
        var val = VN[normKey(def.key)];
        if (val == null) continue;
        /* 바로 다음 문단: 내용이 있으면 그 문단을, 비어 있으면 그 빈 문단을 채웁니다. */
        var nx = p.nextElementSibling;
        while (nx && nx.localName !== "p") nx = nx.nextElementSibling;
        if (nx) {
          var nt = textOf(nx), okFill = false;
          if (!nt.trim()) okFill = true;
          else if (!used.has(nx)) {
            var nn = norm(stripHead(nt));
            okFill = !ALIAS_INDEX[nn] && !/^[0-9]{1,2}\s*[.)]/.test(nt.trim());
          }
          if (okFill && setText(nx, val)) { used.add(nx); used.add(p); res.labels++; res.cells++; }
        }
        continue;
      }
      /* 문단 안 "라벨: 값" 인라인 */
      for (var a in ALIAS_INDEX) {
        var d2 = ALIAS_INDEX[a];
        if (n.indexOf(a) === 0 && n.length > a.length) {
          var v2 = VN[normKey(d2.key)];
          if (v2 == null) break;
          var inl = inlineReplace(pt, a, v2);
          if (inl != null) { setText(p, inl); used.add(p); res.labels++; res.cells++; }
          break;
        }
      }
    }
  }

  /* ── 메인: 치환 실행 ────────────────────────────────────── */
  function fill(parsed, V) {
    var doc = parseDoc(parsed.xml);
    if (!doc) return { ok: false, error: "section0.xml을 해석하지 못했습니다", matched: false };
    var VN = buildV(V);
    var res = { cells: 0, placeholders: 0, labels: 0, bands: 0, classes: 0, unmatched: [] };
    var used = new Set();

    var tbls = doc.getElementsByTagNameNS(HP_NS, "tbl");
    var tis = [];
    for (var i = 0; i < tbls.length; i++) tis.push(tableInfo(tbls[i]));
    var st = V && V.__stats;
    var fmt = (V && V.__fmt) || function (x) { return (Math.round(x * 10) / 10).toFixed(1); };
    var signed = (V && V.__signed) || function (x) { return (x > 0 ? "+" : x < 0 ? "−" : "±") + (Math.round(Math.abs(x) * 10) / 10).toFixed(1); };

    /* 1) 구간표 → 학급표 */
    if (st) tis.forEach(function (ti) { fillBandTable(ti, st, used, res); });
    if (st) tis.forEach(function (ti) { fillClassTable(ti, st, fmt, signed, used, res); });

    /* 2) 표 안 셀: 플레이스홀더 → 라벨 */
    tis.forEach(function (ti) {
      ti.cells.forEach(function (c) {
        if (used.has(c.tc)) return;
        if (c.text.indexOf("{{") >= 0 && fillPlaceholders(c.tc, c.text, VN, res)) used.add(c.tc);
      });
    });
    tis.forEach(function (ti) {
      ti.cells.forEach(function (c) {
        if (used.has(c.tc)) return;
        var n = norm(c.text);
        if (!n) return;
        var def = ALIAS_INDEX[n];
        if (def) {
          var val = VN[normKey(def.key)];
          if (val == null) return;
          var target = null;
          var right = ti.grid[c.r + "," + (c.c + c.cs)];
          if (right && right.tc !== c.tc && !used.has(right.tc) && qualifies(right.text) && !ALIAS_INDEX[norm(right.text)]) target = right;
          if (!target) {
            var below = ti.grid[(c.r + c.rs) + "," + c.c];
            if (below && below.tc !== c.tc && !used.has(below.tc) && qualifies(below.text) && !ALIAS_INDEX[norm(below.text)]) target = below;
          }
          if (target) {
            var v = val;
            if (/^\s*[점명%]+\s*$/.test(target.text)) {
              var nk = normKey(def.key + "숫자");
              v = VN[nk] != null ? VN[nk] : v.replace(/[^\d.\-−]/g, "");
            }
            if (setText(target.tc, v)) { target.text = v; used.add(target.tc); used.add(c.tc); res.labels++; res.cells++; }
            return;
          }
          /* 라벨만 있는 칸(정확히 라벨과 같음)은 여기서 끝 — 같은 칸의 '라벨: 값' 형태는 아래에서 처리 */
          return;
        }
        for (var a in ALIAS_INDEX) {
          if (n.indexOf(a) === 0 && n.length > a.length) {
            var d2 = ALIAS_INDEX[a];
            var v2 = VN[normKey(d2.key)];
            if (v2 == null) break;
            var inl = inlineReplace(c.text, a, v2);
            if (inl != null) { setText(c.tc, inl); used.add(c.tc); res.labels++; res.cells++; }
            break;
          }
        }
      });
    });

    /* 3) 표 밖 문단: 플레이스홀더 → 라벨 */
    var ps = doc.getElementsByTagNameNS(HP_NS, "p");
    for (var pi = 0; pi < ps.length; pi++) {
      var p = ps[pi];
      var inCell = false;
      for (var up = p.parentNode; up; up = up.parentNode) { if (up.localName === "tc") { inCell = true; break; } }
      if (inCell || used.has(p)) continue;
      if (p.getElementsByTagNameNS(HP_NS, "tbl").length) continue;   /* 표를 품은 문단은 셀 단위로 처리하므로 건드리지 않음 */
      var pt = textOf(p);
      if (pt.indexOf("{{") >= 0 && fillPlaceholders(p, pt, VN, res)) used.add(p);
    }
    fillParagraphLabels(doc, VN, used, res);

    var xml = serialize(doc);
    var matched = (res.placeholders + res.labels + res.bands + res.classes) > 0;
    return { ok: true, xml: xml, matched: matched, stats: res };
  }

  function serialize(doc) {
    var s = new XMLSerializer().serializeToString(doc);
    s = s.replace(/^<\?xml[^>]*\?>\s*/, "");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>\n' + s;
  }

  /* ── 다시 zip으로 묶기 (mimetype 첫 항목 · 무압축 유지) ──── */
  async function repack(parsed, newXml, previewText) {
    var zip = parsed.zip;
    zip.file(parsed.sectionPath, newXml, { compression: "DEFLATE" });
    if (zip.file("Preview/PrvText.txt") && previewText) zip.file("Preview/PrvText.txt", previewText, { compression: "DEFLATE" });
    zip.file("mimetype", "application/hwp+zip", { compression: "STORE" });
    return await zip.generateAsync({ type: "blob", mimeType: "application/hwp+zip", compression: "DEFLATE", compressionOptions: { level: 6 } });
  }

  global.HWPXT = {
    load: load, fill: fill, repack: repack,
    buildBlob: async function (parsed, V, previewText) {
      var r = fill(parsed, V);
      if (!r.ok) return r;
      var blob = await repack(parsed, r.xml, previewText);
      return { ok: true, blob: blob, matched: r.matched, stats: r.stats, xml: r.xml };
    },
    _bandKeyOf: bandKeyOf
  };
})(window);
