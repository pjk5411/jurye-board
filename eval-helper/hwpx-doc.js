/* 과정부 평가 도우미 시안 — 교과협의록 .hwpx 생성 (시안 데모용 표준 양식)
 *  · hwpx-base.js(HWPX_BASE) + 같은 방식의 무압축 zip으로 한글이 읽는 .hwpx를 만듭니다.
 *  · 실제 학교 원본 양식의 표·글씨체를 그대로 두고 값만 바꿔 끼우는 엔진은 본 제작 단계에서 붙입니다.
 */
(function (global) {
  "use strict";

  function x(t) {
    return String(t == null ? "" : t)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var CRC = Array.from({ length: 256 }, function (_, n) { for (var k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function crc32(a) { var c = 0xFFFFFFFF; for (var i = 0; i < a.length; i++) c = CRC[(c ^ a[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zip(files) {
    var enc = new TextEncoder(), out = [], dir = [], off = 0;
    var u16 = function (n) { return [n & 255, (n >>> 8) & 255]; };
    var u32 = function (n) { return u16(n & 65535).concat(u16(n >>> 16)); };
    files.forEach(function (f) {
      var nm = enc.encode(f[0]), data = enc.encode(f[1]);
      var common = u16(20).concat(u16(0x800), u16(0), u16(0), u16(0x21), u32(crc32(data)), u32(data.length), u32(data.length), u16(nm.length), u16(0));
      var local = new Uint8Array(u32(0x04034b50).concat(common));
      out.push(local, nm, data);
      dir.push(new Uint8Array(u32(0x02014b50).concat(u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(off))), nm);
      off += local.length + nm.length + data.length;
    });
    var size = dir.reduce(function (n, a) { return n + a.length; }, 0);
    var end = new Uint8Array(u32(0x06054b50).concat(u32(0), u16(files.length), u16(files.length), u32(size), u32(off), u16(0)));
    var all = [];
    out.concat(dir).forEach(function (a) { all.push(a); });
    all.push(end);
    return new Blob(all, { type: "application/hwp+zip" });
  }

  var P = { left: "13", center: "20", justify: "0" };
  var C = { body: "1", small: "2", bold: "10", title: "11", sub: "14" };
  var BODY_W = 53860;

  function run(text, charPr) { return '<hp:run charPrIDRef="' + charPr + '"><hp:t>' + x(text) + "</hp:t></hp:run>"; }
  function para(text, charPr, paraPr) {
    return '<hp:p paraPrIDRef="' + (paraPr || P.left) + '" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' + run(text, charPr || C.body) + "</hp:p>";
  }
  function lines(text, charPr, paraPr) {
    return String(text == null ? "" : text).split("\n").map(function (l) { return para(l, charPr, paraPr); }).join("");
  }
  function firstPara(text, charPr, paraPr) {
    return '<hp:p paraPrIDRef="' + (paraPr || P.center) + '" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">' +
      '<hp:run charPrIDRef="' + C.body + '">' + BASE().SECPR + "</hp:run>" + run(text, charPr || C.title) + "</hp:p>";
  }
  function spacer(n) { var s = ""; for (var i = 0; i < (n || 1); i++) s += para("", C.small, P.left); return s; }

  function table(opt) {
    var widths = opt.widths, rows = opt.rows, cols = widths.length;
    var W = widths.map(function (w) { return Math.round(BODY_W * w / 100); });
    var small = opt.small !== false, bodyPr = small ? "2" : "1", headPr = small ? "8" : "10";
    var aligns = opt.aligns || widths.map(function () { return "l"; });
    var perChar = small ? 1050 : 1200, lineH = small ? 1150 : 1450;
    var rowH = rows.map(function (r) {
      var need = 1;
      r.forEach(function (c, ci) {
        var per = Math.max(3, Math.floor((W[ci] - 200) / perChar));
        var n = String(c == null ? "" : c).split("\n").reduce(function (a, l) { return a + Math.max(1, Math.ceil((l.length || 1) / per)); }, 0);
        if (n > need) need = n;
      });
      return need * lineH + 200;
    });
    var total = rowH.reduce(function (a, b) { return a + b; }, 0);
    var trs = rows.map(function (r, ri) {
      var head = !!opt.header && ri === 0;
      return "<hp:tr>" + r.map(function (c, ci) {
        var al = head ? "c" : (aligns[ci] || "l"), pp = head ? "33" : "26";
        return '<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="4">' +
          '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="' + W[ci] + '" textHeight="' + rowH[ri] + '" hasTextRef="0" hasNumRef="0">' +
          lines(c, head ? headPr : bodyPr, pp) + "</hp:subList>" +
          '<hp:cellAddr colAddr="' + ci + '" rowAddr="' + ri + '"/><hp:cellSpan colSpan="1" rowSpan="1"/>' +
          '<hp:cellSz width="' + W[ci] + '" height="' + rowH[ri] + '"/><hp:cellMargin left="100" right="100" top="60" bottom="60"/></hp:tc>';
      }).join("") + "</hp:tr>";
    }).join("");
    return '<hp:p paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="1">' +
      '<hp:tbl id="0" zOrder="1" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="' + rows.length + '" colCnt="' + cols + '" cellSpacing="0" borderFillIDRef="4" noAdjust="1">' +
      '<hp:sz width="' + BODY_W + '" widthRelTo="ABSOLUTE" height="' + total + '" heightRelTo="ABSOLUTE" protect="0"/>' +
      '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
      '<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="0" right="0" top="0" bottom="0"/>' + trs + "</hp:tbl></hp:run></hp:p>";
  }

  function BASE() { return global.HWPX_BASE; }

  function headerXml() {
    var h = BASE().HEADER;
    if (h.indexOf('id="20"') < 0) {
      var cp = function (id, bold, height) {
        return '<hh:charPr id="' + id + '" height="' + (height || 900) + '" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">' +
          '<hh:fontRef hangul="2" latin="2" hanja="2" japanese="2" other="2" symbol="2" user="2"/>' +
          '<hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
          '<hh:spacing hangul="-10" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' +
          '<hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/>' +
          '<hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>' + (bold ? "<hh:bold/>" : "") +
          '<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>';
      };
      h = h.replace("</hh:charProperties>", cp(20, false, 900) + cp(21, true, 900) + "</hh:charProperties>");
      h = h.replace(/<hh:charProperties itemCnt="(\d+)">/, function (m, n) { return '<hh:charProperties itemCnt="' + (Number(n) + 2) + '">'; });
    }
    return h;
  }

  function build(opt) {
    if (!BASE() || !BASE().SECPR) throw new Error("hwpx-base.js를 불러오지 못했습니다");
    var st = opt.stats, sent = opt.sentences, meta = opt.meta, E = global.ENGINE;
    var b = {};
    if (st) st.bands.forEach(function (x2) { b[x2.key] = x2; });

    var body = "";
    body += firstPara("교과협의록", C.title, P.center);
    body += para(meta.exam + " · " + meta.grade + " " + meta.subject, C.sub, P.center);
    body += spacer(1);

    var num = function (v) { return String(Math.round(v * 100) / 100); };
    var b80 = b["90"].n + b["80"].n;
    body += table({
      widths: [20, 30, 20, 30], header: false, aligns: ["c", "c", "c", "c"],
      rows: [
        ["교과 · 학년", meta.subject + " · " + meta.grade, "응시 인원", st.n + "명"],
        ["전체 평균", E.fmt(st.mean) + "점", "표준편차", E.fmt(st.sd) + "점"],
        ["최고 / 최저", num(st.max) + "점 / " + num(st.min) + "점", "80점 이상", b80 + "명(" + E.fmt(b80 / st.n * 100) + "%)"],
        ["작성일", opt.date || "", "작성자", meta.author]
      ]
    });
    body += spacer(1);

    body += para("1. 점수 구간별 현황", C.bold, P.left);
    var bandRows = [["구간", "인원(명)", "비율(%)"]];
    st.bands.forEach(function (bd) { bandRows.push([bd.label, String(bd.n), E.fmt(bd.pct, 1)]); });
    bandRows.push(["합계", String(st.n), "100.0"]);
    body += table({ widths: [40, 30, 30], header: true, aligns: ["c", "c", "c"], rows: bandRows });
    body += spacer(1);

    body += para("2. 학급별 평균 및 편차", C.bold, P.left);
    var cs = st.classes, nC = cs.length;
    var w0 = 16, wc = (100 - w0) / Math.max(1, nC);
    var gRows = [
      ["학급"].concat(cs.map(function (c) { return c.cls; })),
      ["평균"].concat(cs.map(function (c) { return E.fmt(c.mean); })),
      ["편차"].concat(cs.map(function (c) { return E.signed(c.dev); }))
    ];
    body += table({ widths: [w0].concat(cs.map(function () { return wc; })), header: true, aligns: ["c"].concat(cs.map(function () { return "c"; })), rows: gRows });
    body += spacer(1);

    body += para("3. 종합 분석", C.bold, P.left);
    body += lines(sent.analysis, C.body, P.left);
    body += spacer(1);
    body += para("4. 지도 대책", C.bold, P.left);
    body += lines(sent.action, C.body, P.left);
    body += spacer(1);
    body += para("5. 학급별 편차", C.bold, P.left);
    body += lines(sent.gap, C.body, P.left);
    body += spacer(2);
    body += para("위와 같이 교과협의회를 실시하였습니다.", C.body, P.center);
    body += spacer(1);
    body += para((opt.date || "") + " · " + meta.author, C.body, P.center);

    var sec = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>' +
      '<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hhs="http://www.hancom.co.kr/hwpml/2011/history" xmlns:hm="http://www.hancom.co.kr/hwpml/2011/master-page" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xmlns:ooxmlchart="http://www.hancom.co.kr/hwpml/2016/ooxmlchart" xmlns:hwpunitchar="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0">' + body + "</hs:sec>";
    var title = "교과협의록 — " + meta.grade + " " + meta.subject;
    var hpf = BASE().HPF.replace(/\{\{TITLE\}\}/g, x(title)).replace(/\{\{SCHOOL\}\}/g, x("주례중학교"));
    var prv = (title + "\n" + sent.analysis).slice(0, 3000);

    return zip([
      ["mimetype", "application/hwp+zip"],
      ["version.xml", BASE().VERSION],
      ["settings.xml", BASE().SETTINGS],
      ["META-INF/container.xml", BASE().CONTAINER],
      ["META-INF/container.rdf", BASE().RDF],
      ["META-INF/manifest.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>'],
      ["Contents/content.hpf", hpf],
      ["Contents/header.xml", headerXml()],
      ["Contents/section0.xml", sec],
      ["Preview/PrvText.txt", prv]
    ]);
  }

  function filenameFor(templateName) {
    var base = String(templateName || "주례중_교과협의록_양식.hwpx").replace(/\.hwpx$/i, "").replace(/\.hwp$/i, "");
    return base + "_작성본.hwpx";
  }

  global.HWPDOC = { build: build, filenameFor: filenameFor };
})(window);
