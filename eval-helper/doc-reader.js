/* 주례중학교 과정부 평가 도우미 — 문서 읽기 확장 (브라우저 로컬 전용)
 *  · .hwpx(HWPXX)와 같은 모양의 doc 모델을 .pdf(pdf.js) 와 사진/캡쳐본(Tesseract.js OCR)에서도 만듭니다.
 *  · 모든 처리(글자 추출·OCR·표 재구성)는 이 브라우저 안에서만 실행합니다. 사진·문서는 어디에도 보내지 않습니다.
 *  · pdf.js · Tesseract.js · 글자 인식 데이터(kor·eng)는 vendor/ 폴더에 앱과 함께 들어 있어 외부 요청이 없습니다.
 *  · 반환 doc 모델(hwpx-extract.js 와 호환):
 *      { paragraphs, tables, blocks, lines, text, footers, headers, meta, pageCount, pageLabel(n) }
 *      blocks: p { text, runs, boldText, pageText, inTable? } / tbl { table, pageText }
 *      tables: { index, rows, cols, cells, grid, rowCells, rowTexts, cellAt(r,c), pageText }
 */
(function (global) {
  "use strict";

  function extOf(name) {
    var s = String(name || "");
    var i = s.lastIndexOf(".");
    return i < 0 ? "" : s.slice(i + 1).toLowerCase();
  }
  function isImageName(name) { var e = extOf(name); return e === "jpg" || e === "jpeg" || e === "png"; }
  function isPdfName(name) { return extOf(name) === "pdf"; }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* ───────── 동적 로더 (필요할 때만 로컬 vendor 파일을 읽습니다) ───────── */
  var pdfLoading = null, tessLoading = null;
  function loadScriptOnce(src, check) {
    return new Promise(function (res, rej) {
      if (check()) { res(); return; }
      var s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = function () { check() ? res() : rej(new Error(src + " 를 불러왔지만 초기화되지 않았습니다")); };
      s.onerror = function () { rej(new Error(src + " 를 불러오지 못했습니다")); };
      document.head.appendChild(s);
    });
  }
  function loadPdfJs() {
    if (global.pdfjsLib) return Promise.resolve(global.pdfjsLib);
    if (pdfLoading) return pdfLoading;
    pdfLoading = loadScriptOnce("vendor/pdfjs/pdf.min.js", function () { return !!global.pdfjsLib; }).then(function () {
      try { global.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.js", global.location.href).href; } catch (e) { /* 그대로 */ }
      return global.pdfjsLib;
    }).catch(function (e) { pdfLoading = null; throw new Error("PDF 읽기 도구(pdf.js)를 불러오지 못했습니다 — " + e.message); });
    return pdfLoading;
  }
  function loadTesseract() {
    if (global.Tesseract) return Promise.resolve(global.Tesseract);
    if (tessLoading) return tessLoading;
    tessLoading = loadScriptOnce("vendor/tesseract/tesseract.min.js", function () { return !!global.Tesseract; })
      .then(function () { return global.Tesseract; })
      .catch(function (e) { tessLoading = null; throw new Error("글자 인식 도구(tesseract.js)를 불러오지 못했습니다 — " + e.message); });
    return tessLoading;
  }

  /* ───────── 좌표 → 행 · 칸(셀) → 표 모델 ───────── */
  function rowBands(rows) {
    var iv = [];
    rows.forEach(function (r) {
      if (r.segments.length < 2) return;
      r.segments.forEach(function (s) { if (s.x1 - s.x0 > 0.5) iv.push({ x0: s.x0, x1: s.x1 }); });
    });
    iv.sort(function (a, b) { return a.x0 - b.x0; });
    var bands = [];
    iv.forEach(function (v) {
      var last = bands[bands.length - 1];
      if (last && v.x0 <= last.x1 + 8) last.x1 = Math.max(last.x1, v.x1);
      else bands.push({ x0: v.x0, x1: v.x1 });
    });
    return bands;
  }
  function buildTableModel(run, index, label) {
    var bands = run.bands, cols = bands.length, rows = run.rows.length;
    var cells = [], grid = {};
    var rowCells = [];
    for (var z = 0; z < rows; z++) rowCells.push([]);
    run.rows.forEach(function (r, ri) {
      r.segments.forEach(function (s) {
        var bi = -1, k;
        for (k = 0; k < bands.length; k++) { if (s.x0 >= bands[k].x0 - 6 && s.x0 <= bands[k].x1) { bi = k; break; } }
        if (bi < 0) {
          var best = 1e12;
          for (k = 0; k < bands.length; k++) { var dd = Math.abs(bands[k].x0 - s.x0); if (dd < best) { best = dd; bi = k; } }
        }
        if (bi < 0) bi = 0;
        var c1 = bi;
        for (k = bi + 1; k < bands.length; k++) { if (s.x1 >= bands[k].x0 + 4) c1 = k; else break; }
        var cell = { r: ri, c: bi, rs: 1, cs: c1 - bi + 1, text: s.text };
        cells.push(cell);
        rowCells[ri].push(cell);
        for (var dc = 0; dc <= c1 - bi; dc++) grid[ri + "," + (bi + dc)] = cell;
      });
      rowCells[ri].sort(function (a, b) { return a.c - b.c; });
    });
    var rowTexts = rowCells.map(function (arr) {
      return arr.map(function (c) { return String(c.text || "").replace(/\s*\n\s*/g, " ").trim(); }).filter(Boolean).join(" | ");
    });
    return {
      index: index, rows: rows, cols: cols, cells: cells, grid: grid, rowCells: rowCells, rowTexts: rowTexts,
      cellAt: function (r, c) { return grid[r + "," + c] || null; }, pageText: label
    };
  }

  /* pages: [{label:"p.1" | "사진 1", rows:[{y, h, segments:[{x0,x1,text}]}]}] → hwpx-extract 와 같은 모양의 doc */
  function buildDocFromPages(pages) {
    var doc = { paragraphs: [], tables: [], blocks: [], lines: [], text: "", footers: [], headers: [], meta: [], pageCount: (pages || []).length };
    (pages || []).forEach(function (pg) {
      var rows = pg.rows || [];
      var runs = [], rowRunIdx = {}, i = 0;
      function isTableLike(r) { return r.segments && r.segments.length >= 2; }
      while (i < rows.length) {
        if (!isTableLike(rows[i])) { i++; continue; }
        var start = i, j = i + 1;
        while (j < rows.length) {
          var prev = rows[j - 1], cur = rows[j];
          var hh = Math.max(prev.h || 10, cur.h || 10);
          if (Math.abs(prev.y - cur.y) > 2.4 * hh) break;
          if (isTableLike(cur)) { j++; continue; }
          var bandsNow = rowBands(rows.slice(start, j));
          var seg = cur.segments && cur.segments[0];
          var inside = seg && bandsNow.some(function (b) { return seg.x0 >= b.x0 - 10 && seg.x0 <= b.x1 + 30; });
          if (inside) { j++; continue; }
          break;
        }
        var run = { start: start, end: j - 1, rows: rows.slice(start, j) };
        run.bands = rowBands(run.rows);
        runs.push(run);
        i = j;
      }
      runs.forEach(function (run, ri) { for (var k = run.start; k <= run.end; k++) rowRunIdx[k] = ri; });
      var emitted = {};
      rows.forEach(function (row, ri) {
        var segs = (row.segments || []).filter(function (s) { return s.text != null; });
        var txt = segs.map(function (s) { return s.text; }).filter(function (t) { return t !== ""; }).join(" ");
        if (!txt) return;
        var inTbl = rowRunIdx[ri] != null;
        doc.blocks.push({ type: "p", text: txt, runs: [{ t: txt, bold: false }], boldText: "", pageText: pg.label, page: 1, inTable: inTbl });
        doc.lines.push(txt);
        if (!inTbl) doc.paragraphs.push(txt);
        if (inTbl) {
          var runi = rowRunIdx[ri];
          if (!emitted[runi]) {
            emitted[runi] = true;
            var tbl = buildTableModel(runs[runi], doc.tables.length, pg.label);
            doc.tables.push(tbl);
            doc.blocks.push({ type: "tbl", table: tbl.index, pageText: pg.label, page: 1 });
          }
        }
      });
    });
    doc.text = doc.lines.join("\n");
    doc.pageLabel = function (n) { return "p." + (n || 1); };
    return doc;
  }

  /* ───────── 표 격자 검출 · 칸별 OCR (사진/캡처본 시험일정표) ─────────
   *  · 사진에서 표의 가로·세로 선을 찾아 칸 상자를 만들고, 병합 칸을 풉니다.
   *  · 칸마다 안쪽 여백 · 2배 확대 · 회색조 · 배경(분홍 음영) 제거 이진화 후 Tesseract로 읽습니다.
   *  · 점(•)만 있는 칸은 글자를 읽지 않고 건너뜁니다. 모든 처리는 브라우저 안에서만 합니다. */
  function canvasFromDataUrl(dataUrl) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onerror = function () { rej(new Error("사진을 읽지 못했습니다")); };
      img.onload = function () {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        var cx = cv.getContext("2d", { willReadFrequently: true });
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h);
        cx.drawImage(img, 0, 0);
        res(cv);
      };
      img.src = dataUrl;
    });
  }
  function detectTableGrid(srcCanvas) {
    var W = srcCanvas.width, H = srcCanvas.height;
    var cx = srcCanvas.getContext("2d", { willReadFrequently: true });
    var px = cx.getImageData(0, 0, W, H).data;
    var gray = new Uint8Array(W * H), i, j;
    for (i = 0, j = 0; i < px.length; i += 4, j++) gray[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
    var DARK = 170;
    var rowCnt = new Uint32Array(H), colCnt = new Uint32Array(W);
    for (var y = 0; y < H; y++) {
      var base = y * W;
      for (var x = 0; x < W; x++) { if (gray[base + x] < DARK) { rowCnt[y]++; colCnt[x]++; } }
    }
    var mm = 0, Mx = -1, my = 0, My = -1;
    /* 외곽 여백 잘라내기: 어두운 픽셀이 2개 이상 있는 첫/마지막 행·열 */
    for (y = 0; y < H; y++) if (rowCnt[y] >= 2) { if (my === 0 && My < 0) my = y; My = y; }
    for (x = 0; x < W; x++) if (colCnt[x] >= 2) { if (mm === 0 && Mx < 0) mm = x; Mx = x; }
    if (Mx < 0 || My < 0) return null;
    var bx0 = mm, bx1 = Mx, by0 = my, by1 = My;
    var bw = bx1 - bx0 + 1, bhAll = by1 - by0 + 1;
    if (bw < 40 || bhAll < 30) return null;
    var GAP = Math.max(4, Math.round(Math.min(W, H) * 0.005));
    function rowStats(y, x0, x1) {
      var cnt = 0, maxRun = 0, runStart = -1, lastD = -1;
      var b = y * W;
      for (var xx = x0; xx <= x1; xx++) {
        if (gray[b + xx] < DARK) {
          cnt++;
          if (runStart < 0) runStart = xx;
          else if (xx - lastD > GAP + 1) { if (lastD - runStart + 1 > maxRun) maxRun = lastD - runStart + 1; runStart = xx; }
          lastD = xx;
        }
      }
      if (runStart >= 0 && lastD - runStart + 1 > maxRun) maxRun = lastD - runStart + 1;
      return { cnt: cnt, span: maxRun };
    }
    function colStats(x, y0, y1) {
      var cnt = 0, maxRun = 0, runStart = -1, lastD = -1;
      for (var yy = y0; yy <= y1; yy++) {
        if (gray[yy * W + x] < DARK) {
          cnt++;
          if (runStart < 0) runStart = yy;
          else if (yy - lastD > GAP + 1) { if (lastD - runStart + 1 > maxRun) maxRun = lastD - runStart + 1; runStart = yy; }
          lastD = yy;
        }
      }
      if (runStart >= 0 && lastD - runStart + 1 > maxRun) maxRun = lastD - runStart + 1;
      return { cnt: cnt, span: maxRun };
    }
    /* 가로 선 후보 */
    var hy = [];
    for (y = by0; y <= by1; y++) {
      var hs = rowStats(y, bx0, bx1);
      if (hs.span >= 0.45 * bw && hs.cnt >= 0.22 * bw) hy.push(y);
    }
    var hgroups = [];
    hy.forEach(function (v) { var g = hgroups[hgroups.length - 1]; if (g && v - g[g.length - 1] <= 3) g.push(v); else hgroups.push([v]); });
    var hlines = hgroups.map(function (g) { var s = 0; for (var k = 0; k < g.length; k++) s += g[k]; return { y0: g[0], y1: g[g.length - 1], c: s / g.length }; });
    if (hlines.length < 2) return null;
    var yTop = Math.round(hlines[0].c), yBot = Math.round(hlines[hlines.length - 1].c);
    if (yBot - yTop < 24) return null;
    /* 표 좌우 범위는 가로 선들이 뻗은 범위 */
    var xLeft = W, xRight = -1;
    hlines.forEach(function (hl) {
      var xs = -1, xe = -1;
      for (var yy = hl.y0; yy <= hl.y1; yy++) {
        for (var xx = bx0; xx <= bx1; xx++) { if (gray[yy * W + xx] < DARK) { if (xs < 0 || xx < xs) xs = xx; if (xx > xe) xe = xx; } }
      }
      if (xs >= 0) { if (xs < xLeft) xLeft = xs; if (xe > xRight) xRight = xe; }
    });
    if (xRight < 0) return null;
    var bh = yBot - yTop;
    /* 세로 선 후보 */
    var vx = [];
    for (x = Math.max(0, xLeft); x <= Math.min(W - 1, xRight); x++) {
      var vs = colStats(x, yTop, yBot);
      if (vs.span >= 0.40 * bh && vs.cnt >= 0.20 * bh) vx.push(x);
    }
    var vgroups = [];
    vx.forEach(function (v) { var g = vgroups[vgroups.length - 1]; if (g && v - g[g.length - 1] <= 3) g.push(v); else vgroups.push([v]); });
    var vlines = vgroups.map(function (g) { var s = 0; for (var k = 0; k < g.length; k++) s += g[k]; return s / g.length; });
    var xb = [xLeft];
    vlines.forEach(function (c) { if (c > xLeft + 6 && c < xRight - 6) xb.push(c); });
    xb.push(xRight);
    var yb = [yTop];
    for (var hi = 1; hi < hlines.length - 1; hi++) { var cy = hlines[hi].c; if (cy > yTop + 6 && cy < yBot - 6) yb.push(cy); }
    yb.push(yBot);
    var R = yb.length - 1, C = xb.length - 1;
    if (R < 2 || C < 2) return null;
    /* 칸 경계마다 실제 선이 있는지 보고 병합 칸을 풉니다 */
    function hSep(r, c) {
      var y = Math.round(yb[r]), x0 = Math.round(xb[c]) + 3, x1 = Math.round(xb[c + 1]) - 3;
      if (x1 - x0 < 4) return true;
      var best = 0;
      var ya = Math.max(Math.round(yb[r - 1]) + 3, Math.floor(yb[r]) - 2), yb2 = Math.min(Math.round(yb[r + 1]) - 3, Math.ceil(yb[r]) + 2);
      for (var yy = ya; yy <= yb2; yy++) {
        var cnt = 0; for (var xx = x0; xx < x1; xx++) if (gray[yy * W + xx] < DARK) cnt++;
        var cov = cnt / (x1 - x0); if (cov > best) best = cov;
      }
      return best >= 0.45;
    }
    function vSep(r, c) {
      var x = Math.round(xb[c]), y0 = Math.round(yb[r]) + 3, y1 = Math.round(yb[r + 1]) - 3;
      if (y1 - y0 < 4) return true;
      var best = 0;
      var xa = Math.max(Math.round(xb[c - 1]) + 3, Math.floor(xb[c]) - 2), xb2 = Math.min(Math.round(xb[c + 1]) - 3, Math.ceil(xb[c]) + 2);
      for (var xx = xa; xx <= xb2; xx++) {
        var cnt = 0; for (var yy = y0; yy < y1; yy++) if (gray[yy * W + xx] < DARK) cnt++;
        var cov = cnt / (y1 - y0); if (cov > best) best = cov;
      }
      return best >= 0.45;
    }
    var parent = new Int32Array(R * C);
    for (i = 0; i < parent.length; i++) parent[i] = i;
    function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
    function union(a, b) { var ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; }
    for (var rr = 1; rr < R; rr++) for (var cc = 0; cc < C; cc++) if (!hSep(rr, cc)) union((rr - 1) * C + cc, rr * C + cc);
    for (rr = 0; rr < R; rr++) for (cc = 1; cc < C; cc++) if (!vSep(rr, cc)) union(rr * C + cc - 1, rr * C + cc);
    var cellByRoot = {}, cellIdx = new Int32Array(R * C), cells = [];
    for (rr = 0; rr < R; rr++) for (cc = 0; cc < C; cc++) {
      var root = find(rr * C + cc), cell = cellByRoot[root];
      if (!cell) { cell = { r0: rr, r1: rr, c0: cc, c1: cc }; cellByRoot[root] = cell; cells.push(cell); }
      else { if (rr < cell.r0) cell.r0 = rr; if (rr > cell.r1) cell.r1 = rr; if (cc < cell.c0) cell.c0 = cc; if (cc > cell.c1) cell.c1 = cc; }
      cellIdx[rr * C + cc] = cells.length - 1;
    }
    cells.forEach(function (c) {
      c.x0 = Math.round(xb[c.c0]); c.x1 = Math.round(xb[c.c1 + 1]); c.y0 = Math.round(yb[c.r0]); c.y1 = Math.round(yb[c.r1 + 1]);
    });
    cells.sort(function (a, b) { return (a.r0 - b.r0) || (a.c0 - b.c0); });
    /* 정렬 후 인덱스 다시 계산 */
    var rootToNew = {}, mapOld = cells.map(function (c, idx) { return idx; });
    var oldIdx = [], byOld = {}; cells.forEach(function (c, idx) { byOld[c.r0 + "," + c.c0] = idx; });
    for (rr = 0; rr < R; rr++) for (cc = 0; cc < C; cc++) {
      var root2 = find(rr * C + cc), cobj = cellByRoot[root2];
      cellIdx[rr * C + cc] = byOld[cobj.r0 + "," + cobj.c0];
    }
    return { W: W, H: H, gray: gray, DARK: DARK, rows: R, cols: C, yb: yb, xb: xb, cells: cells, cellIdx: cellIdx };
  }

  function cellCropCanvas(srcCanvas, cell, opts) {
    opts = opts || {};
    var inset = 4;
    var sx0 = Math.max(0, cell.x0 + inset), sy0 = Math.max(0, cell.y0 + inset);
    var sx1 = Math.min(srcCanvas.width, cell.x1 - inset), sy1 = Math.min(srcCanvas.height, cell.y1 - inset);
    var cw = sx1 - sx0, ch = sy1 - sy0;
    if (cw < 3 || ch < 3) return null;
    var sc = 2;
    var big = Math.max(cw, ch);
    if (big * sc > 1400) sc = Math.max(1, 1400 / big);
    var PAD = 14;
    var dw = Math.round(cw * sc) + PAD * 2, dh = Math.round(ch * sc) + PAD * 2;
    var cv = document.createElement("canvas"); cv.width = dw; cv.height = dh;
    var cx = cv.getContext("2d", { willReadFrequently: true });
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, dw, dh);
    try { cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high"; } catch (e) { /* 무시 */ }
    cx.drawImage(srcCanvas, sx0, sy0, cw, ch, PAD, PAD, Math.round(cw * sc), Math.round(ch * sc));
    var img = cx.getImageData(0, 0, dw, dh), px = img.data;
    /* 회색조 + 배경(분홍 음영) 제거 이진화 */
    var n = dw * dh, lum = new Uint8Array(n), hist = new Uint32Array(256), i, j;
    for (i = 0, j = 0; i < px.length; i += 4, j++) { var g = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8; lum[j] = g; hist[g]++; }
    var bg = 255, acc = 0, totalHi = 0;
    for (g = 255; g >= 150; g--) { acc += hist[g]; totalHi += hist[g]; if (totalHi >= n * 0.5) { bg = g; break; } }
    if (totalHi < n * 0.15) bg = 245;
    var fg = 255;
    for (g = 0; g <= 200; g++) { if (hist[g] > 0) { fg = g; break; } }
    if (bg - fg < 55) return { canvas: null, blank: true };
    var thr = fg + (bg - fg) * 0.5;
    if (thr > 205) thr = 205; if (thr < 70) thr = 70;
    var darkCnt = 0, minx = dw, maxx = -1, miny = dh, maxy = -1;
    for (i = 0, j = 0; i < px.length; i += 4, j++) {
      var v = lum[j];
      var out = v < thr ? 0 : 255;
      px[i] = out; px[i + 1] = out; px[i + 2] = out; px[i + 3] = 255;
      if (out === 0) {
        darkCnt++;
        var xx2 = j % dw, yy2 = (j / dw) | 0;
        if (xx2 < minx) minx = xx2; if (xx2 > maxx) maxx = xx2; if (yy2 < miny) miny = yy2; if (yy2 > maxy) maxy = yy2;
      }
    }
    cx.putImageData(img, 0, 0);
    if (!darkCnt) return { canvas: null, blank: true };
    var bw2 = maxx - minx + 1, bh2 = maxy - miny + 1;
    var areaRatio = darkCnt / (dw * dh);
    var isDot = (darkCnt < 6) || (bw2 < dw * 0.14 && bh2 < dh * 0.22 && areaRatio < 0.02);
    if (isDot) return { canvas: null, blank: true, dot: true };
    /* 글자 줄 수 세기 → 한 줄이면 PSM 7, 여러 줄이면 PSM 6 */
    var bands = 0, inBand = false, gapSince = 0;
    for (var yy3 = 0; yy3 < dh; yy3++) {
      var rowDark = 0;
      for (var xx3 = 0; xx3 < dw; xx3++) { if (lum[yy3 * dw + xx3] < thr) rowDark++; }
      if (rowDark >= 2) { if (!inBand) { bands++; inBand = true; } gapSince = 0; }
      else { gapSince++; if (inBand && gapSince > Math.max(4, Math.round(4 * sc))) inBand = false; }
    }
    return { canvas: cv, blank: false, psm: bands >= 2 ? "6" : "7", darkCnt: darkCnt };
  }

  function cleanGridCellText(t) {
    var s = String(t == null ? "" : t).replace(/\r/g, "").replace(/\u00a0/g, " ").replace(/\|/g, " ");
    s = s.replace(/\s+/g, "");
    /* 자주 나오는 글자 오인식 */
    s = s.replace(/사희/g, "사회").replace(/과확/g, "과학").replace(/국아/g, "국어").replace(/영아/g, "영어").replace(/수헉/g, "수학");
    /* 학년 구분 “1.2학년” → “1,2학년” (쉼표가 마침표로 읽힌 경우) */
    s = s.replace(/^([1-3])[.,·]([1-3])학년$/, "$1,$2학년");
    /* 날짜: 슬래시가 7로 읽힌 “1071(수)” → “10/1(수)” */
    s = s.replace(/^(\d{1,2})7(\d{1,2})(?=\(|$)/, "$1/$2");
    /* 날짜 모양 정리: 9/30(화) — 요일 글자가 깨졌으면 요일을 뺀다 */
    s = s.replace(/(\d{1,2})\/(\d{1,2})\(([^)]{0,2})\)?/g, function (m, a, b, c) {
      return a + "/" + b + (/^[일월화수목금토]$/.test(c) ? "(" + c + ")" : "");
    });
    return s;
  }

  async function ocrGridTable(srcCanvas, grid, onStatus) {
    var worker = await getOcrWorker();
    var R = grid.rows, C = grid.cols, cells = grid.cells;
    var texts = new Array(cells.length);
    var total = cells.length, done = 0;
    var ocrCount = 0, dotCount = 0;
    try {
      for (var ci = 0; ci < cells.length; ci++) {
        var cell = cells[ci];
        var prep = cellCropCanvas(srcCanvas, cell);
        if (!prep || prep.blank) {
          if (prep && prep.dot) dotCount++;
          else texts[ci] = "";
          if (prep && prep.dot) texts[ci] = "•";
          done++; if (onStatus) onStatus({ phase: "ocr", text: "표 칸 글자 읽는 중… " + done + "/" + total, pct: Math.round(done / total * 100) });
          continue;
        }
        try { await worker.setParameters({ tessedit_pageseg_mode: prep.psm }); } catch (e) { /* 무시 */ }
        ocrListener = function (m) {
          if (!m || m.status !== "recognizing text") return;
          var pct = Math.max(0, Math.min(100, Math.round((done + (m.progress || 0)) / total * 100)));
          if (onStatus) onStatus({ phase: "ocr", text: "표 칸 글자 읽는 중… " + (done + 1) + "/" + total + " (" + pct + "%)", pct: pct });
        };
        if (onStatus) onStatus({ phase: "ocr", text: "표 칸 글자 읽는 중… " + (done + 1) + "/" + total, pct: Math.round(done / total * 100) });
        var res = await worker.recognize(prep.canvas.toDataURL("image/png"));
        var txt = cleanGridCellText(res && res.data ? res.data.text : "");
        texts[ci] = txt;
        ocrCount++;
        done++;
      }
    } finally {
      ocrListener = null;
      try { await worker.setParameters({ tessedit_pageseg_mode: "11" }); } catch (e) { /* 무시 */ }
    }
    /* 표 모델 만들기 */
    var tblCells = [], gridMap = {}, rowCells = [];
    for (var r = 0; r < R; r++) rowCells.push([]);
    cells.forEach(function (c, idx) {
      var cellText = texts[idx] == null ? "" : texts[idx];
      if (!cellText) return;
      var tc = { r: c.r0, c: c.c0, rs: c.r1 - c.r0 + 1, cs: c.c1 - c.c0 + 1, text: cellText };
      tblCells.push(tc); rowCells[c.r0].push(tc);
      for (var rr = c.r0; rr <= c.r1; rr++) for (var cc = c.c0; cc <= c.c1; cc++) gridMap[rr + "," + cc] = tc;
    });
    rowCells.forEach(function (arr) { arr.sort(function (a, b) { return a.c - b.c; }); });
    var rowTexts = rowCells.map(function (arr) { return arr.map(function (x) { return String(x.text || "").replace(/\s*\n\s*/g, " ").trim(); }).filter(Boolean).join(" | "); });
    var tbl = {
      index: 0, rows: R, cols: C, cells: tblCells, grid: gridMap, rowCells: rowCells, rowTexts: rowTexts,
      cellAt: function (rr, cc) { return gridMap[rr + "," + cc] || null; }, pageText: "사진 1"
    };
    var draftLines = [];
    for (var r2 = 0; r2 < R; r2++) {
      var arr2 = [];
      for (var c2 = 0; c2 < C; c2++) { var cl = tbl.cellAt(r2, c2); arr2.push(cl ? String(cl.text || "") : ""); }
      draftLines.push(arr2.join(" | "));
    }
    var draftText = draftLines.join("\n");
    var doc = {
      paragraphs: [], tables: [tbl], blocks: [{ type: "tbl", table: 0, pageText: "사진 1", page: 1 }],
      lines: draftLines.slice(), text: draftText, footers: [], headers: [], meta: [], pageCount: 1, ocr: true,
      pageLabel: function (n) { return "사진 " + (n || 1); }
    };
    return { doc: doc, source: "ocr", ocr: true, draft: { pages: [{ label: "사진 1", text: draftText }] }, pageCount: 1, grid: { rows: R, cols: C, ocrCells: ocrCount, dots: dotCount, xb: grid.xb, yb: grid.yb, nonEmpty: texts.filter(function (x) { return x && x !== "•"; }).length } };
  }

  async function ocrTableImage(dataUrl, onStatus) {
    var srcCanvas = await canvasFromDataUrl(dataUrl);
    var grid = null;
    try { grid = detectTableGrid(srcCanvas); } catch (e) { grid = null; }
    if (!grid) return null;
    if (onStatus) onStatus({ phase: "ocr", text: "표 칸 찾음 — 칸 글자 읽는 중…", pct: 3 });
    var res = await ocrGridTable(srcCanvas, grid, onStatus);
    if (!res || !res.grid || res.grid.nonEmpty < 2) return null;
    return res;
  }

  /* ───────── PDF ───────── */
  function rowsFromPdfItems(items) {
    if (!items || !items.length) return [];
    var arr = items.map(function (it) { return { s: String(it.str || ""), x: it.x, y: it.y, w: it.w || 0, h: it.h || 10 }; });
    arr.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    var rows = [];
    arr.forEach(function (it) {
      var r = rows.length ? rows[rows.length - 1] : null;
      if (r && Math.abs(r.y - it.y) <= Math.max(2, 0.45 * Math.max(r.h, it.h))) {
        r.items.push(it); r.n++; r.y = r.y + (it.y - r.y) / r.n; r.h = Math.max(r.h, it.h);
      } else rows.push({ y: it.y, h: it.h, n: 1, items: [it] });
    });
    var out = [];
    rows.forEach(function (r) {
      r.items.sort(function (a, b) { return a.x - b.x; });
      var segs = [], cur = null, h = r.h || 10;
      r.items.forEach(function (it) {
        if (cur) {
          var gap = it.x - cur.x1;
          if (gap > 1.0 * h) { if (cur.text.trim()) segs.push(cur); cur = null; }
          else {
            if (gap > 0.18 * h && cur.text.slice(-1) !== " " && it.s.slice(0, 1) !== " ") cur.text += " ";
            cur.text += it.s; cur.x1 = Math.max(cur.x1, it.x + it.w);
            return;
          }
        }
        if (!cur) cur = { x0: it.x, x1: it.x + it.w, text: it.s };
      });
      if (cur && cur.text.trim()) segs.push(cur);
      segs.forEach(function (s) { s.text = s.text.replace(/\s+/g, " ").trim(); });
      segs = segs.filter(function (s) { return s.text; });
      if (segs.length) out.push({ y: r.y, h: r.h, segments: segs });
    });
    return out;
  }
  function rowsText(rows) {
    return (rows || []).map(function (r) { return (r.segments || []).map(function (s) { return s.text; }).join(" | "); }).filter(Boolean).join("\n");
  }

  async function pdfTextPages(buf, onStatus) {
    var pdfjsLib = await loadPdfJs();
    var pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    var pages = [], totalChars = 0;
    for (var n = 1; n <= pdf.numPages; n++) {
      onStatus({ phase: "pdf", text: "PDF 글자 읽는 중… " + n + "/" + pdf.numPages, pct: Math.round(n / pdf.numPages * 100) });
      var page = await pdf.getPage(n);
      var tc = await page.getTextContent();
      var items = [];
      (tc.items || []).forEach(function (it) {
        if (!it.str || !it.str.trim()) return;
        var tr = it.transform || [1, 0, 0, 1, 0, 0];
        items.push({ str: it.str, x: tr[4], y: tr[5], w: it.width || 0, h: Math.abs(tr[3]) || it.height || 10 });
      });
      var rows = rowsFromPdfItems(items);
      var txt = rowsText(rows);
      totalChars += txt.replace(/\s/g, "").length;
      pages.push({ label: "p." + n, n: n, rows: rows, text: txt, items: items });
    }
    return { pdf: pdf, pages: pages, totalChars: totalChars, numPages: pdf.numPages };
  }

  /* ───────── OCR (Tesseract.js · kor+eng) ───────── */
  var ocrListener = null;
  var workerPromise = null;
  var STATUS_KO = {
    "loading tesseract core": "글자 인식 도구 준비 중…",
    "initializing tesseract": "글자 인식 도구 준비 중…",
    "loading language traineddata": "글자 인식 데이터 준비 중…",
    "initializing api": "글자 인식 준비 중…",
    "recognizing text": "사진 글자 읽는 중…"
  };
  function createOcrWorker(corePath) {
    return global.Tesseract.createWorker("kor+eng", 1, {
      workerPath: new URL("vendor/tesseract/worker.min.js", global.location.href).href,
      corePath: new URL(corePath, global.location.href).href,
      langPath: new URL("vendor/tessdata", global.location.href).href.replace(/\/$/, ""),
      workerBlobURL: false,
      gzip: true,
      logger: function (m) {
        if (!ocrListener || !m) return;
        var label = STATUS_KO[m.status] || m.status || "사진 글자 읽는 중…";
        var pct = Math.max(0, Math.min(100, Math.round((m.progress || 0) * 100)));
        if (m.status === "recognizing text") ocrListener({ phase: "ocr", text: label + " " + pct + "%", pct: pct });
        else ocrListener({ phase: "ocr-init", text: label + " " + pct + "%", pct: pct });
      },
      errorHandler: function (e) { try { console.warn("OCR error:", e); } catch (x) { /* 무시 */ } }
    });
  }
  function getOcrWorker() {
    if (!workerPromise) {
      workerPromise = loadTesseract().then(function () {
        return createOcrWorker("vendor/tesseract/tesseract-core-simd-lstm.wasm.js").catch(function () {
          return createOcrWorker("vendor/tesseract/tesseract-core-lstm.wasm.js");
        });
      }).then(function (w) {
        /* 표·목록·문단이 섞인 문서 사진에서 글자를 빠짐없이 줍도록 흩어진 글자 모드(PSM 11)로 읽습니다.
           줄·칸은 글자 좌표로 다시 묶으므로 읽힌 순서는 상관없습니다. */
        return w.setParameters({ tessedit_pageseg_mode: "11" }).then(function () { return w; }).catch(function () { return w; });
      }).catch(function (e) {
        workerPromise = null;
        throw new Error("글자 인식 도구를 준비하지 못했습니다 — " + (e && e.message ? e.message : e));
      });
    }
    return workerPromise;
  }
  function rowsFromWords(words) {
    var ws = [];
    (words || []).forEach(function (w) {
      if (!w || !w.bbox) return;
      var t = String(w.text || "").trim();
      if (!t) return;
      var b = w.bbox;
      ws.push({ s: t, x0: b.x0, x1: b.x1, yc: (b.y0 + b.y1) / 2, h: Math.max(8, b.y1 - b.y0) });
    });
    ws.sort(function (a, b) { return (a.yc - b.yc) || (a.x0 - b.x0); });
    var rows = [];
    ws.forEach(function (w) {
      var r = rows.length ? rows[rows.length - 1] : null;
      if (r && Math.abs(r.yc - w.yc) <= 0.55 * Math.max(r.h, w.h)) {
        r.words.push(w); r.n++; r.yc = r.yc + (w.yc - r.yc) / r.n; r.h = Math.max(r.h, w.h);
      } else rows.push({ yc: w.yc, h: w.h, n: 1, words: [w] });
    });
    var out = [];
    rows.forEach(function (r) {
      r.words.sort(function (a, b) { return a.x0 - b.x0; });
      var segs = [], cur = null, h = r.h || 12;
      r.words.forEach(function (w) {
        if (cur) {
          var gap = w.x0 - cur.x1;
          if (gap > 1.0 * h) { if (cur.text.trim()) segs.push(cur); cur = null; }
          else { cur.text += (gap > 0.28 * h ? " " : "") + w.s; cur.x1 = Math.max(cur.x1, w.x1); return; }
        }
        if (!cur) cur = { x0: w.x0, x1: w.x1, text: w.s };
      });
      if (cur && cur.text.trim()) segs.push(cur);
      segs.forEach(function (s) { s.text = s.text.replace(/\s+/g, " ").trim(); });
      segs = segs.filter(function (s) { return s.text; });
      if (segs.length) out.push({ y: -r.yc, h: r.h, segments: segs });
    });
    return out;
  }
  async function ocrDataUrl(dataUrl, onStatus) {
    ocrListener = onStatus || null;
    var worker = await getOcrWorker();
    var res = await worker.recognize(dataUrl);
    var data = (res && res.data) || {};
    var words = data.words || [];
    if (!words.length && data.lines) {
      data.lines.forEach(function (ln) { (ln.words || []).forEach(function (w) { words.push(w); }); });
    }
    return { text: String(data.text || ""), words: words };
  }
  function textRowsFromRaw(text, label) {
    var rows = [], y = 0;
    String(text || "").split(/\n/).forEach(function (ln) {
      var t = ln.trim(); if (!t) return;
      rows.push({ y: y, h: 10, segments: [{ x0: 0, x1: 50, text: t }] });
      y -= 20;
    });
    return { label: label, rows: rows };
  }

  /* 파일(브라우저 File/Blob)을 읽어 data URL로 — 큰 사진은 2400px 이하로 줄이고, 작은 캡쳐는 키워서 인식률을 높입니다 */
  function fileToImageDataUrl(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error("사진을 읽지 못했습니다")); };
      fr.onload = function () {
        var img = new Image();
        img.onerror = function () { rej(new Error("사진 형식을 읽지 못했습니다")); };
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            var maxDim = Math.max(w, h), scale = 1;
            if (maxDim > 2400) scale = 2400 / maxDim;
            else if (maxDim < 800) scale = Math.min(2.2, 1200 / maxDim);
            var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
            var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
            var cx = cv.getContext("2d");
            cx.fillStyle = "#fff"; cx.fillRect(0, 0, cw, ch);
            cx.drawImage(img, 0, 0, cw, ch);
            res(cv.toDataURL("image/png"));
          } catch (e) { res(fr.result); }
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  /* PDF 쪽을 그림으로 그려 OCR */
  async function ocrPdfPages(pdf, numPages, onStatus) {
    var pages = [];
    for (var n = 1; n <= numPages; n++) {
      var page = await pdf.getPage(n);
      var w1 = page.getViewport({ scale: 1 }).width || 595;
      var sc = Math.max(1.4, Math.min(2.4, 1000 / w1));
      var vp = page.getViewport({ scale: sc });
      var cv = document.createElement("canvas");
      cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      var cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      var dataUrl = cv.toDataURL("image/png");
      var r = await ocrDataUrl(dataUrl, function (st) {
        if (onStatus) onStatus({ phase: st.phase, text: (numPages > 1 ? ("PDF " + n + "/" + numPages + "쪽 · ") : "") + st.text, pct: st.pct });
      });
      var rows = rowsFromWords(r.words);
      if (!rows.length) rows = textRowsFromRaw(r.text, "p." + n).rows;
      pages.push({ label: "p." + n, rows: rows });
    }
    return pages;
  }

  /* ───────── PDF 글자 좌표 → 세부 지필평가 일정 격자 (구분|학년|일자|1교시…) ───────── */
  function pdfScheduleLines(items) {
    var arr = (items || []).map(function (it) { return { s: String(it.str != null ? it.str : (it.s || "")), x: it.x, y: it.y, w: it.w || 0, h: it.h || 11 }; }).filter(function (it) { return it.s.trim() !== ""; });
    arr.sort(function (a, b) { return (b.y - a.y) || (a.x - b.x); });
    var lines = [];
    arr.forEach(function (it) {
      var ln = lines.length ? lines[lines.length - 1] : null;
      if (ln && Math.abs(ln.y - it.y) <= Math.max(2, 0.45 * Math.max(ln.h, it.h))) {
        ln.items.push(it); ln.n++; ln.y += (it.y - ln.y) / ln.n; ln.h = Math.max(ln.h, it.h);
      } else lines.push({ y: it.y, h: it.h, n: 1, items: [it] });
    });
    lines.forEach(function (ln) {
      ln.items.sort(function (a, b) { return a.x - b.x; });
      ln.tokens = [];
      var cur = null;
      ln.items.forEach(function (it) {
        if (cur && it.x - (cur.x + cur.w) <= 0.35 * Math.max(ln.h, it.h) + 1) {
          cur.s += it.s; cur.w = Math.max(cur.x + cur.w, it.x + it.w) - cur.x; return;
        }
        cur = { s: it.s, x: it.x, y: it.y, w: it.w, h: it.h };
        ln.tokens.push(cur);
      });
    });
    return lines;
  }
  function pdfItemsText(items) {
    items = (items || []).slice().sort(function (a, b) { return a.x - b.x; });
    var s = "", prevEnd = null;
    items.forEach(function (it) {
      if (prevEnd != null && it.x - prevEnd > 0.35 * Math.max(it.h || 11, 11) + 1) s += " ";
      s += String(it.s != null ? it.s : "");
      prevEnd = it.x + (it.w || 0);
    });
    return s.replace(/\s+/g, " ").trim();
  }
  function pdfGroovyLines(arr) {
    var s = arr.slice().sort(function (a, b) { return b.y - a.y; }), out = [];
    s.forEach(function (it) {
      var g = out.length ? out[out.length - 1] : null;
      if (g && Math.abs(g.y - it.y) <= Math.max(2, 0.4 * Math.max(g.h, it.h))) { g.items.push(it); g.n++; g.y += (it.y - g.y) / g.n; g.h = Math.max(g.h, it.h); }
      else out.push({ y: it.y, h: it.h, n: 1, items: [it] });
    });
    return out;
  }
  function pdfScheduleGrid(items, pageLabel) {
    /* PDF 글자 좌표(transform[4] 등)를 헤더 열 중심에 가장 가까운 칸으로 넣어 표를 재구성합니다. */
    var lines = pdfScheduleLines(items);
    if (!lines.length) return null;
    var hdr = null;
    for (var li = 0; li < lines.length; li++) {
      var toks = lines[li].tokens || [];
      var periods = [], dateTok = null, gradeTok = null, metaToks = [];
      toks.forEach(function (t) {
        var tt = String(t.s || "").replace(/\s+/g, "");
        var m = tt.match(/^(\d{1,2})교시$/);
        if (m) { periods.push({ cx: t.x + t.w / 2, label: m[1] + "교시" }); return; }
        if (/^(일자|시행일|시험일|날짜|일시)$/.test(tt)) { dateTok = t; return; }
        if (/^(학년|대상학년|학년대상)$/.test(tt)) { gradeTok = t; return; }
        metaToks.push(t);
      });
      if (periods.length >= 2 && dateTok) {
        hdr = { line: lines[li], periods: periods, dateTok: dateTok, gradeTok: gradeTok, metaToks: metaToks };
        break;
      }
    }
    if (!hdr || !hdr.gradeTok) return null;
    var metaToks2 = hdr.metaToks.filter(function (t) { return t.x < hdr.dateTok.x; });
    if (!metaToks2.length) metaToks2 = [{ x: hdr.gradeTok.x - 60, w: 30, s: "" }];
    /* 헤더 열: 왼쪽→오른쪽. 구분(학기·고사) 칸은 글자 내용으로 나눕니다 */
    var cols = [];
    metaToks2.forEach(function (t) { cols.push({ kind: "meta", cx: t.x + t.w / 2 }); });
    cols.push({ kind: "grade", cx: hdr.gradeTok.x + hdr.gradeTok.w / 2 });
    cols.push({ kind: "date", cx: hdr.dateTok.x + hdr.dateTok.w / 2 });
    hdr.periods.forEach(function (p) { cols.push({ kind: "period", cx: p.cx, label: p.label }); });
    cols.sort(function (a, b) { return a.cx - b.cx; });
    var dateColIdx = -1; cols.forEach(function (c, ci) { if (c.kind === "date") dateColIdx = ci; });
    /* 헤더 아래 글자 조각을 가로 좌표(transform[4])로 가장 가까운 열에 넣습니다 */
    var dataItems = [];
    (items || []).forEach(function (it) {
      var s = String(it.str != null ? it.str : (it.s || "")); if (!s.trim()) return;
      if (it.y >= hdr.line.y - 1) return;   /* 헤더 줄과 그 위(연간 일정표·제목)는 제외 */
      var nrm = { s: s, x: it.x, y: it.y, w: it.w || 0, h: it.h || 11 };
      var icx = nrm.x + nrm.w / 2, bi = 0, bd = 1e9;
      for (var ci = 0; ci < cols.length; ci++) { var d = Math.abs(cols[ci].cx - icx); if (d < bd) { bd = d; bi = ci; } }
      nrm.col = bi; dataItems.push(nrm);
    });
    /* 날짜 칸에서 행 기준선(y)을 먼저 뽑습니다 */
    var dateLines = pdfGroovyLines(dataItems.filter(function (it) { return it.col === dateColIdx; }));
    var anchors = [];
    dateLines.forEach(function (g) {
      var t = pdfItemsText(g.items).replace(/\s+/g, "");
      if (/\d{1,2}\/\d{1,2}/.test(t)) anchors.push({ y: g.y, text: t });
    });
    anchors.sort(function (a, b) { return b.y - a.y; });
    if (anchors.length < 2) return null;
    var gaps = []; for (var ai = 1; ai < anchors.length; ai++) gaps.push(anchors[ai - 1].y - anchors[ai].y);
    gaps.sort(function (a, b) { return a - b; });
    var rowGap = gaps[Math.floor(gaps.length / 2)] || 30;
    var mergeGap = Math.max(8, rowGap * 0.52);
    var N = anchors.length;
    var semVals = new Array(N).fill(""), examVals = new Array(N).fill("");
    var gradeVals = new Array(N).fill("");
    var periodVals = cols.map(function () { return new Array(N).fill(""); });
    var semClusters = [], examClusters = [], gradeClusters = [];
    function nearestRow(cy) {
      var bi = 0, bd = 1e9;
      for (var ri = 0; ri < N; ri++) { var d = Math.abs(anchors[ri].y - cy); if (d < bd) { bd = d; bi = ri; } }
      return { i: bi, d: bd };
    }
    /* 병합 칸 값은 세로 가운데 정렬돼 있어서, 같은 종류의 글자 묶음들이 모든 행을 빈틈없이 나눈다고 보고
       각 묶음의 중심과 묶음이 덮을 행 범위의 중심이 가장 가깝도록 경계를 최적으로 나눕니다(DP). */
    function dpPartition(cys) {
      var M = cys.length; if (!M || M > N) return null;
      var INF = 1e12, dp = [], pre = [], m, k, p;
      for (m = 0; m <= M; m++) { dp.push(new Array(N + 1).fill(INF)); pre.push(new Array(N + 1).fill(-1)); }
      dp[0][0] = 0;
      for (m = 1; m <= M; m++) {
        for (k = m; k <= N; k++) {
          for (p = m - 1; p < k; p++) {
            if (dp[m - 1][p] >= INF) continue;
            var mid = (anchors[p].y + anchors[k - 1].y) / 2;
            var cost = dp[m - 1][p] + Math.abs(mid - cys[m - 1]);
            if (cost < dp[m][k]) { dp[m][k] = cost; pre[m][k] = p; }
          }
        }
      }
      if (dp[M][N] >= INF) return null;
      var bnds = new Array(M + 1); bnds[M] = N; var cur = N;
      for (m = M; m >= 1; m--) { cur = pre[m][cur]; bnds[m - 1] = cur; }
      return { bounds: bnds, cost: dp[M][N] };
    }
    function assignPartition(clusters, targetArr) {
      if (!clusters.length) return;
      clusters.sort(function (a, b) { return b.cy - a.cy; });
      var res = dpPartition(clusters.map(function (c) { return c.cy; }));
      var avg = res ? res.cost / clusters.length : 1e9;
      if (res && avg <= Math.max(8, rowGap * 0.30)) {
        for (var m = 0; m < clusters.length; m++) {
          for (var r = res.bounds[m]; r < res.bounds[m + 1]; r++) targetArr[r] = targetArr[r] ? targetArr[r] + " " + clusters[m].text : clusters[m].text;
        }
      } else {
        clusters.forEach(function (cl) { var nr = nearestRow(cl.cy); targetArr[nr.i] = targetArr[nr.i] ? targetArr[nr.i] + " " + cl.text : cl.text; });
      }
    }
    function carryForward(arr) {
      var last = "";
      for (var i = 0; i < arr.length; i++) { if (arr[i]) last = arr[i]; else if (last) arr[i] = last; }
      if (!arr[0]) { var first = ""; for (var j = 1; j < arr.length; j++) { if (arr[j]) { first = arr[j]; break; } } if (first) for (var k = 0; k < arr.length && !arr[k]; k++) arr[k] = first; }
    }
    /* 열마다 글자 조각을 세로로 묶어 칸 글자를 만든 뒤 행(또는 병합 행 묶음)에 배정 */
    cols.forEach(function (col, ci) {
      if (col.kind === "date") return;
      var arr = dataItems.filter(function (it) { return it.col === ci; }).sort(function (a, b) { return b.y - a.y; });
      var clusters = [];
      arr.forEach(function (it) {
        var cl = clusters.length ? clusters[clusters.length - 1] : null;
        if (cl && Math.abs(cl.lastY - it.y) <= mergeGap) { cl.items.push(it); cl.lastY = it.y; }
        else clusters.push({ items: [it], lastY: it.y });
      });
      clusters.forEach(function (cl) {
        var gl = pdfGroovyLines(cl.items);
        gl.sort(function (a, b) { return b.y - a.y; });
        var linesTxt = gl.map(function (g) { return pdfItemsText(g.items).replace(/\s+/g, ""); }).filter(Boolean);
        if (!linesTxt.length) return;
        var txt = linesTxt.join(" ").replace(/([12])\s+학기/g, "$1학기").replace(/\s+/g, " ").trim();
        var cy = 0; gl.forEach(function (g) { cy += g.y; }); cy /= gl.length;
        if (col.kind === "period") {
          var nr = nearestRow(cy);
          if (nr.d <= Math.max(10, rowGap * 0.55)) {
            var cur = periodVals[ci][nr.i];
            periodVals[ci][nr.i] = cur ? (cur + " " + txt) : txt;
          }
          return;
        }
        if (col.kind === "grade") { gradeClusters.push({ cy: cy, text: txt }); return; }
        if (/[12]학기/.test(txt)) semClusters.push({ cy: cy, text: txt });
        else if (/고사/.test(txt)) examClusters.push({ cy: cy, text: txt });
      });
    });
    assignPartition(gradeClusters, gradeVals);
    assignPartition(semClusters, semVals);
    assignPartition(examClusters, examVals);
    carryForward(gradeVals); carryForward(semVals); carryForward(examVals);
    /* 2차원 표: 머리글 + 날짜 행마다 한 줄 (빈 칸·점 칸도 제자리에) */
    var headerRow = cols.map(function (c) { return c.kind === "meta" ? "구분" : c.kind === "grade" ? "학년" : c.kind === "date" ? "일자" : c.label; });
    var table = [headerRow];
    for (var ri2 = 0; ri2 < N; ri2++) {
      var row = [], metaDone = false;
      cols.forEach(function (c, ci2) {
        if (c.kind === "meta") {
          if (metaDone) { row.push(""); return; }
          metaDone = true;
          row.push([semVals[ri2], examVals[ri2]].filter(Boolean).join(" "));
        } else if (c.kind === "grade") {
          row.push(gradeVals[ri2] || "");
        } else if (c.kind === "date") {
          row.push(anchors[ri2].text);
        } else {
          row.push(periodVals[ci2][ri2] || "");
        }
      });
      table.push(row);
    }
    return { table: table, rows: N, cols: cols.length, pageLabel: pageLabel };
  }
  function docFromMatrixTables(tables, pageCount) {
    var tbls = [], blocks = [];
    tables.forEach(function (m, ti) {
      var R = m.length, C = 0; m.forEach(function (r) { if (r.length > C) C = r.length; });
      var cells = [], grid = {}, rowCells = [];
      for (var r = 0; r < R; r++) {
        rowCells.push([]);
        for (var c = 0; c < C; c++) {
          var txt = m[r] && m[r][c] != null ? String(m[r][c]) : "";
          if (!txt) continue;
          var tc = { r: r, c: c, rs: 1, cs: 1, text: txt };
          cells.push(tc); rowCells[r].push(tc); grid[r + "," + c] = tc;
        }
      }
      var rowTexts = rowCells.map(function (arr) { return arr.map(function (x) { return x.text; }).join(" | "); });
      tbls.push({ index: ti, rows: R, cols: C, cells: cells, grid: grid, rowCells: rowCells, rowTexts: rowTexts, cellAt: function (rr, cc) { return grid[rr + "," + cc] || null; }, pageText: "p.1" });
      blocks.push({ type: "tbl", table: ti, pageText: "p.1", page: 1 });
    });
    return { paragraphs: [], tables: tbls, blocks: blocks, lines: [], text: "", footers: [], headers: [], meta: [], pageCount: pageCount || 1, pageLabel: function (n) { return "p." + (n || 1); } };
  }

  /* ───────── 공개 API ───────── */
  /* 파일 하나를 읽어 doc + (사진/스캔이면) 수정 가능한 글자 초안을 돌려줍니다.
     반환: { doc, source: "hwpx"|"pdf"|"pdf-ocr"|"ocr", ocr: bool, draft: {pages:[{label,text}]} | null } */
  async function readFile(file, onStatus, opts) {
    var name = (file && file.name) || "파일";
    var e = extOf(name);
    onStatus = onStatus || function () { };
    opts = opts || {};
    if (e === "hwpx") {
      var buf = await file.arrayBuffer();
      var doc = await global.HWPXX.load(buf);
      return { doc: doc, source: "hwpx", ocr: false, draft: null };
    }
    if (e === "pdf") {
      var pbuf = await file.arrayBuffer();
      var res = await pdfTextPages(pbuf, onStatus);
      var needOcr = res.totalChars < Math.max(40, res.numPages * 15);
      if (!needOcr) {
        /* 시험일정표 업로드(gridTable)라면 글자 좌표로 세부 지필평가 일정 격자를 먼저 재구성합니다 */
        if (opts && opts.gridTable) {
          var gTabs = [], gPages = [];
          for (var pgN = 0; pgN < res.pages.length; pgN++) {
            var sg = null;
            try { sg = pdfScheduleGrid(res.pages[pgN].items, res.pages[pgN].label); } catch (sge) { sg = null; }
            if (sg && sg.table && sg.table.length > 1) { gTabs.push(sg.table); gPages.push(pgN + 1); }
          }
          if (gTabs.length) {
            var gdoc = docFromMatrixTables(gTabs, res.numPages);
            gdoc.pdfPages = res.numPages;
            return { doc: gdoc, source: "pdf", ocr: false, draft: null, pageCount: res.numPages, scheduleGrid: { pages: gPages, tables: gTabs } };
          }
        }
        var pdoc = buildDocFromPages(res.pages);
        pdoc.pdfPages = res.numPages;
        return { doc: pdoc, source: "pdf", ocr: false, draft: null, pageCount: res.numPages };
      }
      /* 글자가 거의 없는 스캔 PDF → 쪽 그림을 OCR */
      var opages = await ocrPdfPages(res.pdf, res.numPages, onStatus);
      var odoc = buildDocFromPages(opages);
      var draftPages = opages.map(function (p) { return { label: p.label, text: rowsText(p.rows) }; });
      odoc.ocr = true;
      return { doc: odoc, source: "pdf-ocr", ocr: true, draft: { pages: draftPages }, pageCount: res.numPages };
    }
    if (e === "jpg" || e === "jpeg" || e === "png") {
      var dataUrl = await fileToImageDataUrl(file);
      /* 시험일정표 업로드(gridTable)면 표 격자 칸별 OCR을 먼저 시도하고, 격자가 없으면 일반 OCR로 넘어갑니다 */
      if (opts && opts.gridTable) {
        var gres = null;
        try { gres = await ocrTableImage(dataUrl, onStatus); } catch (ge) { gres = null; try { console.warn("표 격자 OCR 실패 — 일반 OCR로:", ge); } catch (x) { /* 무시 */ } }
        if (gres) return gres;
      }
      var ocr = await ocrDataUrl(dataUrl, onStatus);
      var orows = rowsFromWords(ocr.words);
      if (!orows.length) orows = textRowsFromRaw(ocr.text, "사진 1").rows;
      var ipages = [{ label: "사진 1", rows: orows }];
      var idoc = buildDocFromPages(ipages);
      idoc.ocr = true;
      return { doc: idoc, source: "ocr", ocr: true, draft: { pages: [{ label: "사진 1", text: rowsText(orows) || ocr.text }] }, pageCount: 1 };
    }
    throw new Error("지원하지 않는 파일 형식입니다 (.hwpx · .pdf · .jpg · .png)");
  }

  /* OCR 초안 글자(사용자가 고친 것) → doc. 한 줄 = 한 행, 칸은 " | " 로 나눕니다. */
  function docFromDraft(pages) {
    var built = (pages || []).map(function (pg) {
      var rows = [], y = 0;
      String(pg.text || "").split(/\n/).forEach(function (ln) {
        var t = String(ln || "").replace(/\r/g, "").replace(/^\s*\|/, "").replace(/\|\s*$/, "");
        if (!t.trim()) return;
        var cells = t.split(/\s*\|\s*|\t+/).map(function (x) { return x.trim(); });
        if (!cells.some(function (c) { return c !== ""; })) return;
        var segs = [];
        if (cells.length === 1) {
          /* 한 칸짜리 줄은 표가 아닌 본문 문단으로 — 표 행(칸 구분 ' | ')과 섞이지 않게 왼쪽 바깥에 둡니다 */
          segs.push({ x0: -100000, x1: -99900, text: cells[0] });
        } else {
          cells.forEach(function (c, ci) { segs.push({ x0: ci * 120, x1: ci * 120 + 110, text: c }); });
        }
        rows.push({ y: y, h: 10, segments: segs });
        y -= 20;
      });
      return { label: pg.label || "사진 1", rows: rows };
    });
    var doc = buildDocFromPages(built);
    doc.ocr = true;
    return doc;
  }
  /* 초안 여러 쪽 ↔ 편집용 글자 */
  function draftText(pages) {
    pages = pages || [];
    if (pages.length <= 1) return pages.length ? pages[0].text : "";
    return pages.map(function (p) { return "── " + p.label + " ──\n" + p.text; }).join("\n");
  }
  function pagesFromDraftText(text, defaultLabel) {
    var raw = String(text == null ? "" : text);
    var lines = raw.split(/\n/);
    var pages = [], cur = null;
    lines.forEach(function (ln) {
      var m = ln.match(/^──\s*((?:p\.\d+)|(?:사진\s*\d+))\s*──\s*$/);
      if (m) { cur = { label: m[1], lines: [] }; pages.push(cur); return; }
      if (!cur) { cur = { label: defaultLabel || "사진 1", lines: [] }; pages.push(cur); }
      cur.lines.push(ln);
    });
    if (!pages.length) pages.push({ label: defaultLabel || "사진 1", lines: [] });
    return pages.map(function (p) { return { label: p.label, text: p.lines.join("\n").replace(/^\n+|\n+$/g, "") }; });
  }

  /* OCR 초안 글자 → 시험일정 행미리보기용 2차원 배열(칸은 " | " 또는 탭, 아니면 한 칸) */
  function rows2DFromDraft(pages) {
    var out = [];
    (pages || []).forEach(function (pg) {
      String(pg.text || "").split(/\n/).forEach(function (ln) {
        var t = String(ln || "").trim(); if (!t) return;
        out.push(/\s\|\s|\t/.test(t) ? t.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split(/\s*\|\s*|\t+/).map(function (x) { return x.trim(); }) : [t]);
      });
    });
    return out;
  }

  function terminateOcr() {
    if (!workerPromise) return Promise.resolve();
    return workerPromise.then(function (w) { try { return w.terminate(); } catch (e) { /* 무시 */ } }).catch(function () { }).then(function () { workerPromise = null; });
  }

  global.DOCREADER = {
    extOf: extOf, isImageName: isImageName, isPdfName: isPdfName,
    readFile: readFile, buildDocFromPages: buildDocFromPages, docFromDraft: docFromDraft,
    draftText: draftText, pagesFromDraftText: pagesFromDraftText, rows2DFromDraft: rows2DFromDraft,
    rowsFromWords: rowsFromWords, rowsFromPdfItems: rowsFromPdfItems, rowsText: rowsText,
    detectTableGrid: detectTableGrid, ocrTableImage: ocrTableImage, pdfScheduleGrid: pdfScheduleGrid,
    terminateOcr: terminateOcr
  };
})(window);
