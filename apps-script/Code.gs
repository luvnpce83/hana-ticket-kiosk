// Hana Food Pantry ticket sheet
// Paste this into the Google Sheet's Extensions > Apps Script, change KEY, then Deploy > New deployment > Web app
// (Execute as: Me, Who has access: Anyone). Put the web app URL and the same KEY into the kiosk and the Oasis extension.
// After changing this code later: Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy (URL stays the same).
//
// One tab per year (named like 2026), one row per ticket:
//   Date | No. | Time | Card | Case # | Uploaded | Note
// The kiosk adds a row for every ticket. The Oasis extension uploads every row of the day that has a case number
// and nothing in "Uploaded", then fills "Uploaded". To leave someone out, delete their row before uploading.

const KEY = 'change-this-key';
const HEAD = ['Date', 'No.', 'Time', 'Card', 'Case #', 'Uploaded', 'Note'];
const COL = { date: 1, n: 2, t: 3, card: 4, caseId: 5, uploaded: 6, note: 7 };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.key !== KEY) return out_({ ok: false, error: 'wrong key' });
    if (!DATE_RE.test(p.date || '')) return out_({ ok: false, error: 'bad date' });
    const sh = book_().getSheetByName(p.date.slice(0, 4));
    if (!sh || sh.getLastRow() < 2) return out_({ ok: true, date: p.date, rows: [] });
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getDisplayValues()
      .map((r, i) => ({ row: i + 2, date: r[0], n: Number(r[1]), t: r[2], card: r[3], caseId: r[4] ? Number(r[4]) : null, uploaded: r[5], note: r[6] }))
      .filter(r => r.date === p.date && r.n);
    return out_({ ok: true, date: p.date, rows });
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  let body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out_({ ok: false, error: 'bad json' }); }
  if (body.key !== KEY) return out_({ ok: false, error: 'wrong key' });
  if (!DATE_RE.test(body.date || '')) return out_({ ok: false, error: 'bad date' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'ping') return out_({ ok: true, sheet: book_().getName() });
    if (body.action === 'tickets') return out_(addTickets_(body.date, body.tickets || []));
    if (body.action === 'uploaded') return out_(markUploaded_(body.date, body.n, body.caseId, body.text || ''));
    return out_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function book_() {
  const ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error('This script is not attached to a sheet. Open the sheet, then Extensions > Apps Script, and paste the code there.');
  return ss;
}

function yearSheet_(date) {
  const ss = book_();
  const name = date.slice(0, 4);
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name, 0);
  if (sh.getMaxColumns() > HEAD.length) sh.deleteColumns(HEAD.length + 1, sh.getMaxColumns() - HEAD.length);
  sh.getRange(1, 1, sh.getMaxRows(), HEAD.length).setNumberFormat('@');   // keep dates, times and numbers as typed
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

function addTickets_(date, tickets) {
  const sh = yearSheet_(date);
  const last = sh.getLastRow();
  const have = new Set();
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 4).getDisplayValues().forEach(r => have.add(r.join('|')));
  }
  const add = [];
  tickets.forEach(t => {
    const r = [date, String(t.n), String(t.t), String(t.card), t.caseId ? String(t.caseId) : '', '', ''];
    const k = r.slice(0, 4).join('|');
    if (!have.has(k)) { have.add(k); add.push(r); }
  });
  if (add.length) {
    const need = last + add.length - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), Math.max(need, 200));   // new rows keep the text format
    sh.getRange(last + 1, 1, add.length, HEAD.length).setValues(add);
  }
  return { ok: true, saved: tickets.map(t => t.n) };
}

function markUploaded_(date, n, caseId, text) {
  const sh = book_().getSheetByName(date.slice(0, 4));
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'no sheet for this year' };
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getDisplayValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (vals[i][0] === date && Number(vals[i][1]) === Number(n) && Number(vals[i][4]) === Number(caseId)) {
      sh.getRange(i + 2, COL.uploaded).setValue(text);
      return { ok: true, row: i + 2 };
    }
  }
  return { ok: false, error: 'row not found' };
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
