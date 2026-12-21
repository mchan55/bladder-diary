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

// One entry per tab the app writes to. `name` is the tab name; `fields`
// maps request keys to the header text in row 1 and the value type.
var SHEETS = {
  diary: {
    name: 'Bladder Diary',
    fields: {
      void:    { header: 'Void (ml)',         type: 'num' },
      urgency: { header: 'Urgency (1-3)',     type: 'num' },
      drink:   { header: 'Drink',             type: 'str' },
      vol:     { header: 'Vol (ml)',          type: 'num' },
      bedwake: { header: 'Bed/Wake?',         type: 'str' },
      notes:   { header: 'Notes/Medications', type: 'str' }
    }
  },
  stats: {
    name: 'Stats',
    fields: {
      weight:  { header: 'Weight',  type: 'num' },
      hips:    { header: 'Hips',    type: 'num' },
      waist:   { header: 'Waist',   type: 'num' },
      ketosis: { header: 'Ketosis', type: 'num' },
      glu:     { header: 'Glu',     type: 'num' },
      notes:   { header: 'Notes',   type: 'str' }
    }
  }
};

// Header of the timestamp column on every tab.
var DATE_HEADER = 'Date';

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!checkToken_(p.token)) return json_({ ok: false, error: 'Unauthorized' });
  var tabs = {};
  Object.keys(SHEETS).forEach(function (key) {
    try {
      var t = getTab_(key);
      tabs[key] = { name: t.sheet.getName(), lastRow: lastDataRow_(t.sheet, t.cols) };
    } catch (err) {
      tabs[key] = { error: String(err && err.message || err) };
    }
  });
  return json_({ ok: true, tabs: tabs });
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
  var key = body.sheet || 'diary';
  var t = getTab_(key);
  var sheet = t.sheet, cols = t.cols;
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
  var width = sheet.getLastColumn();

  // Copy formatting (date format, borders, etc.) from the row above.
  if (row > 2) {
    sheet.getRange(row - 1, 1, 1, width)
      .copyTo(sheet.getRange(row, 1, 1, width), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  }

  sheet.getRange(row, cols.date).setValue(ts);
  var fields = SHEETS[key].fields;
  Object.keys(fields).forEach(function (k) {
    if (!cols[k]) return;
    var v = fields[k].type === 'num' ? num_(body[k]) : str_(body[k]);
    if (v !== '') sheet.getRange(row, cols[k]).setValue(v);
  });

  return { ok: true, row: row, ts: ts.getTime() };
}

// Deletes the given row only if its Date cell still matches the timestamp
// that was written, so a stale undo can never remove the wrong entry.
function undo_(body) {
  var t = getTab_(body.sheet || 'diary');
  var sheet = t.sheet;
  var row = Number(body.row);
  if (!row || row < 2 || row > sheet.getLastRow()) return { ok: false, error: 'Row not found' };
  var cell = sheet.getRange(row, t.cols.date).getValue();
  if (!(cell instanceof Date) || Math.abs(cell.getTime() - Number(body.ts)) > 1000) {
    return { ok: false, error: 'Row no longer matches; not deleted' };
  }
  sheet.deleteRow(row);
  return { ok: true, row: row };
}

function getTab_(key) {
  var cfg = SHEETS[key];
  if (!cfg) throw new Error('Unknown sheet "' + key + '"');
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(cfg.name);
  if (!sheet) throw new Error('Tab "' + cfg.name + '" not found');
  return { sheet: sheet, cols: columnMap_(sheet, cfg) };
}

function norm_(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function columnMap_(sheet, cfg) {
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(norm_);
  var map = {};
  var date = header.indexOf(norm_(DATE_HEADER));
  if (date < 0) throw new Error('Header "' + DATE_HEADER + '" not found in row 1 of "' + cfg.name + '"');
  map.date = date + 1;
  Object.keys(cfg.fields).forEach(function (k) {
    var idx = header.indexOf(norm_(cfg.fields[k].header));
    if (idx >= 0) map[k] = idx + 1;
  });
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
