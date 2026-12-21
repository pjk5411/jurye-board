/* 주례중학교 과정부 평가 도우미 — .hwpx 문서 추출기 (브라우저 로컬 전용)
 *  · JSZip으로 .hwpx(OWPML ZIP)를 열어 Contents/section*.xml의 문단과 표를 꺼냅니다.
 *  · 파일은 이 브라우저 안에서만 읽고 어디에도 보내거나 저장하지 않습니다.
 *  · 반환: { paragraphs:[문단글], tables:[{ rows, cols, cells, grid, rowCells, rowTexts, cellAt }], lines:[...], text }
 */
(function (global) {
  "use strict";
  var HP_NS = "http://www.hancom.co.kr/hwpml/2011/paragraph";

  function kids(el, local) {
    var out = [];
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === local) out.push(n);
    return out;
  }
  function textOf(node) {
    var ts = node.getElementsByTagNameNS(HP_NS, "t"), s = "";
    for (var i = 0; i < ts.length; i++) s += (ts[i].textContent || "");
    return s;
  }
  function paraOwnText(p) {
    var s = "";
    (function walk(el) {
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 1) continue;
        if (n.localName === "tbl") continue;
        if (n.localName === "t") s += (n.textContent || "");
        else walk(n);
      }
    })(p);
    return s.replace(/\u00a0/g, " ").trim();
  }
  function inCell(node) {
    for (var up = node.parentNode; up; up = up.parentNode) if (up.localName === "tc") return true;
    return false;
  }
  function parseXml(xml) {
    var doc = new DOMParser().parseFromString(xml, "application/xml");
    if (!doc || !doc.documentElement) return null;
    if (doc.getElementsByTagName("parsererror").length) return null;
    return doc;
  }
  function cellText(tc) {
    var out = [];
    kids(tc, "subList").forEach(function (sl) {
      kids(sl, "p").forEach(function (p) {
        var t = textOf(p).replace(/\u00a0/g, " ").trim();
        if (t) out.push(t);
      });
    });
    if (!out.length) {
      var t2 = textOf(tc).replace(/\u00a0/g, " ").trim();
      if (t2) out.push(t2);
    }
    return out.join("\n");
  }
  function tableModel(tbl, index) {
    var trs = kids(tbl, "tr"), cells = [], grid = {}, maxR = -1, maxC = -1;
    trs.forEach(function (tr, ri) {
      kids(tr, "tc").forEach(function (tc) {
        var addr = tc.getElementsByTagNameNS(HP_NS, "cellAddr")[0];
        var span = tc.getElementsByTagNameNS(HP_NS, "cellSpan")[0];
        var r = addr ? Number(addr.getAttribute("rowAddr")) : ri;
        var c = addr ? Number(addr.getAttribute("colAddr")) : 0;
        if (!isFinite(r)) r = ri;
        if (!isFinite(c)) c = 0;
        var rs = span ? Math.max(1, Number(span.getAttribute("rowSpan")) || 1) : 1;
        var cs = span ? Math.max(1, Number(span.getAttribute("colSpan")) || 1) : 1;
        var cell = { r: r, c: c, rs: rs, cs: cs, text: cellText(tc), tc: tc };
        cells.push(cell);
        for (var dr = 0; dr < rs; dr++) for (var dc = 0; dc < cs; dc++) {
          grid[(r + dr) + "," + (c + dc)] = cell;
          if (r + dr > maxR) maxR = r + dr;
          if (c + dc > maxC) maxC = c + dc;
        }
      });
    });
    var rows = maxR + 1, cols = maxC + 1;
    var rowCells = [];
    for (var ri = 0; ri < rows; ri++) rowCells[ri] = [];
    cells.forEach(function (c) { (rowCells[c.r] = rowCells[c.r] || []).push(c); });
    rowCells = rowCells.map(function (arr) {
      return (arr || []).slice().sort(function (a, b) { return a.c - b.c; });
    });
    var rowTexts = rowCells.map(function (arr) {
      return arr.map(function (c) { return c.text.replace(/\s*\n\s*/g, " ").trim(); }).filter(Boolean).join(" | ");
    });
    return {
      index: index, rows: rows, cols: cols, cells: cells, grid: grid, rowCells: rowCells, rowTexts: rowTexts,
      cellAt: function (r, c) { return grid[r + "," + c] || null; }
    };
  }

  async function load(arrayBuffer) {
    if (!global.JSZip) throw new Error("JSZip을 불러오지 못했습니다");
    var zip = await global.JSZip.loadAsync(arrayBuffer);
    var names = Object.keys(zip.files);
    var secNames = names.filter(function (n) { return /^Contents\/section\d+\.xml$/.test(n); })
      .sort(function (a, b) { return parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10); });
    if (!secNames.length) throw new Error("한글 .hwpx 파일이 아닙니다 (Contents/section0.xml 없음)");
    var paragraphs = [], tables = [], lines = [];
    for (var si = 0; si < secNames.length; si++) {
      var xml = await zip.file(secNames[si]).async("string");
      var doc = parseXml(xml);
      if (!doc) continue;
      var ps = doc.getElementsByTagNameNS(HP_NS, "p");
      for (var pi = 0; pi < ps.length; pi++) {
        var p = ps[pi];
        if (inCell(p)) continue;
        var pt = paraOwnText(p);
        if (pt) { paragraphs.push(pt); lines.push(pt); }
      }
      var tbls = doc.getElementsByTagNameNS(HP_NS, "tbl");
      for (var ti = 0; ti < tbls.length; ti++) {
        var tm = tableModel(tbls[ti], tables.length);
        tables.push(tm);
        for (var ri = 0; ri < tm.rowTexts.length; ri++) if (tm.rowTexts[ri]) lines.push(tm.rowTexts[ri]);
      }
    }
    return { paragraphs: paragraphs, tables: tables, lines: lines, text: lines.join("\n") };
  }

  global.HWPXX = { load: load };
})(window);
