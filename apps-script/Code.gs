// BasinView newsletter sign-ups. Lives in a Google Sheet (Extensions > Apps Script), deployed as a web app.
// POST {email, frequency}        -> saves or updates the subscriber
// GET ?action=unsubscribe&e=&t=  -> unsubscribes (link in every email)
// GET ?action=list&key=LIST_KEY  -> active subscribers, for the GitHub sender only
var SHEET = 'Subscribers';
var FREQS = ['daily', 'weekly', 'monthly'];

function setup() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
  if (sh.getLastRow() === 0) sh.appendRow(['email', 'frequency', 'status', 'token', 'created', 'updated']);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('LIST_KEY')) props.setProperty('LIST_KEY', Utilities.getUuid().split('-').join(''));
  Logger.log('LIST_KEY: ' + props.getProperty('LIST_KEY'));
}

function sheet_() { return SpreadsheetApp.getActive().getSheetByName(SHEET); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doPost(e) {
  var d = {};
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'bad_request' }); }
  if (d.website) return json_({ ok: true });
  var email = String(d.email || '').trim().toLowerCase();
  var freq = String(d.frequency || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 200) return json_({ error: 'invalid_email' });
  if (FREQS.indexOf(freq) === -1) return json_({ error: 'invalid_frequency' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sh = sheet_();
    var rows = sh.getDataRange().getValues();
    var now = new Date();
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][0] === email) {
        sh.getRange(i + 1, 2, 1, 2).setValues([[freq, 'active']]);
        sh.getRange(i + 1, 6).setValue(now);
        return json_({ ok: true, frequency: freq });
      }
    }
    sh.appendRow([email, freq, 'active', Utilities.getUuid(), now, now]);
    return json_({ ok: true, frequency: freq });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  var p = e.parameter || {};
  if (p.action === 'list') {
    if (!p.key || p.key !== PropertiesService.getScriptProperties().getProperty('LIST_KEY')) return json_({ error: 'forbidden' });
    var subs = sheet_().getDataRange().getValues().slice(1).filter(function (r) { return r[2] === 'active'; })
      .map(function (r) { return { email: r[0], frequency: r[1], token: r[3] }; });
    return json_({ subscribers: subs });
  }
  if (p.action === 'unsubscribe') {
    var sh = sheet_();
    var rows = sh.getDataRange().getValues();
    var ok = false;
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][0] === String(p.e || '').toLowerCase() && rows[i][3] === p.t) {
        sh.getRange(i + 1, 3).setValue('unsubscribed');
        sh.getRange(i + 1, 6).setValue(new Date());
        ok = true;
      }
    }
    var msg = ok ? 'You have been unsubscribed from BasinView. You will not get any more briefings.' : 'This unsubscribe link is not valid or was already used.';
    return HtmlService.createHtmlOutput('<div style="font-family:Arial,sans-serif;max-width:480px;margin:60px auto;font-size:16px;line-height:1.5">' + msg + '</div>');
  }
  return json_({ ok: true });
}
