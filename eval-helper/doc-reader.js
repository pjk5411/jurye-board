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
      pages.push({ label: "p." + n, n: n, rows: rows, text: txt });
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

  /* ───────── 공개 API ───────── */
  /* 파일 하나를 읽어 doc + (사진/스캔이면) 수정 가능한 글자 초안을 돌려줍니다.
     반환: { doc, source: "hwpx"|"pdf"|"pdf-ocr"|"ocr", ocr: bool, draft: {pages:[{label,text}]} | null } */
  async function readFile(file, onStatus) {
    var name = (file && file.name) || "파일";
    var e = extOf(name);
    onStatus = onStatus || function () { };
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
    terminateOcr: terminateOcr
  };
})(window);
