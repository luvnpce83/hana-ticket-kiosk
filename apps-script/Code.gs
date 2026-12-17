// Hana Food Pantry ticket sheet
// Paste this into the Google Sheet's Extensions > Apps Script, change KEY, then Deploy > New deployment > Web app
// (Execute as: Me, Who has access: Anyone). Put the web app URL and the same KEY into the kiosk and the Oasis extension.
//
// One tab per distribution day (named like 2026-12-18):
//   No. | Time | Card | Case # | Served | Uploaded | Note
// The kiosk adds a row for every ticket. Volunteers tick "Served" when the person actually receives food.
// The Oasis extension uploads only ticked rows that have a case number, then fills "Uploaded".

const KEY = 'change-this-key';
const HEAD = ['No.', 'Time', 'Card', 'Case #', 'Served', 'Uploaded', 'Note'];
const COL = { n: 1, t: 2, card: 3, caseId: 4, served: 5, uploaded: 6, note: 7 };

function doGet(e) {
  const p = e.parameter || {};
  if (p.key !== KEY) return out_({ ok: false, error: 'wrong key' });
  const date = p.date || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return out_({ ok: false, error: 'bad date' });
  const sh = SpreadsheetApp.getActive().getSheetByName(date);
  if (!sh || sh.getLastRow() < 2) return out_({ ok: true, date, rows: [] });
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getDisplayValues();
  const served = sh.getRange(2, COL.served, sh.getLastRow() - 1, 1).getValues();
  const rows = vals.map((r, i) => ({
    row: i + 2, n: Number(r[0]), t: r[1], card: r[2], caseId: r[3] ? Number(r[3]) : null,
    served: served[i][0] === true, uploaded: r[5], note: r[6]
  })).filter(r => r.n);
  return out_({ ok: true, date, rows });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return out_({ ok: false, error: 'bad json' }); }
  if (body.key !== KEY) return out_({ ok: false, error: 'wrong key' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) return out_({ ok: false, error: 'bad date' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'tickets') return out_(addTickets_(body.date, body.tickets || []));
    if (body.action === 'uploaded') return out_(markUploaded_(body.date, body.n, body.caseId, body.text || ''));
    if (body.action === 'ping') return out_({ ok: true });
    return out_({ ok: false, error: 'unknown action' });
  } finally {
    lock.releaseLock();
  }
}

function daySheet_(date) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(date);
  if (sh) return sh;
  sh = ss.insertSheet(date, 0);
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange('A:D').setNumberFormat('@');   // keep times and numbers as typed
  sh.getRange('F:G').setNumberFormat('@');
  sh.setColumnWidth(COL.served, 70);
  return sh;
}

function addTickets_(date, tickets) {
  const sh = daySheet_(date);
  const last = sh.getLastRow();
  const have = new Set();
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, 3).getDisplayValues().forEach(r => have.add(r[0] + '|' + r[1] + '|' + r[2]));
  }
  const saved = [];
  tickets.forEach(t => {
    const k = String(t.n) + '|' + String(t.t) + '|' + String(t.card);
    if (!have.has(k)) {
      const row = sh.getLastRow() + 1;
      sh.getRange(row, 1, 1, 4).setValues([[String(t.n), String(t.t), String(t.card), t.caseId ? String(t.caseId) : '']]);
      sh.getRange(row, COL.served).insertCheckboxes();
      have.add(k);
    }
    saved.push(t.n);
  });
  return { ok: true, saved };
}

function markUploaded_(date, n, caseId, text) {
  const sh = SpreadsheetApp.getActive().getSheetByName(date);
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'no sheet for date' };
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues();
  for (let i = 0; i < vals.length; i++) {
    if (Number(vals[i][0]) === Number(n) && Number(vals[i][3]) === Number(caseId)) {
      sh.getRange(i + 2, COL.uploaded).setValue(text);
      return { ok: true, row: i + 2 };
    }
  }
  return { ok: false, error: 'row not found' };
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
