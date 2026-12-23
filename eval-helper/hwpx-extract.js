/* 주례중학교 과정부 평가 도우미 — .hwpx 문서 추출기 (브라우저 로컬 전용)
 *  · JSZip으로 .hwpx(OWPML ZIP)를 열어 Contents/section*.xml의 문단과 표를 꺼냅니다.
 *  · 파일은 이 브라우저 안에서만 읽고 어디에도 보내거나 저장하지 않습니다.
 *  · 반환:
 *      paragraphs : 본문 문단 글(표 안 제외)
 *      tables     : [{ rows, cols, cells, grid, rowCells, rowTexts, cellAt }]
 *      blocks     : 문서 순서대로 [{ type:"p", text, runs:[{t,bold}], boldText } | { type:"tbl", table:index }]
 *      lines/text : 문단 + 표 행 글(검색용)
 *  · 문단 안의 <hp:lineBreak/> 는 줄바꿈으로 살립니다(시험지 선택지 ①②③④⑤ 줄 분리 등).
 *  · 굵게(header.xml의 <hh:charPr><hh:bold/>) 도 charPrIDRef로 판별해 runs.bold로 넘깁니다.
 */
(function (global) {
  "use strict";
  var HP_NS = "http://www.hancom.co.kr/hwpml/2011/paragraph";
  var PAGE_TOKEN = "\u2039PAGE\u203A"; // 자동 쪽수 필드(hp:autoNum numType=PAGE) 자리표시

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
  function normText(s) { return String(s == null ? "" : s).replace(/\u00a0/g, " "); }

  /* 문단의 run별 글과 굵게 여부. 표(tbl) 안은 건너뜁니다. */
  function paraData(p, boldIds) {
    var runs = [];
    (function walk(el, bold) {
      for (var n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 1) continue;
        var ln = n.localName;
        // 표·바탕쪽 머리말/꼬리말은 본문 문단 글이 아니다 (별도 footers/headers로 모음)
        if (ln === "tbl" || ln === "footer" || ln === "header" || ln === "masterPage") continue;
        if (ln === "run") {
          var ref = n.getAttribute("charPrIDRef") || "";
          var b = !!(boldIds && boldIds[ref]);
          walk(n, b);
        } else if (ln === "t") {
          var t = normText(n.textContent || "");
          if (t) runs.push({ t: t, bold: !!bold });
        } else if (ln === "autoNum") {
          // 쪽수 자동 필드(예: "3학년 과학 <PAGE>/5") — 숫자는 자리표시로 남김
          if ((n.getAttribute("numType") || "") === "PAGE") runs.push({ t: PAGE_TOKEN, bold: !!bold });
        } else if (ln === "lineBreak") {
          runs.push({ t: "\n", bold: false });
        } else if (ln === "tab") {
          runs.push({ t: " ", bold: false });
        } else if (ln === "p" || ln === "subList" || ln === "span" || ln === "markpenBegin" || ln === "markpenEnd" || ln === "titleMark" || ln === "secPr" || ln === "ctrl") {
          walk(n, bold);
        } else {
          walk(n, bold);
        }
      }
    })(p, false);
    // 글자열 정리: 양끝 공백/줄바꿈 제거, 빈 줄 정리
    var text = runs.map(function (r) { return r.t; }).join("");
    text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    var boldText = runs.filter(function (r) { return r.bold; }).map(function (r) { return r.t; }).join("");
    return { text: text, runs: runs, boldText: boldText };
  }
  function cellText(tc) {
    var out = [];
    kids(tc, "subList").forEach(function (sl) {
      kids(sl, "p").forEach(function (p) {
        var t = normText(textOf(p)).trim();
        if (t) out.push(t);
      });
    });
    if (!out.length) {
      var t2 = normText(textOf(tc)).trim();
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

  /* header.xml 의 글자 모양(charPr)에서 굵게 여부 읽기 */
  function boldCharIds(xml) {
    var out = {};
    if (!xml) return out;
    var re = /<hh:charPr\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/hh:charPr>/g, m;
    while ((m = re.exec(xml))) {
      if (/<hh:bold\s*\/>/.test(m[2]) && !/<hh:bold\s+type="NONE"/.test(m[2])) out[m[1]] = 1;
    }
    return out;
  }

  async function load(arrayBuffer) {
    if (!global.JSZip) throw new Error("JSZip을 불러오지 못했습니다");
    var zip = await global.JSZip.loadAsync(arrayBuffer);
    var names = Object.keys(zip.files);
    var secNames = names.filter(function (n) { return /^Contents\/section\d+\.xml$/.test(n); })
      .sort(function (a, b) { return parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10); });
    if (!secNames.length) throw new Error("한글 .hwpx 파일이 아닙니다 (Contents/section0.xml 없음)");
    var boldIds = {};
    if (zip.file("Contents/header.xml")) {
      try { boldIds = boldCharIds(await zip.file("Contents/header.xml").async("string")); } catch (e) { boldIds = {}; }
    }
    /* 파일 속성(메타데이터) — content.hpf의 creator·lastsaveby·제목 등. 본문에는 안 보이지만 파일을 배포하면 드러남. */
    var meta = [];
    if (zip.file("Contents/content.hpf")) {
      try {
        var hpf = await zip.file("Contents/content.hpf").async("string");
        var reM = /<opf:meta\b([^>]*?)(?:\/>|>([\s\S]*?)<\/opf:meta>)/g, mm;
        while ((mm = reM.exec(hpf))) {
          var nmM = (mm[1] || "").match(/name="([^"]+)"/);
          var valM = (mm[2] || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          if (nmM && valM) meta.push({ name: nmM[1], value: valM });
        }
        var mt = hpf.match(/<opf:title>([\s\S]*?)<\/opf:title>/);
        if (mt) meta.push({ name: "title", value: (mt[1] || "").replace(/<[^>]+>/g, "").trim() });
      } catch (e) { meta = []; }
    }
    var paragraphs = [], tables = [], lines = [], blocks = [], footers = [], headers = [];
    /* 쪽 번호 추정: <hp:p pageBreak="1"> 명시 페이지 나눔이 있으면 정확한 쪽으로,
       없으면 문단 줄의 vertpos(쪽 위 기준 세로 위치)가 되돌아가는 지점을 새 쪽으로 본다(CSS 없음 · 추정). */
    var curPage = 0, prevBottom = null, exactSeen = false;
    for (var si = 0; si < secNames.length; si++) {
      if (si > 0) { curPage++; prevBottom = null; }
      var xml = await zip.file(secNames[si]).async("string");
      var doc = parseXml(xml);
      if (!doc) continue;
      var root = doc.documentElement;
      // 꼬리말·머리말 글(쪽수 자동 필드 자리표시 포함) — 본문 paragraphs에는 넣지 않음
      ["footer", "header"].forEach(function (tag) {
        var list = doc.getElementsByTagNameNS(HP_NS, tag);
        for (var fi = 0; fi < list.length; fi++) {
          var ps = list[fi].getElementsByTagNameNS(HP_NS, "p"), parts = [];
          for (var pi = 0; pi < ps.length; pi++) { var fd = paraData(ps[pi], boldIds); if (fd.text) parts.push(fd.text); }
          if (parts.length) (tag === "footer" ? footers : headers).push(parts.join("\n"));
        }
      });
      // 최상위(표 안이 아닌) 문단을 문서 순서대로
      var top = [];
      (function collect(el) {
        for (var n = el.firstChild; n; n = n.nextSibling) {
          if (n.nodeType !== 1) continue;
          if (n.localName === "p") top.push(n);
          else if (n.localName === "sec" || n.localName === "subList" || n.localName === "body") collect(n);
        }
      })(root);
      // p 안에 표가 들어 있는 경우까지: 문서 순서대로 모든 p(표 안 제외)와 tbl 등장 순서를 만들기
      var tl = doc.getElementsByTagNameNS(HP_NS, "tbl");
      var tblList = [];
      for (var ti = 0; ti < tl.length; ti++) tblList.push(tl[ti]);
      // 표 모델 먼저 구축
      var tmodels = tblList.map(function (t, i) { return tableModel(t, tables.length + i); });
      var usedTbl = 0;
      // 최상위 문단과 그 안의 표를 순서대로
      top.forEach(function (p) {
        /* 쪽 나눔 판정 */
        var explicit = p.getAttribute("pageBreak") === "1" || p.getAttribute("pageBreak") === "true";
        var ownV = null, ownBottom = null;
        kids(p, "linesegarray").forEach(function (a) {
          kids(a, "lineseg").forEach(function (l) {
            var v = Number(l.getAttribute("vertpos")); if (!isFinite(v)) return;
            if (ownV == null) ownV = v; ownBottom = ownBottom == null ? v : Math.max(ownBottom, v);
          });
        });
        if (curPage === 0) curPage = 1;
        else if (explicit) { curPage++; exactSeen = true; }
        else if (ownV != null && prevBottom != null && ownV < prevBottom - 2000 && ownV < 15000) curPage++;
        if (ownBottom != null) prevBottom = ownBottom;
        var pd = paraData(p, boldIds);
        var hasTbl = false;
        (function findTbl(el) {
          for (var n = el.firstChild; n; n = n.nextSibling) {
            if (n.nodeType !== 1) continue;
            if (n.localName === "tbl") hasTbl = true;
            else if (n.localName !== "tc") findTbl(n);
          }
        })(p);
        if (pd.text) {
          paragraphs.push(pd.text); lines.push(pd.text);
          blocks.push({ type: "p", text: pd.text, runs: pd.runs, boldText: pd.boldText, page: curPage });
          for (var li = 0; li < pd.text.length; li++) { /* noop */ }
          // 문단 글 줄 단위도 lines에
        }
        if (hasTbl) {
          (function walkTbl(el) {
            for (var n = el.firstChild; n; n = n.nextSibling) {
              if (n.nodeType !== 1) continue;
              if (n.localName === "tbl") {
                var tm = tmodels[usedTbl++];
                if (tm) { tm.page = curPage; tables.push(tm); blocks.push({ type: "tbl", table: tm.index, page: curPage }); }
              } else if (n.localName !== "tc") walkTbl(n);
            }
          })(p);
        }
      });
      // 혹시 최상위 수집에서 빠진 표(구조가 특이한 경우) 보정
      while (usedTbl < tmodels.length) {
        var tm2 = tmodels[usedTbl++];
        tm2.page = curPage; tables.push(tm2); blocks.push({ type: "tbl", table: tm2.index, page: curPage });
      }
      for (var k = 0; k < tmodels.length; k++) {
        var tm3 = tmodels[k];
        for (var ri = 0; ri < tm3.rowTexts.length; ri++) if (tm3.rowTexts[ri]) lines.push(tm3.rowTexts[ri]);
      }
    }
    // 주의: 최상위 수집에서 표 모델 index와 tables 배열 index를 맞춤
    tables.forEach(function (t, i) { t.index = i; });
    blocks.forEach(function (b) { if (b.type === "tbl") b.table = b.table; });
    /* 쪽 표기 — 명시 페이지 나눔이 있으면 'N쪽', 추정이면 '약 N쪽' */
    function pageLabel(n) { return exactSeen ? (String(n || 1) + "쪽") : ("약 " + String(n || 1) + "쪽"); }
    blocks.forEach(function (b) { b.page = b.page || 1; b.pageText = pageLabel(b.page); });
    tables.forEach(function (t) { t.page = t.page || 1; t.pageText = pageLabel(t.page); });
    return { paragraphs: paragraphs, tables: tables, blocks: blocks, lines: lines, text: lines.join("\n"), boldIds: boldIds, footers: footers, headers: headers, meta: meta,
      pageCount: curPage || 1, pageEstimated: !exactSeen, pageLabel: pageLabel };
  }

  global.HWPXX = { load: load };
})(window);
