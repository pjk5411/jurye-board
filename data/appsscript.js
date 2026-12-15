/* 대시보드 '복사용 Apps Script 코드' 원본 — clipboard 복사용 문자열 (v4) */
window.JURYEE_APPS_SCRIPT = `/**
 * 주례중학교 교무 공지·설문·취합 — Google Apps Script 웹앱 (대시보드 v4 연동)
 *
 * ① 이 시트에서 [확장 프로그램] > [Apps Script]를 열고 이 코드를 전부 붙여넣습니다.
 * ② [배포] > [새 배포] > 유형 '웹 앱'
 *      설명: 주례중 교무공지 API
 *      다음 사용자로 실행: 나
 *      액세스 권한: 모든 사용자  ← 이래야 대시보드(브라우저)에서 읽고 쓸 수 있습니다
 * ③ 나오는 '웹 앱 URL'(https://script.google.com/macros/s/.../exec)을
 *    대시보드 [설정] > [실시간 공지 연동]에 붙여넣고 [연결 테스트] > [저장].
 *
 * v4부터 이 코드는
 *  · 'notices' 탭 — 공지(부서·첨부 서식 포함)
 *  · 'kv' 탭      — 설문 응답·취합 진행·교원 명단·대결 라인·서식 링크
 * 을 함께 다룹니다. 탭이 없으면 첫 요청 때 자동으로 만들고 머리글을 넣습니다.
 * 기존 v3 시트(notices)를 그대로 쓰셔도 됩니다 — 빠진 열(dept, form)은 자동으로 추가됩니다.
 * 코드를 고친 뒤에는 [배포 관리] > 연필(수정) > 새 버전으로 다시 배포해야 반영됩니다.
 */

var SHEET_NAME = 'notices';
var KV_NAME = 'kv';
var HEADERS = ['id', 'date', 'category', 'title', 'body', 'urgent', 'author', 'dept', 'form', 'createdAt', 'updatedAt'];
var KV_HEADERS = ['key', 'value', 'updatedAt'];

function book_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd');
  return String(v || '').slice(0, 10);
}

function truthy_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE' || String(v) === '1';
}

/* ── 공지 시트 ─────────────────────────────────────────── */
function ensureHeaders_(sh, headers) {
  var lastCol = sh.getLastColumn();
  var row = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  var add = [];
  for (var i = 0; i < headers.length; i++) {
    if (row.indexOf(headers[i]) < 0) add.push(headers[i]);
  }
  if (!row.length || !row[0]) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else if (add.length) {
    sh.getRange(1, row.length + 1, 1, add.length).setValues([add]);
  } else {
    return;
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, sh.getLastColumn())
    .setFontWeight('bold')
    .setBackground('#EEF2FF');
}

function getSheet_() {
  var ss = book_();
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 130);
    sh.setColumnWidth(2, 100);
    sh.setColumnWidth(3, 90);
    sh.setColumnWidth(4, 260);
    sh.setColumnWidth(5, 460);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#EEF2FF');
  } else {
    ensureHeaders_(sh, HEADERS);
  }
  return sh;
}

function headerIndex_(sh) {
  var lastCol = sh.getLastColumn();
  var row = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  var idx = {};
  for (var i = 0; i < row.length; i++) if (row[i]) idx[row[i]] = i;
  return { idx: idx, count: lastCol };
}

function readAll_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var h = headerIndex_(sh);
  var values = sh.getRange(2, 1, last - 1, h.count).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var id = String(row[h.idx.id] || '');
    if (!id) continue;
    var formRaw = h.idx.form != null ? String(row[h.idx.form] || '') : '';
    var form = null;
    if (formRaw) { try { form = JSON.parse(formRaw); } catch (e) { form = null; } }
    out.push({
      id: id,
      date: fmtDate_(row[h.idx.date]),
      category: String(row[h.idx.category] || '일반'),
      title: String(row[h.idx.title] || ''),
      body: String(row[h.idx.body] || ''),
      urgent: truthy_(row[h.idx.urgent]),
      author: String(row[h.idx.author] || ''),
      dept: h.idx.dept != null ? String(row[h.idx.dept] || '') : '',
      form: form,
      createdAt: String(row[h.idx.createdAt] || ''),
      updatedAt: String(row[h.idx.updatedAt] || '')
    });
  }
  return out;
}

function rowFor_(headers, n, nowIso) {
  var obj = {
    id: String(n.id || ''),
    date: n.date || '',
    category: n.category || '일반',
    title: n.title || '',
    body: n.body || '',
    urgent: truthy_(n.urgent),
    author: n.author || '',
    dept: n.dept || '',
    form: n.form ? JSON.stringify(n.form) : '',
    createdAt: n.createdAt || nowIso,
    updatedAt: nowIso
  };
  return headers.map(function (h) { return obj[h] === undefined ? '' : obj[h]; });
}

/* ── kv 시트 (설문·취합·명단·대결라인·서식 링크) ────────── */
function getKV_() {
  var ss = book_();
  var sh = ss.getSheetByName(KV_NAME) || ss.insertSheet(KV_NAME);
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
    sh.getRange(1, 1, 1, KV_HEADERS.length).setValues([KV_HEADERS]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, KV_HEADERS.length).setFontWeight('bold').setBackground('#EEF2FF');
    sh.setColumnWidth(1, 120);
    sh.setColumnWidth(2, 700);
    sh.setColumnWidth(3, 180);
  }
  return sh;
}

function readKV_() {
  var sh = getKV_();
  var last = sh.getLastRow();
  if (last < 2) return {};
  var values = sh.getRange(2, 1, last - 1, 3).getValues();
  var out = {};
  for (var i = 0; i < values.length; i++) {
    var k = String(values[i][0] || '');
    if (!k) continue;
    try { out[k] = JSON.parse(String(values[i][1] || 'null')); } catch (e) { out[k] = null; }
  }
  return out;
}

function setKV_(key, value) {
  var sh = getKV_();
  var last = sh.getLastRow();
  var target = -1;
  if (last > 1) {
    var keys = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(key)) { target = i + 2; break; }
    }
  }
  var row = [String(key), JSON.stringify(value === undefined ? null : value), new Date().toISOString()];
  if (target > 0) sh.getRange(target, 1, 1, 3).setValues([row]);
  else sh.appendRow(row);
  return readKV_();
}

/* ── 웹앱 ──────────────────────────────────────────────── */
function doGet(e) {
  try {
    var list = readAll_();
    return json_({
      ok: true,
      count: list.length,
      notices: list,
      kv: readKV_(),
      updatedAt: new Date().toISOString()
    });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var req = {};
    if (e && e.postData && e.postData.contents) req = JSON.parse(e.postData.contents);
    var action = req.action || 'create';

    if (action === 'kvSet') {
      var kv = setKV_(req.key, req.value);
      return json_({ ok: true, action: action, key: req.key, kv: kv, notices: readAll_() });
    }

    var n = req.notice || {};
    var sh = getSheet_();
    var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    var h = headerIndex_(sh);
    var nowIso = new Date().toISOString();
    var idCol = h.idx.id;
    var target = -1;
    if (sh.getLastRow() > 1) {
      var ids = sh.getRange(2, idCol + 1, sh.getLastRow() - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) {
        if (String(ids[i][0]) === String(n.id)) { target = i + 2; break; }
      }
    }
    if (action === 'delete') {
      if (target > 0) sh.deleteRow(target);
      return json_({ ok: true, action: action, notices: readAll_(), kv: readKV_() });
    }
    var row = rowFor_(headers, n, nowIso);
    if (target > 0) sh.getRange(target, 1, 1, headers.length).setValues([row]);
    else sh.appendRow(row);
    return json_({ ok: true, action: action, notices: readAll_(), kv: readKV_() });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/** 시트에 notices / kv 탭 머리글만 미리 만들고 싶을 때 한 번 실행 */
function setup() {
  getSheet_();
  getKV_();
}
`;
