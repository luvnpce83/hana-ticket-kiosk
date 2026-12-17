// Hana Food Bank -> Oasis uploader
// Runs inside Oasis pages (lafb.oasisinsight.net). It does what a volunteer does in Barcode Mode:
// open the case, add the TEFAP and CFF barcodes, press Confirm Assistance. Then it checks that the case's
// "Date of Last Assistance" is today and writes the time into the sheet's Uploaded column.
// Progress is kept in this browser (localStorage), so it carries on after Oasis reloads the page.
(() => {
  if (window.top !== window || window.__hanaOasis) return;
  window.__hanaOasis = true;

  const STORE = "hana-oasis-uploader";
  const BARCODES = [{ id: 2, name: "TEFAP" }, { id: 50, name: "CFF" }];   // from My Agency > Barcodes
  const pad = n => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const clock = () => { const d = new Date(); let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${pad(d.getMinutes())} ${ap}`; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } };
  let st = load();
  st.cfg = Object.assign({ url: "", key: "", use: [2, 50] }, st.cfg || {});
  const save = () => { if (st.run) { st.run.tab = TAB; st.run.beat = Date.now(); } localStorage.setItem(STORE, JSON.stringify(st)); };
  // Only one Oasis tab may run an upload. A tab keeps its id across reloads (sessionStorage).
  const TAB = sessionStorage.getItem(STORE + "-tab") || Math.random().toString(36).slice(2);
  sessionStorage.setItem(STORE + "-tab", TAB);
  const otherTabRunning = () => { const s = load(); return !!(s.run && !s.run.stopped && !s.run.finished && s.run.tab && s.run.tab !== TAB && Date.now() - (s.run.beat || 0) < 30000); };

  // ---------- reading Oasis ----------
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  function lastAssistFrom(text) {
    const m = String(text).match(/Date of Last\s*Assistance:?\s*([A-Za-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/);
    if (!m) return /Date of Last\s*Assistance:?\s*None/i.test(text) ? "none" : "";
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    return mi < 0 ? "" : `${m[3]}-${pad(mi + 1)}-${pad(Number(m[2]))}`;
  }
  // Loads the Barcode Mode case screen without changing anything, and reads the case number and last assistance date.
  async function caseInfo(caseId) {
    const html = await fetch(`/cases/barcode/scan/?barcode_case_id=${caseId}&next_url=/bulletins/`, { credentials: "include" }).then(r => r.text());
    const doc = new DOMParser().parseFromString(html, "text/html");
    const idBox = doc.getElementById("id2_barcode_case_id");
    doc.querySelectorAll("script,style").forEach(s => s.remove());
    const text = doc.body ? doc.body.textContent.replace(/\s+/g, " ") : "";
    return { found: !!idBox && Number(idBox.value) === Number(caseId), last: lastAssistFrom(text) };
  }

  // ---------- the page's own Barcode Mode ----------
  const dlg = () => document.getElementById("dialog_container");
  const dlgOpen = () => { const d = dlg(); return !!d && d.style.visibility !== "hidden" && d.innerHTML.trim() !== ""; };
  const loading = () => { const l = document.getElementById("dialogLoading"); return !!l && l.style.visibility === "visible"; };
  const confirmBtn = () => document.getElementById("barcode_mode_confirm_assistance");
  const stagedIds = () => [...(dlg() ? dlg().querySelectorAll("input") : [])]
    .filter(i => /^id_barcode_\d+_id$/.test(i.id)).map(i => Number(i.value));
  async function waitFor(test, ms, what) {
    const end = Date.now() + ms;
    while (Date.now() < end) { try { if (test()) return true; } catch (e) {} await sleep(150); }
    throw new Error(`Timed out waiting for ${what}`);
  }
  async function openCase(caseId) {
    if (dlgOpen() && typeof window.closeDialog === "function") window.closeDialog();
    if (typeof window.resetTimeout === "function") { try { window.resetTimeout(); } catch (e) {} }
    window.openDialog("Scan Barcodes", "Loading...", `/cases/barcode/scan/?barcode_case_id=${caseId}`, null, false);
    await waitFor(() => { const b = document.getElementById("id2_barcode_case_id"); return dlgOpen() && b && Number(b.value) === Number(caseId); }, 20000, "the case to open");
  }
  async function addBarcode(id) {
    const link = [...dlg().querySelectorAll("a[onclick]")].find(a => a.getAttribute("onclick").includes(`#id_barcode_id').val('${id}')`));
    if (!link) throw new Error(`Barcode ${id} is not in this case's Available Barcodes`);
    const before = dlg().innerHTML;
    link.click();
    await waitFor(() => dlg().innerHTML !== before && !loading(), 20000, `barcode ${id} to be added`);
    await sleep(300);
  }

  // ---------- the sheet ----------
  async function sheetRows(date) {
    const u = new URL(st.cfg.url); u.searchParams.set("key", st.cfg.key); u.searchParams.set("date", date);
    const j = await fetch(u.toString()).then(r => r.json());
    if (!j.ok) throw new Error("Sheet: " + (j.error || "error"));
    return j.rows;
  }
  async function sheetMark(date, n, caseId, text) {
    try {
      const j = await fetch(st.cfg.url, { method: "POST", body: JSON.stringify({ action: "uploaded", key: st.cfg.key, date, n, caseId, text }) }).then(r => r.json());
      return !!j.ok;
    } catch (e) { return false; }
  }

  // ---------- running ----------
  function log(msg) { if (st.run) { st.run.log.push(`${clock()}  ${msg}`); st.run.log = st.run.log.slice(-60); save(); } render(); }
  function stop(msg) { if (st.run) { st.run.stopped = true; log(msg); } }

  async function step() {
    const run = st.run;
    if (!run || run.stopped || run.finished) return;
    if (otherTabRunning()) { setMsg("Another Oasis tab is uploading. Use that tab."); return; }
    save();   // heartbeat
    if (run.date !== today()) { stop("Stopped: the date changed. Oasis records assistance on today's date only."); return; }
    if (run.i >= run.queue.length) { run.finished = true; log(`Done. Uploaded ${run.ok}, already in Oasis ${run.already}, skipped ${run.skipped}.`); return; }
    const item = run.queue[run.i];
    const tag = `No. ${item.n} (C${item.caseId})`;
    const names = st.cfg.use.map(id => (BARCODES.find(b => b.id === id) || { name: id }).name).join(" + ");

    if (run.step === "confirming") {
      if (document.getElementById("signature_container")) { stop(`${tag}: Oasis is asking for a signature. Finish it by hand, then press Upload to go on.`); return; }
      let info = { last: "" };
      for (let k = 0; k < 8; k++) { info = await caseInfo(item.caseId); if (info.last === run.date) break; await sleep(1000); }
      if (info.last !== run.date) { stop(`${tag}: Confirm was pressed but Oasis does not show assistance today. Check this case by hand before going on.`); return; }
      const marked = await sheetMark(run.date, item.n, item.caseId, `✓ ${clock()} ${names}`);
      run.ok++; log(`${tag}: uploaded ${names}` + (marked ? "" : " (sheet not updated)"));
      run.i++; run.step = "open"; save();
      return next();
    }

    // step "open"
    let info;
    try { info = await caseInfo(item.caseId); } catch (e) { stop(`${tag}: could not reach Oasis (${e.message}).`); return; }
    if (!info.found && run.mode === "test") {
      st.run = null; st.lastTest = `${clock()} C${item.caseId}: case not found in Oasis.`; save(); render(); return;
    }
    if (!info.found) {
      run.skipped++; log(`${tag}: case not found in Oasis, skipped.`);
      await sheetMark(run.date, item.n, item.caseId, "not found in Oasis");
      run.i++; save(); return next();
    }
    if (info.last === run.date && run.mode !== "test") {
      run.already++; log(`${tag}: already has assistance today, skipped.`);
      await sheetMark(run.date, item.n, item.caseId, `already in Oasis today (${clock()})`);
      run.i++; save(); return next();
    }
    try {
      await openCase(item.caseId);
      // If Oasis kept barcodes from an interrupted try, do not add them twice.
      for (const id of st.cfg.use) if (!stagedIds().includes(id)) await addBarcode(id);
    } catch (e) { stop(`${tag}: ${e.message}. Nothing was confirmed.`); return; }
    const staged = stagedIds();
    const btn = confirmBtn();
    if (run.mode === "test") {
      st.run = null; save();
      st.lastTest = `${clock()} ${tag}: opened, added ${names}` + (staged.length ? ` (Oasis shows barcodes ${staged.join(", ")})` : "") +
        `, Confirm button ${btn ? "found" : "NOT found"}. Cancelled, nothing saved.`;
      save();
      const cancel = document.getElementById("barcode_mode_cancel");
      if (cancel) cancel.click(); else if (window.closeDialog) window.closeDialog();
      render(); return;
    }
    if (!btn) { stop(`${tag}: no Confirm Assistance button after adding ${names}. Nothing was confirmed.`); return; }
    run.step = "confirming"; save();
    btn.click();
    // Oasis may reload the page here; if it does, this script starts again and carries on from "confirming".
    try { await waitFor(() => !confirmBtn() || !dlgOpen() || document.getElementById("signature_container"), 20000, "Oasis to save"); } catch (e) {}
    await sleep(500);
    return step();
  }
  async function next() { render(); await sleep(700); return step(); }

  async function loadToday() {
    if (!st.cfg.url || !st.cfg.key) { showSettings(true); setMsg("Enter the sheet URL and key first."); return; }
    setMsg("Loading…");
    try {
      const rows = await sheetRows(today());
      const seen = new Set();
      const ready = [];
      // Everyone who got a ticket with a card is uploaded. To leave someone out, delete their row in the sheet first.
      rows.forEach(r => { if (r.caseId && !r.uploaded && !seen.has(r.caseId)) { seen.add(r.caseId); ready.push({ n: r.n, caseId: r.caseId }); } });
      st.loaded = {
        date: today(), ready,
        total: rows.length,
        done: rows.filter(r => r.uploaded).length,
        byHand: rows.filter(r => !r.caseId).length
      };
      save(); setMsg(""); render();
    } catch (e) { setMsg("Could not load the sheet: " + (e.message || e)); }
  }
  function start(mode) {
    const L = st.loaded && st.loaded.date === today() ? st.loaded : null;
    if (!st.cfg.use.length) { setMsg("Pick at least one barcode."); return; }
    let queue;
    if (mode === "test" && (!L || !L.ready.length)) {
      // Before the sheet has anything (for example on setup day), test with any case number. Nothing is saved.
      const c = Number(String(prompt("Case number to test with (for example 246762). Nothing will be saved.") || "").replace(/\D/g, ""));
      if (!c) return;
      queue = [{ n: 0, caseId: c }];
    } else if (!L || !L.ready.length) { setMsg("Press Load today first."); return; }
    else queue = mode === "test" ? L.ready.slice(0, 1) : L.ready;
    if (mode === "real" && !confirm(`Upload ${queue.length} households to Oasis as ${st.cfg.use.map(id => BARCODES.find(b => b.id === id).name).join(" + ")} for today?`)) return;
    st.run = { mode, date: today(), queue, i: 0, step: "open", ok: 0, already: 0, skipped: 0, log: [], stopped: false, finished: false };
    if (mode === "real") st.loaded = null;    // the sheet changes as rows are marked; load again next time
    save(); log(mode === "test" ? "Test with the first household (nothing will be saved)…" : `Uploading ${queue.length}…`);
    step();
  }

  // ---------- panel ----------
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;";   // left: Oasis's help chat sits bottom right
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
  <style>
    .box{font:14px/1.4 system-ui,sans-serif;background:#fff;color:#1d1d1b;border:1px solid #888;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.25);width:340px;padding:12px 14px}
    .hd{display:flex;justify-content:space-between;align-items:center;font-weight:700;cursor:pointer}
    button{font:inherit;padding:6px 10px;border-radius:8px;border:1px solid #1d1d1b;background:#fff;cursor:pointer;margin:3px 4px 3px 0}
    button.go{background:#1d1d1b;color:#fff} button:disabled{opacity:.4;cursor:default}
    .muted{color:#6b6860;font-size:12px} .err{color:#9b2c2c} .ok{color:#1f7a4d}
    input[type=text]{width:100%;box-sizing:border-box;font:inherit;padding:5px;border:1px solid #bbb;border-radius:6px;margin:2px 0 6px}
    .log{max-height:160px;overflow:auto;background:#f6f4ef;border-radius:8px;padding:6px;font-size:12px;white-space:pre-wrap;margin-top:6px}
    .hide{display:none}
  </style>
  <div class="box">
    <div class="hd" id="hd"><span>Food Bank → Oasis</span><span id="min">–</span></div>
    <div id="body">
      <div id="sum" class="muted"></div>
      <div><button id="load">Load today</button><button id="test">Test 1 (no save)</button></div>
      <div><label><input type="checkbox" id="b2"> TEFAP</label> &nbsp; <label><input type="checkbox" id="b50"> CFF</label></div>
      <div><button id="go" class="go">Upload</button><button id="stop">Stop</button></div>
      <div id="msg" class="err"></div>
      <div id="test-res" class="muted"></div>
      <div id="log" class="log hide"></div>
      <div class="muted"><a href="#" id="set">Settings</a></div>
      <div id="settings" class="hide">
        <div class="muted">Sheet web app URL</div><input type="text" id="url">
        <div class="muted">Sheet key</div><input type="text" id="key">
        <button id="saveSet">Save</button>
      </div>
    </div>
  </div>`;
  document.body.appendChild(host);
  const $ = id => root.getElementById(id);
  function setMsg(t) { $("msg").textContent = t; }
  function showSettings(on) { $("settings").classList.toggle("hide", !on); $("url").value = st.cfg.url; $("key").value = st.cfg.key; }
  function render() {
    const L = st.loaded && st.loaded.date === today() ? st.loaded : null;
    const run = st.run;
    $("sum").textContent = L
      ? `${L.date}: ${L.total} tickets · ready ${L.ready.length} · already uploaded ${L.done} · no card ${L.byHand} (do on the tablet)`
      : `${today()}: press Load today.`;
    const running = !!run && !run.stopped && !run.finished;
    $("go").textContent = run && run.stopped && !run.finished ? `Continue (${run.queue.length - run.i} left)` : `Upload${L ? " " + L.ready.length : ""}`;
    $("go").disabled = running || (!(L && L.ready.length) && !(run && run.stopped && !run.finished));
    $("test").disabled = running;
    $("load").disabled = running;
    $("stop").disabled = !running;
    $("b2").checked = st.cfg.use.includes(2); $("b50").checked = st.cfg.use.includes(50);
    $("test-res").textContent = st.lastTest ? "Last test: " + st.lastTest : "";
    $("log").classList.toggle("hide", !run);
    if (run) { $("log").textContent = run.log.join("\n"); $("log").scrollTop = 1e6; }
  }
  $("hd").onclick = () => { const b = $("body"); b.classList.toggle("hide"); $("min").textContent = b.classList.contains("hide") ? "+" : "–"; };
  $("set").onclick = e => { e.preventDefault(); showSettings($("settings").classList.contains("hide")); };
  $("saveSet").onclick = () => { st.cfg.url = $("url").value.trim(); st.cfg.key = $("key").value.trim(); save(); showSettings(false); setMsg(""); };
  const pick = () => { st.cfg.use = [2, 50].filter(id => $("b" + id).checked); save(); };
  $("b2").onchange = pick; $("b50").onchange = pick;
  $("load").onclick = () => { st.run = st.run && !st.run.finished && !st.run.stopped ? st.run : null; save(); loadToday(); };
  $("test").onclick = () => start("test");
  $("go").onclick = () => {
    if (st.run && st.run.stopped && !st.run.finished) { st.run.stopped = false; log("Continuing…"); step(); return; }
    start("real");
  };
  $("stop").onclick = () => stop("Stopped by hand. Press Continue to go on.");

  render();
  // Carry on after Oasis reloaded the page in the middle of an upload (only in the tab that was running it).
  if (st.run && !st.run.stopped && !st.run.finished && (!st.run.tab || st.run.tab === TAB || !otherTabRunning())) setTimeout(step, 1200);
  window.__hanaOasisTest = { lastAssistFrom, caseInfo };
})();
