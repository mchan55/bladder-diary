/**
 * Bladder Diary – Google Apps Script backend.
 *
 * Paste this into the Apps Script editor bound to the diary spreadsheet
 * (Extensions > Apps Script), set the TOKEN script property, and deploy
 * as a Web app. See README.md for step-by-step instructions.
 *
 * Columns are located by their header text in row 1, so column order does
 * not matter. Header matching ignores case, spaces and punctuation.
 */

// Name of the tab to write to. Set to '' to use the first tab.
var SHEET_NAME = 'Bladder Diary';

// Header text expected in row 1 (normalized before matching).
var HEADERS = {
  date: 'Date',
  void: 'Void (ml)',
  urgency: 'Urgency (1-3)',
  drink: 'Drink',
  vol: 'Vol (ml)',
  bedwake: 'Bed/Wake?',
  notes: 'Notes/Medications'
};

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!checkToken_(p.token)) return json_({ ok: false, error: 'Unauthorized' });
  var sheet = getSheet_();
  return json_({ ok: true, sheet: sheet.getName(), lastRow: lastDataRow_(sheet, columnMap_(sheet)) });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Invalid JSON' });
  }
  if (!checkToken_(body.token)) return json_({ ok: false, error: 'Unauthorized' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'undo') return json_(undo_(body));
    return json_(append_(body));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function append_(body) {
  var sheet = getSheet_();
  var cols = columnMap_(sheet);
  var last = lastDataRow_(sheet, cols);
  var ts = body.ts ? new Date(Number(body.ts)) : new Date();

  // Idempotency: if a retry re-sends an entry that was already written
  // (response lost in transit), return the existing row instead of duplicating.
  if (last >= 2) {
    var prev = sheet.getRange(last, cols.date).getValue();
    if (prev instanceof Date && Math.abs(prev.getTime() - ts.getTime()) < 1000) {
      return { ok: true, row: last, ts: prev.getTime(), duplicate: true };
    }
  }
  var row = last + 1;

  var values = {
    date: ts,
    void: num_(body.void),
    urgency: num_(body.urgency),
    drink: str_(body.drink),
    vol: num_(body.vol),
    bedwake: str_(body.bedwake),
    notes: str_(body.notes)
  };

  // Copy formatting (date format, borders, etc.) from the row above.
  if (row > 2) {
    sheet.getRange(row - 1, 1, 1, sheet.getLastColumn())
      .copyTo(sheet.getRange(row, 1, 1, sheet.getLastColumn()), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  }

  Object.keys(values).forEach(function (k) {
    if (values[k] !== '' && values[k] !== null && cols[k]) {
      sheet.getRange(row, cols[k]).setValue(values[k]);
    }
  });

  return { ok: true, row: row, ts: ts.getTime() };
}

// Deletes the given row only if its Date cell still matches the timestamp
// that was written, so a stale undo can never remove the wrong entry.
function undo_(body) {
  var sheet = getSheet_();
  var cols = columnMap_(sheet);
  var row = Number(body.row);
  if (!row || row < 2 || row > sheet.getLastRow()) return { ok: false, error: 'Row not found' };
  var cell = sheet.getRange(row, cols.date).getValue();
  if (!(cell instanceof Date) || Math.abs(cell.getTime() - Number(body.ts)) > 1000) {
    return { ok: false, error: 'Row no longer matches; not deleted' };
  }
  sheet.deleteRow(row);
  return { ok: true, row: row };
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
  if (!sheet) throw new Error('Sheet "' + SHEET_NAME + '" not found');
  return sheet;
}

function norm_(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function columnMap_(sheet) {
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(norm_);
  var map = {};
  Object.keys(HEADERS).forEach(function (k) {
    var idx = header.indexOf(norm_(HEADERS[k]));
    if (idx >= 0) map[k] = idx + 1;
  });
  if (!map.date) throw new Error('Header "' + HEADERS.date + '" not found in row 1');
  return map;
}

// Last row with a value in the Date column (ignores pre-formatted empty rows).
function lastDataRow_(sheet, cols) {
  var last = sheet.getLastRow();
  if (last < 2) return 1;
  var vals = sheet.getRange(1, cols.date, last, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (vals[i][0] !== '' && vals[i][0] !== null) return i + 1;
  }
  return 1;
}

function checkToken_(t) {
  var expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
  return !!expected && t === expected;
}

function num_(v) {
  if (v === undefined || v === null || v === '') return '';
  var n = Number(v);
  return isNaN(n) ? '' : n;
}

function str_(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
