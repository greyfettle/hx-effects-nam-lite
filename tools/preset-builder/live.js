// live.js - live editing for the preset builder. Loaded after the builder's own script, whose top-level
// names (state, render, save, fwTable, fwValues, loadFromBlob, buildSpec, ...) it uses.
//
// Live on: one USB session stays open. The editor opens the preset running on the unit; after that every knob move and
// block on/off goes to the unit at once as the unit's own "live" requests (type 6: op 30 knob, op 41 on/off;
// docs/hxedit-preset-format.md, "On the wire"). Block structure goes live too, with HX Edit's requests
// ("Live requests" there, captures 2026-12-10 and 2026-12-12): op 40 new model in place, op 39 add, op 28 clear, op 43 move, op 46/47 split/merge, op 30 with
// 29: False for Trails, op 30 at places 11/21 for the split/merge knobs; after them the unit is read back and compared.
// Footswitches (op 56/57), controllers (op 37, their min/max op 65/66), MIDI bypass (op 37) and snapshot bypass (op 102)
// go live as well, and so does the tempo (op 25; its box is tempo.js's). What can't (swapping two blocks, snapshots and the knobs they change, a cab's Mic, loopers) waits
// for "Apply to unit": the preset is written to its slot, read back and loaded, as Send does it.
// Changes made on the unit come back into the editor: on/off, block selection and preset changes are announced by the
// unit; knob moves aren't, so the running preset is read once a second while nothing waits to be sent. "Save to slot" keeps the live edits on the unit (op 71, as HX Edit saves).
// While live, the builder's other unit actions (Unit presets, Send, IR list) run inside the open session.
(function init() {
  "use strict";
  // the builder loads flasher.js itself once the page has started: wait for it
  if (!window.FLASHER || !window.PRESET) { setTimeout(init, 100); return; }

  const originalSession = FLASHER.irSession;
  const L = {
    on: false, ready: false, stop: false, api: null,
    jobs: [], pending: new Map(), ops: [], adopt: new Map(), touched: new Set(), snaps: new Set(),   // adopt: place -> take the unit's footswitch too               // ops: structure changes, in order, sent before pending knobs
    base: null, slot: null, structural: false, outOfSync: false, busy: false, msg: "",
    // following the unit: it announces on/off, block selection and preset changes, but not knob moves, so the running
    // preset is read every pollMs while nothing is queued (reads only; the baseline moves with the editor, so nothing
    // read from the unit is sent back to it)
    follow: true, pollMs: 1000, pollAt: 0, lastBlob: null, editSeq: 0, lastEdit: 0, following: false,
    debug: false,
  };
  window.HXLIVE = L;                                       // for the browser's console

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const hex = b => Array.from(b.slice(0, 48), x => x.toString(16).padStart(2, "0")).join("") + (b.length > 48 ? "…" : "");
  const show = v => JSON.stringify(v, (k, x) => x instanceof Uint8Array ? (x.length > 40 ? `<${x.length} bytes>` : txtOrHex(x)) : x);
  const txtOrHex = x => /^[\x20-\x7e]*\0?$/.test(String.fromCharCode(...x)) ? String.fromCharCode(...x).replace(/\0$/, "") : hex(x);
  // the wire log: in the browser's console, with HXLIVE.debug = true
  function log(m) { if (L.debug) console.log("[live] " + new Date().toISOString().slice(11, 23) + " " + m); }
  const slotName = n => n == null ? "?" : `${Math.floor(n / 4) + 1}${"ABCD"[n % 4]}`;
  const txt = x => (x instanceof Uint8Array ? new TextDecoder().decode(x) : String(x ?? "")).replace(/\0[\s\S]*$/, "");
  const isPreset = b => b && b.length > 10 && String.fromCharCode(...b.slice(1, 9)) === "l6-helix";

  // ---------- one request with float32 values (flasher.js's encoder takes integers only) ----------
  async function request(api, op, args, typ = 6, acceptWorking = false, quiet = false) {
    const rid = api.id++;
    const body = PRESET.encode(PRESET.M([102, rid], [100, op], [101, args]));
    const msg = new Uint8Array(8 + body.length), v = new DataView(msg.buffer);
    v.setUint16(0, 1, true); v.setUint16(2, typ, true); v.setUint32(4, body.length, true);
    msg.set(body, 8);
    if (!quiet) log(`→ t${typ} op ${op} #${rid} ${hex(body)}`);
    await api.ch.send(msg);
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      const hd = await api.ch.recv(8, 15), hv = new DataView(hd.buffer, hd.byteOffset, 8);
      const t = hv.getUint16(2, true), m = FLASHER.mpDecode(await api.ch.recv(hv.getUint32(4, true), 15));
      if (!quiet || !(m && m[102] === rid)) log(`← t${t} ${show(m)}`);
      if (t !== 4 && m && m[102] === rid) {
        if (m[103] === 1 && !acceptWorking) continue;
        return { status: m[103], result: m[104] };
      }
      if (t === 4 && m && m[106] && m[106][102] === rid) return { status: m[106][103], result: m[106][104] };
    }
    log(`✗ no answer to op ${op} #${rid}`);
    throw new Error(`no answer to live request ${op}`);
  }

  // Notifications (the second connection) pile up while live: take the complete ones off. They go in the debug log
  // (repeats counted, not repeated), which is how changes made on the unit itself were decoded.
  function drainNotes(ch) {
    while (ch && ch.rx.length >= 8) {
      const v = new DataView(ch.rx.buffer, ch.rx.byteOffset, 8), n = v.getUint32(4, true);
      if (ch.rx.length < 8 + n) break;
      let m = null;
      try { m = FLASHER.mpDecode(ch.rx.slice(8, 8 + n)); } catch (e) { /* not msgpack */ }
      const line = `notification t${v.getUint16(2, true)} ${show(m)}`;
      // the count is logged when a different notification comes, which can be minutes later: it says over how long,
      // or a steady stream (kind 22, about ten a second) reads as a burst (2026-12-12)
      if (line === L.lastNote) L.noteRepeats = (L.noteRepeats || 0) + 1;
      else {
        if (L.noteRepeats) log(`(the notification above came ${L.noteRepeats} more times in ${((Date.now() - L.noteAt) / 1000).toFixed(1)} s)`);
        L.noteRepeats = 0; L.lastNote = line; L.noteAt = Date.now(); log(line);
      }
      try { onNote(m); } catch (e) { log("notification handling failed: " + e.message); }
      ch.rx = ch.rx.slice(8 + n);
    }
  }

  // ---------- the sessions ----------
  // Live requests run in one long session. Inside it the unit stopped answering ordinary (type 2) requests such as
  // reading a slot (2026-12-08), so the builder's own unit actions and Apply pause it: the live session closes, the
  // action runs in a fresh session exactly as it does without live editing, then the live session opens again.
  function run(fn) {
    return new Promise((resolve, reject) => { L.jobs.push({ fn, resolve, reject }); });
  }
  const usbOpts = () => ({ usb: navigator.usb, log: () => {} });
  // a new session's notification connection can get leftovers of the last session (a notification still on its way
  // when it closed) in place of its open answer: "unexpected notification service answer" (desktop Chrome,
  // 2026-12-12). It fails before anything is sent to the unit, so the session is simply opened again (flasher.js
  // waits 1.5 s between sessions)
  async function session(fn) {
    for (let tries = 1; ; tries++) {
      try { return await originalSession(usbOpts(), fn); }
      catch (e) {
        if (tries >= 3 || !/unexpected notification service answer/.test(e.message)) throw e;
        log(`opening a session: ${e.message}; trying again`);
      }
    }
  }
  // for globals.js: fn(api) in the live session while that's on (its requests are type 6 too), else in one of its own
  L.unit = fn => L.on ? run(fn) : session(fn);
  L.request = request;
  function openLive() {
    L.stop = false;
    L.session = session(loop);
    L.session.catch(e => {
      if (L.pausing) return;
      status("Live editing stopped: " + e.message + (typeof usbHint === "function" ? usbHint(e) : ""));
    }).finally(() => { if (!L.pausing) off(true); });
    return L.session;
  }
  // the same session again, when the unit has stopped answering in it
  async function reopen() {
    L.pausing = true; L.ready = false; L.stop = true;
    await L.session.catch(() => {});
    await new Promise(r => setTimeout(r, 50));             // openLive's own end-of-session handler runs before pausing ends
    L.pausing = false;
    if (!L.on) throw new Error("Live editing stopped");
    openLive();
  }
  let pauseChain = Promise.resolve();
  function paused(fn, what) {
    const go = async () => {
      if (!L.on) return session(fn);
      L.pausing = true; L.ready = false; L.pending.clear(); L.ops.length = 0; L.adopt.clear(); L.snaps.clear(); L.verify = false; L.selSent = null; bar();
      log(`pausing the live session for ${what}`);
      L.stop = true;
      await L.session.catch(() => {});
      let result, error = null;
      try { result = await session(fn); log(`${what}: done`); }
      catch (e) { error = e; log(`${what}: failed: ${e.message}`); }
      L.pausing = false;
      if (L.on) {
        openLive();
        try { await run(afterExternal); }
        catch (e) { status("Couldn't check the unit: " + e.message); }
      }
      if (error) throw error;
      return result;
    };
    const p = pauseChain.then(go, go);
    pauseChain = p.catch(() => {});
    return p;
  }
  async function loop(api) {
    L.api = api;
    let last = Date.now();
    try {
      while (!L.stop) {
        // nothing in this loop waits this long without an answer: the app was in the background, and the unit's messages
        // weren't acknowledged meanwhile (worth knowing when a "no reply" follows)
        if (Date.now() - last > 20000) log(`the app was paused for about ${Math.round((Date.now() - last) / 1000)} s`);
        last = Date.now();
        const job = L.jobs.shift();
        if (job) {
          try { job.resolve(await job.fn(api)); }
          catch (e) { log("failed: " + e.message); job.reject(e); if (e.code === "gone") throw e; }
          continue;
        }
        if ((L.pending.size || L.ops.length || L.verify) && L.ready) { await flush(api); continue; }
        if (L.follow && L.ready && !L.structural && Date.now() >= L.pollAt) { L.pollAt = Date.now() + L.pollMs; await follow(api); continue; }
        await api.ch.pump(30);                             // keeps the connection acknowledged and heartbeating
        drainNotes(api.notes);
      }
    } catch (e) {
      log("session ended: " + e.message);
      throw e;
    } finally {
      L.api = null;
      for (const j of L.jobs.splice(0)) j.reject(new Error("Live editing stopped"));
    }
  }

  // what the unit announces (2026-12-08 capture): 39 block selected {98 place}, 49 on/off {59, 98}, 8 then 4 preset
  // selected / loaded {107, 108 index}; 22 with 68:9 a state value {118 id, 119 value} (118:21 edit mode). Knob moves on
  // the unit send nothing, which is why the running preset is also polled.
  function onNote(m) {
    if (!m || !L.follow) return;
    const kind = m[105], d = m[106] && m[106][106];
    if (kind === 49 || kind === 8 || kind === 4) L.pollAt = 0;          // read the unit at once
    if (kind === 22 && d && d[118] === 16) {                            // the tempo (118: 16)
      L.pollAt = 0; L.lastBlob = null;
      // the unit isn't read while changes wait for Apply: take the tempo from here, or Apply would put the old one back
      if (L.ready && L.structural && Date.now() - L.lastEdit > 2000 && typeof d[119] === "number" && !sameVal(d[119], state.snaps.bpm ?? null)) {
        const sn = state.snaps, old = sn.bpm;
        takeTempo(d[119], sn.bpms && sn.bpms.map((x, k) => k === sn.cur || sameVal(x, old) ? d[119] : x));
      }
    }
    // a selection made on the unit; the unit also announces one after the editor's own changes (a move, an add), and
    // following that could move the editor's selection off the empty place just picked (2026-12-10): skip those
    const ours = Date.now() - Math.max(L.lastEdit, L.lastSent || 0) < 2000;
    if (kind === 39 && d && typeof d[98] === "number") L.selSent = d[98];      // what the unit has selected now
    if (kind === 39 && d && typeof d[98] === "number" && L.ready && !ours) selectPlace(d[98]);
  }
  // the editor's selected block -> the unit (op 78); also once after each read, because the unit can't be asked which
  // block it has selected (L.selSent null): from then on both show the same block
  function syncSel() {
    const sl = state.sel, b = sl && !sl.flow && state.rows[sl.row] && state.rows[sl.row][sl.slot];
    const pos = b ? (sl.row ? 12 : 1) + sl.slot : null;
    if (!L.on || !L.ready || L.following || L.applying || pos == null || pos === L.selSent) return;
    L.selSent = pos;
    L.ops.push({ op: 78, args: PRESET.M([98, pos]), what: `select place ${pos}` }); log(`queue select place ${pos}`);
  }
  function selectPlace(pos) {
    const row = pos >= 12 ? 1 : 0, slot = pos - (row ? 12 : 1);
    if (!state.rows[row] || !state.rows[row][slot]) return;
    if (state.sel && state.sel.row === row && state.sel.slot === slot) return;
    state.sel = { row, slot };
    L.following = true;
    try { render(); } finally { L.following = false; }
  }
  const sameVal = (a, b) => typeof a === "number" && typeof b === "number"
    ? Math.fround(a) === Math.fround(b) || (Number.isNaN(a) && Number.isNaN(b)) : JSON.stringify(a) === JSON.stringify(b);
  // what differs between two models' blocks, as log text ([] when they match). skip(x, i): a knob not to compare
  function blockDiffs(a, b, skip = () => false) {
    const out = [];
    for (const [pos, x] of a) {
      const y = b.get(pos);
      if (!y || y.name !== x.name) { out.push(`place ${pos} is ${x.name}`); continue; }
      if (x.on !== y.on) out.push(`place ${pos} ${x.on ? "on" : "off"}`);
      (x.vals || []).forEach((v, i) => { if (!sameVal(v, y.vals[i]) && !skip(x, i)) out.push(`place ${pos} knob ${i + 1} ${v}`); });
    }
    for (const pos of b.keys()) if (!a.has(pos)) out.push(`place ${pos} removed`);
    return out;
  }
  function takeTempo(bpm, bpms) {
    if (!sameVal(bpm, L.base.tempo)) log(`from the unit: tempo ${bpm}`);
    state.snaps.bpm = bpm; state.snaps.bpms = bpms || undefined;
    L.base.tempo = bpm;
    const was = L.following;
    L.following = true;
    try { if (window.TEMPO) TEMPO.show(); save(); } finally { L.following = was; }
  }
  // the editor <- changes made on the unit
  async function follow(api) {
    const seq = L.editSeq;
    let cur;
    try { cur = await readCurrent(api, true); } catch (e) { log("following the unit: " + e.message); return; }
    if (!L.ready || L.applying || L.pending.size || L.ops.length || seq !== L.editSeq || Date.now() - L.lastEdit < 1500) return;  // try again next time
    const same = L.lastBlob && cur.index === L.slot && cur.blob.length === L.lastBlob.length && cur.blob.every((x, i) => x === L.lastBlob[i]);
    if (same) return;
    L.lastBlob = cur.blob;
    const newPreset = cur.index !== L.slot;
    const u = modelOf(cur.blob);
    if (!newPreset && u.m.tempo != null && u.tempos !== temposOf(state)) {   // on its own: it needs no redraw and never an Apply
      takeTempo(...JSON.parse(u.tempos));
    }
    const diffs = blockDiffs(u.m.blocks, L.base.blocks);
    if (!newPreset && !u.r.moved && u.m.sig === L.base.sig && !diffs.length) return;   // nothing the editor shows
    if (L.structural || u.r.moved) {
      log(`the unit changed (${newPreset ? "now " + slotName(cur.index) : diffs.join(", ") || "structure"}) while the editor has changes it hasn't applied`);
      L.ready = false; L.outOfSync = true; L.slot = cur.index;
      status(`The unit changed: it runs ${slotName(cur.index)} ${cur.name}. Re-read it, or Apply the editor to it.`);
      return;
    }
    log(newPreset ? `the unit loaded ${slotName(cur.index)} ${cur.name}` : `from the unit: ${diffs.join(", ") || "routing/settings"}`);
    const sel = state.sel, name = state.name;
    L.following = true; L.ready = false;
    try {
      loadFromBlob(cur.blob);
      state.unitSlot = cur.index;
      state.name = newPreset ? cur.name : name;
      if (!newPreset && sel && state.rows[sel.row] && state.rows[sel.row][sel.slot]) state.sel = sel;
      render();
      if (newPreset) ui.cleanSig = editorSig();
      L.base = model(); L.slot = cur.index; L.structural = false; L.why = ""; L.outOfSync = false;
    } finally { L.following = false; L.ready = true; }
    if (newPreset) status(`Live: ${slotName(cur.index)} ${cur.name}`); else bar();
  }

  // ---------- what the editor holds, by unit position (path A 1..9, path B 12..20) ----------
  // a block's controller assignments: knob index -> [source, min, max, cc] (op 37 sends these live), and what stays
  // "not live" with MIDI bypass and snapshot bypass: snapshot-controlled knobs (their values live in the snapshots)
  function ctlsOf(m, b) {
    const ctls = {}, snap = {};
    for (const [sid, c] of Object.entries(b.ctl || {})) {
      const p = m.params.find(q => q.symbolicID === sid), ki = p && fwKnobIndex(b, p);
      if (ki == null) continue;
      if (c.src === "snapshots") snap[sid] = c.vals;
      else ctls[ki] = [c.src, c.min, c.max, c.src === "midi" ? c.cc : null];
    }
    const f32 = (k, x) => typeof x === "number" ? Math.fround(x) : x;
    return { ctls: JSON.stringify(ctls, f32), ctlMap: ctls,
             extra: JSON.stringify([b.midiCC ?? null, b.snapBypass === false, Object.keys(snap).length ? snap : null], f32) };
  }
  const ctl = b => Object.fromEntries(Object.entries(b.ctl || {}).map(([k, c]) => [k, [c.src, c.min, c.max, c.cc]]));
  // what onEdit sends live itself (the rest of the signature changing makes the preset "not live")
  const LIVE_PARTS = ["the blocks", "the split", "the merge", "the split's settings", "the merge's settings",
                      "footswitches", "MIDI bypass", "snapshot bypass", "controllers"];
  function model() {
    const t = fwTable(), blocks = new Map(), pathB = state.rows[1] && state.rows[1].some(Boolean);
    state.rows.forEach((row, r) => row.forEach((b, s) => {
      if (!b) return;
      const pos = (r ? 12 : 1) + s, m = byId[b.model], name = fwName(m, b.stereo);
      if (!name || !t || !t[name]) { blocks.set(pos, { name: "?" + b.model }); return; }
      const fwm = t[name];
      blocks.set(pos, { name, vals: fwValues(m, b, fwm), types: fwm[2].map(p => p[1]), n: fwm[2].length,
        on: !!b.enabled, short: isShortLooper(b), pid: fwm[0], btype: fwm[1],
        // what goes with the block when it moves, and must be plain on a block added live
        fs: b.fs || null,                                // footswitch 1..6 (op 56/57 send it live)
        ...ctlsOf(m, b) });
    }));
    const parts = {
      "the blocks": [...blocks].map(([p, x]) => [p, x.name]),
      // with path B empty the unit ignores moves of the split and merge (2026-12-10: split 1 stayed 1, merge 9 refused)
      "the split": pathB ? state.split : null, "the merge": pathB ? state.merge : null,
      "the split's settings": state.splitBlock, "the merge's settings": state.mergeBlock,
      "the snapshot": state.snaps.cur, "snapshot names": state.snaps.names, "the firmware choice": state.build,
      "footswitches": state.rows.map(row => row.map(b => b && b.fs)),
      "MIDI bypass": state.rows.map(row => row.map(b => b && b.midiCC)),
      "snapshot bypass": state.rows.map(row => row.map(b => b && b.snapBypass)),
      "controllers": state.rows.map(row => row.map(b => b && ctl(b))),
    };
    const f32 = (k, x) => typeof x === "number" ? Math.fround(x) : x;
    const sigs = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, JSON.stringify(v, f32)]));
    return { blocks, tempo: state.snaps.bpm ?? null, sig: JSON.stringify(sigs), sigs, split: pathB ? state.split : null, merge: pathB ? state.merge : null,
             flow: { split: flowValues("split"), merge: flowValues("merge") } };
  }
  const temposOf = s => JSON.stringify([s.snaps.bpm ?? null, s.snaps.bpms || null]);   // the preset's and the snapshots' (tempo.js)
  // the model of a preset blob, without touching the editor: loadFromBlob works on the builder's global state, so it
  // gets a copy for the length of the call (the editor's own objects, which its knobs hold on to, stay as they are)
  function modelOf(blob) {
    const saved = state;
    state = JSON.parse(JSON.stringify(saved));
    try { const r = loadFromBlob(blob); return { m: model(), r, rows: state.rows, tempos: temposOf(state) }; }
    finally { state = saved; }
  }

  // ---------- editor changes -> the unit ----------
  const sameVals = (a, b) => a.length === b.length && a.every((v, i) => sameVal(v, b[i]));
  const sameBlock = (x, y) => !!x && !!y && x.name === y.name && x.on === y.on && sameVals(x.vals, y.vals);
  const TRAILS_TYPES = [8, 9, 13];                       // block types whose values end with a Trails switch
  function onEdit() {
    if (L.following || !L.on || !L.ready || L.applying) return;
    L.editSeq++; L.lastEdit = Date.now();
    const cur = model(), base = L.base;
    const reasons = [];
    const notLive = why => { if (!L.structural) log("not live: " + why); L.structural = true; L.why = why; };
    for (const k of Object.keys(cur.sigs)) if (!LIVE_PARTS.includes(k) && cur.sigs[k] !== base.sigs[k]) reasons.push(`${k} changed`);

    // ---- the blocks' places: which block went where (moves), which are new, gone, or a new model ----
    const changed = new Set();
    for (const p of new Set([...cur.blocks.keys(), ...base.blocks.keys()]))
      if (!sameBlock(cur.blocks.get(p), base.blocks.get(p)) || (cur.blocks.get(p) || {}).extra !== (base.blocks.get(p) || {}).extra
          || (cur.blocks.get(p) || {}).ctls !== (base.blocks.get(p) || {}).ctls
          || (cur.blocks.get(p) || {}).fs !== (base.blocks.get(p) || {}).fs) changed.add(p);
    // knob or on/off changes alone stay where they are: only places whose model differs take part in moves
    const modelDiff = p => (cur.blocks.get(p) || {}).name !== (base.blocks.get(p) || {}).name;
    const moves = [], usedFrom = new Set();
    for (const to of changed) {
      if (!modelDiff(to) || !cur.blocks.has(to)) continue;
      const x = cur.blocks.get(to);
      for (const from of changed) {
        if (from === to || usedFrom.has(from) || !modelDiff(from)) continue;
        const y = base.blocks.get(from);
        if (y && y.name === x.name && sameVals(y.vals, x.vals) && y.extra === x.extra && y.ctls === x.ctls) { moves.push({ from, to }); usedFrom.add(from); break; }
      }
    }
    const movedTo = new Set(moves.map(m => m.to));
    const plan = [];                                       // [op, args, what]
    const occupied = new Set(base.blocks.keys());
    // 1. clear the places whose block is gone (not moved elsewhere) and that get nothing or a block moved in
    for (const p of changed) {
      if (!base.blocks.has(p) || usedFrom.has(p) || !modelDiff(p)) continue;
      if (cur.blocks.has(p) && !movedTo.has(p)) continue; // a new model in place: op 40 below
      plan.push([28, PRESET.M([98, p]), `clear place ${p}`]); occupied.delete(p);
    }
    // 2. moves, each into a place that is empty by then (a chain is ordered; a cycle can't go live)
    let left = moves.slice();
    while (left.length) {
      const i = left.findIndex(m => !occupied.has(m.to));
      if (i < 0) { reasons.push("blocks swapped places"); break; }
      const m = left.splice(i, 1)[0];
      plan.push([43, PRESET.M([75, m.from], [76, m.to]), `move place ${m.from} to ${m.to}`]);
      occupied.delete(m.from); occupied.add(m.to);
    }
    // 3. the split and the merge (after clearing, before adding: path B may shrink or grow)
    if (cur.split !== null && cur.split !== base.split) plan.push([46, PRESET.M([98, cur.split]), `split to ${cur.split}`]);
    if (cur.merge !== null && cur.merge !== base.merge) plan.push([47, PRESET.M([98, cur.merge]), `merge to ${cur.merge}`]);
    // 4. new models in place, and blocks added in empty places; then all their values go as knobs
    const fresh = [];
    // controllers (HX Edit, 2026-12-10 and 2026-12-12): op 37 assigns a knob {74: source, 71: MIDI CC or 4} and with
    // 74: 0, 71: 0 clears it; op 65 sets its min and op 66 its max, in the knob's own values. An assignment's answer
    // and a read right after it disagreed about the range it starts with, so both ends always follow an assignment.
    // Ranges are queued like knobs (only the latest value of a dragged slider goes)
    const ranges = [];
    const rangeOps = (p, ki, x, y, type) => {
      if (type !== 2 && type !== 3) return;                // a switch has no range
      for (const [end, k] of [["min", 1], ["max", 2]])
        if (x[k] != null && (!y || !sameVal(x[k], y[k]))) ranges.push([`${p}:${ki}:${end}`, { pos: p, i: +ki, end, v: x[k], type }]);
    };
    const SRC = { exp1: 1, exp2: 2, fs1: 3, fs2: 4, fs3: 5, fs4: 6, fs5: 7, fs6: 8, midi: 9 };
    const ctlOps = (p, a, b, types) => {
      for (const ki of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const x = b[ki], y = a[ki], at = [[98, p], [29, true], [26, 0], [28, +ki]];
        if (!x) { plan.push([37, PRESET.M(...at, [74, 0], [71, 0], [129, false]), `place ${p} knob ${+ki + 1}: no controller`]); continue; }
        if (y && x[0] === y[0] && x[3] === y[3]) { rangeOps(p, ki, x, y, types[ki]); continue; }
        if (!(x[0] in SRC)) { reasons.push(`place ${p}: controller ${x[0]}`); continue; }
        plan.push([37, PRESET.M(...at, [74, SRC[x[0]]], [71, x[0] === "midi" ? +x[3] : 4], [129, false]), `place ${p} knob ${+ki + 1}: controller ${x[0]}`]);
        rangeOps(p, ki, x, null, types[ki]);
      }
    };
    for (const p of changed) {
      const x = cur.blocks.get(p);
      if (!x || !modelDiff(p) || movedTo.has(p)) continue;
      if (x.name.startsWith("?")) { reasons.push(`place ${p}: ${x.name.slice(1)} isn't in the firmware table`); continue; }
      if (x.extra !== JSON.stringify([null, false, null])) { reasons.push(`place ${p}: a new block with MIDI/snapshot bypass or snapshot knobs`); continue; }
      const id = PRESET.M([23, false], [25, x.pid], [26, -1]);
      if (base.blocks.has(p) && !usedFrom.has(p)) plan.push([40, PRESET.M([98, p], [100, id]), `place ${p} becomes ${x.name}`]);
      else plan.push([39, PRESET.M([98, p], [99, PRESET.M([19, 6], [20, PRESET.M([24, id], [9, x.btype], [10, x.on])])]), `add ${x.name} at place ${p}`]);
      // the unit keeps the old block's footswitch on a new model, and gives an added block a free one (capture
      // 2026-12-10): the editor takes the unit's, unless it names one itself
      if (x.fs) plan.push([56, PRESET.M([98, p], [102, x.fs - 1]), `place ${p} on footswitch ${x.fs}`]);
      ctlOps(p, {}, x.ctlMap, x.types);
      L.adopt.set(p, !x.fs);
      fresh.push(p);
    }
    // footswitches, MIDI bypass, snapshot bypass, controllers that changed on a block that stayed or moved
    for (const p of changed) {
      const x = cur.blocks.get(p);
      if (!x || fresh.includes(p)) continue;
      const was = movedTo.has(p) ? base.blocks.get(moves.find(m => m.to === p).from) : base.blocks.get(p);
      if (!was) continue;
      if (was.extra !== x.extra) {
        const [cc0, fixed0, knobs0] = JSON.parse(was.extra), [cc, fixed, knobs] = JSON.parse(x.extra);
        if (JSON.stringify(knobs0) !== JSON.stringify(knobs)) { reasons.push(`place ${p}: its snapshot knobs changed`); continue; }
        if (cc !== cc0) {
          // MIDI bypass: op 37 with 95: 5, 96: 300 in place of a knob, 71 the CC; 71: 0 clears it, so CC 0 needs Apply.
          // A changed CC is cleared first (only setting one and clearing it were captured)
          if (cc === 0) { reasons.push(`place ${p}: MIDI bypass on CC 0`); continue; }
          const byp = n => PRESET.M([98, p], [95, 5], [96, 300], [74, 0], [71, n]);
          if (cc0 !== null) plan.push([37, byp(0), `place ${p}: no MIDI bypass`]);
          if (cc !== null) plan.push([37, byp(cc), `place ${p}: MIDI bypass CC ${cc}`]);
        }
        // whether snapshots switch the block: op 102
        if (fixed !== fixed0) { plan.push([102, PRESET.M([98, p], [59, !fixed]), `place ${p}: ${fixed ? "same in all snapshots" : "snapshots switch it"}`]); L.snaps.add(p); }
      }
      if (was.ctls !== x.ctls) ctlOps(p, was.ctlMap, x.ctlMap, x.types);
      // footswitches: op 56 puts the block on a switch (taking it off its old one), op 57 takes it off; 102 = switch - 1
      if (was.fs !== x.fs) plan.push(x.fs ? [56, PRESET.M([98, p], [102, x.fs - 1]), `place ${p} on footswitch ${x.fs}`]
                                               : [57, PRESET.M([98, p], [102, was.fs - 1]), `place ${p} off footswitch ${was.fs}`]);
    }
    if (reasons.length) {                                 // Apply is needed; knobs on unchanged blocks still go live
      notLive(reasons[0]);
      plan.length = 0; fresh.length = 0; moves.length = 0; movedTo.clear(); ranges.length = 0; L.snaps.clear();
    }

    // ---- send: knobs already queued first (they name places as they were), then the structure, then values ----
    if (plan.length) {
      for (const it of L.pending.values()) L.ops.push(it);
      L.pending.clear();
      for (const [op, args, what] of plan) { L.ops.push({ op, args, what }); log("queue " + what); }
      // the places this change touches: the read-back checks their settings, and leaves alone a place whose
      // settings are already waiting for Apply ("not live"), as in a test on 2026-12-11
      for (const [, , what] of plan) for (const m of what.matchAll(/place (\d+)(?: to (\d+))?/g)) L.touched.add(+m[1]), m[2] && L.touched.add(+m[2]);
      L.verify = true;
    }
    for (const [key, it] of ranges) L.pending.set(key, it);   // after the plan: the assignment goes first
    const newBase = new Map();
    for (const [pos, x] of cur.blocks) {
      const isFresh = fresh.includes(pos);
      const b0 = isFresh ? null : movedTo.has(pos) ? base.blocks.get(moves.find(m => m.to === pos).from) : base.blocks.get(pos);
      if (!isFresh && (!b0 || b0.name !== x.name)) continue;   // not sent live (the preset is "not live")
      if (isFresh && !x.on && base.blocks.has(pos)) L.pending.set(pos + ":on", { pos, on: false });   // op 40 leaves it on
      else if (b0 && x.on !== b0.on) { L.pending.set(pos + ":on", { pos, on: x.on }); log(`queue place ${pos} ${x.on ? "on" : "off"}`); }
      x.vals.forEach((v, i) => {
        if (b0 && sameVal(v, b0.vals[i])) return;
        // delays, reverbs (8, 9, 13): the last value is the block's Trails switch, whether or not the model lists it as
        // its own last parameter; the unit takes it as a block setting (op 30 with 29: False, as HX Edit sends it)
        if (TRAILS_TYPES.includes(x.btype) && i === x.vals.length - 1) { L.pending.set(pos + ":trails", { pos, trails: !!v }); return; }
        // a cab's Mic, after the model's parameters: no live request known. A cab added live takes the unit's own
        // default Mic (verify() copies it into the editor); a changed Mic needs Apply
        if (i >= x.n) { if (!isFresh) notLive(`place ${pos}: its Mic setting changed`); return; }
        if (x.short) { notLive(`place ${pos}: a looper's knobs`); return; }
        L.pending.set(pos + ":" + i, { pos, i, v, type: x.types[i] });
      });
      newBase.set(pos, JSON.parse(JSON.stringify(x)));
    }
    for (const kind of ["split", "merge"]) cur.flow[kind].forEach((v, i) => {
      if (!sameVal(v, base.flow[kind][i])) L.pending.set(kind + ":" + i, { pos: kind === "split" ? 11 : 21, i, v, type: typeof v === "boolean" ? 1 : 3 });
    });
    // the tempo: op 25 {118: 16 (the tempo), 119: BPM}, as HX Edit sends it; only the latest of a run of taps goes
    if (cur.tempo !== null && !sameVal(cur.tempo, base.tempo)) { L.pending.set("tempo", { tempo: cur.tempo }); log(`queue tempo ${cur.tempo}`); }
    base.tempo = cur.tempo;
    if (!L.structural || plan.length) { L.base = { ...cur, blocks: newBase }; }
    else {                                                 // keep the old structure as the baseline: Apply is needed
      for (const [pos, x] of newBase) if (base.blocks.has(pos) && base.blocks.get(pos).name === x.name) base.blocks.set(pos, x);
      base.flow = cur.flow;
    }
    bar();
  }
  const typed = it => it.type === 1 ? !!it.v : it.type === 2 ? Math.round(+it.v) : PRESET.F(+it.v);
  // one queued item -> its request
  function send(api, it) {
    if (it.op) return request(api, it.op, it.args);
    if ("tempo" in it) return request(api, 25, PRESET.M([118, 16], [119, PRESET.F(it.tempo)]));
    if ("on" in it) return request(api, 41, PRESET.M([98, it.pos], [59, !!it.on]));
    if ("end" in it) return request(api, it.end === "min" ? 65 : 66, PRESET.M([98, it.pos], [29, true], [26, 0], [28, it.i], [119, typed(it)]));
    if ("trails" in it) return request(api, 30, PRESET.M([98, it.pos], [29, false], [26, 0], [28, 0], [119, it.trails]));
    return request(api, 30, PRESET.M([98, it.pos], [29, true], [26, 0], [28, it.i], [119, typed(it)]));
  }
  const describe = it => it.what || ("tempo" in it) && "tempo" || `place ${it.pos}` + ("on" in it ? ", on/off" : "trails" in it ? ", Trails" : `, knob ${it.i + 1}${it.end ? " " + it.end : ""}`);
  async function flush(api) {
    L.lastSent = Date.now();
    const items = [...L.ops.splice(0), ...L.pending.values()];
    L.pending.clear();
    for (const it of items) {
      const r = await send(api, it);
      if (r.status === 0 || (it.op && r.status === 1)) continue;
      log(`refused: ${describe(it)}: ${show(r)}`);
      if (it.op === 78) continue;                          // a selection the unit didn't take: nothing to put right
      if (it.op === 46 || it.op === 47) {                  // a split/merge move refused: the read-back reports where they are
        status(`The unit refused "${describe(it)}" (${r.status}).`); continue;
      }
      if (it.op) {                                         // a structure change failed: what the unit has is unknown
        L.ops.length = 0; L.pending.clear(); L.ready = false; L.outOfSync = true; L.verify = false;
        status(`The unit refused "${describe(it)}" (${r.status}). Re-read it, or Apply the editor to it.`);
        return;
      }
      status(`The unit refused a change (${describe(it)}: ${r.status}).`);
    }
    L.lastSent = Date.now();
    if (L.verify) { L.verify = false; await verify(api); }
  }
  // after structure changes: does the unit now hold what the editor shows? (the requests are HX Edit's, 2026-12-10,
  // but the editor's way of sending them is new: a mismatch is reported, never silently "fixed")
  async function verify(api) {
    const seq = L.editSeq, cur = await readCurrent(api, true);
    if (seq !== L.editSeq) { L.verify = true; return; }    // edited while it was read: send that, then compare
    L.lastBlob = cur.blob;
    const u = modelOf(cur.blob);
    let ed = model();
    // a cab added live gets the unit's default Mic, which can differ from the builder's (2026-12-12: 1x12 Lead 80,
    // unit 1, builder 0); the Mic can't be sent live, so the editor takes the unit's
    const mics = [];
    for (const p of L.adopt.keys()) {
      const x = ed.blocks.get(p), y = u.m.blocks.get(p);
      if (x && y && x.btype === CAB_TYPE && y.name === x.name && x.vals.length > x.n && !sameVal(y.vals[x.n], x.vals[x.n]))
        mics.push([p, y.vals[x.n]]);
    }
    if (mics.length) {
      L.following = true;
      try {
        for (const [p, v] of mics) state.rows[p >= 12 ? 1 : 0][p - (p >= 12 ? 12 : 1)].values["@mic"] = v;
        render();
      } finally { L.following = false; }
      ed = model();
      for (const [p] of mics) if (L.base.blocks.has(p)) L.base.blocks.set(p, JSON.parse(JSON.stringify(ed.blocks.get(p))));
      log(`took the unit's Mic at place ${mics.map(([p, v]) => `${p} (${v})`).join(", ")}`);
    }
    // a knob on a pedal, footswitch or MIDI CC moves on the unit by itself, also between the change and this read: its
    // value isn't a mismatch (a pedal rocked while a block was moved, 2026-12-12), and the next poll brings it in
    const driven = (x, i) => !!x.ctlMap && i in x.ctlMap;
    const diffs = blockDiffs(u.m.blocks, ed.blocks, driven);
    if (u.m.split !== ed.split) diffs.push(`split ${u.m.split} (editor ${ed.split})`);
    if (u.m.merge !== ed.merge) diffs.push(`merge ${u.m.merge} (editor ${ed.merge})`);
    for (const k of ["split", "merge"]) u.m.flow[k].forEach((v, i) => { if (!sameVal(v, ed.flow[k][i])) diffs.push(`${k} knob ${i + 1} ${v}`); });
    // a new model in place keeps the old block's footswitch and bypass settings on the unit (as in HX Edit), where
    // the builder starts the new block plain (2026-12-10): the editor takes the unit's
    const adopted = [];
    for (const [p, x] of ed.blocks) {
      const y = u.m.blocks.get(p);
      if (!y || (L.structural && !L.touched.has(p))) continue;
      const takeFs = L.adopt.get(p) === true;
      if (y.ctls !== x.ctls && !(L.adopt.has(p) && x.ctls === "{}")) { diffs.push(`place ${p} controllers ${y.ctls} (editor ${x.ctls})`); continue; }
      if (y.extra === x.extra && y.ctls === x.ctls && (takeFs || y.fs === x.fs)) { if (takeFs && y.fs !== x.fs) adopted.push(p); continue; }
      if (L.adopt.has(p) && y.name === x.name && (takeFs || y.fs === x.fs)) { adopted.push(p); continue; }
      diffs.push(y.extra !== x.extra ? `place ${p} controller/bypass` : `place ${p} footswitch ${y.fs || "none"} (editor ${x.fs || "none"})`);
    }
    if (adopted.length && !diffs.length) {
      L.following = true;
      try {
        for (const p of adopted) {
          const r = p >= 12 ? 1 : 0, sl = p - (r ? 12 : 1), b = state.rows[r][sl], ub = u.rows[r][sl];
          for (const k of ["fs", "midiCC", "snapBypass", "ctl", "snap"]) {
            if (k === "fs" && L.adopt.get(p) !== true) continue;
            if (k === "ctl" && b.ctl && Object.keys(b.ctl).length) continue;
            if (ub[k] === undefined) delete b[k]; else b[k] = JSON.parse(JSON.stringify(ub[k]));
          }
        }
        render();
        L.base = model();
      } finally { L.following = false; }
      log(`kept the unit's footswitch/bypass settings at place ${adopted.join(", ")}`);
    }
    // a block that snapshots switch (or no longer do) keeps the unit's on/off per snapshot, where the editor filled in
    // its own guess: take the unit's
    for (const p of L.snaps) {
      const r = p >= 12 ? 1 : 0, sl = p - (r ? 12 : 1), b = state.rows[r][sl], ub = u.rows[r][sl];
      if (b && ub && b.model === ub.model && ub.snap) b.snap = ub.snap.slice();
    }
    L.adopt.clear(); L.touched.clear(); L.snaps.clear();
    if (!diffs.length) {
      if (blockDiffs(u.m.blocks, ed.blocks).length) L.lastBlob = null;   // a driven knob moved: let the next poll take it
      log("unit matches the editor"); return;
    }
    log("after the change the unit differs: " + diffs.join(", "));
    L.ready = false; L.outOfSync = true;
    status(`The unit doesn't match the editor after that change (${diffs.slice(0, 3).join(", ")}). Re-read it, or Apply the editor to it.`);
  }

  // ---------- reading the unit ----------
  async function readCurrent(api, quiet = false) {
    const c = await request(api, 23, null, 6, false, quiet);
    if (c.status !== 0 || !c.result) throw new Error(`the unit didn't say which preset is loaded (${c.status})`);
    const b = await request(api, 22, null, 6, false, quiet);
    if (b.status !== 0 || !isPreset(b.result)) throw new Error(`the unit didn't send its running preset (${b.status})`);
    return { index: c.result[108], name: txt(c.result[109]), blob: b.result };
  }
  // the editor <- the unit's running preset
  async function reread() {
    L.ready = false; L.pending.clear(); L.ops.length = 0; L.adopt.clear(); L.snaps.clear(); L.verify = false; L.selSent = null;
    status("Reading the unit…");
    let cur;
    try { cur = await run(readCurrent); }
    catch (e) {
      // the unit can stop answering in a session that still looks open ("no reply from the unit", 2026-12-12):
      // every later read failed too, so open a new session and read there, once
      if (!L.on || !/no reply|no answer|stopped acknowledging/.test(e.message)) throw e;
      log(`${e.message}: opening a new session`);
      status("The unit stopped answering: connecting again…");
      await reopen();
      cur = await run(readCurrent);
    }
    L.lastBlob = cur.blob;
    const r = loadFromBlob(cur.blob);
    if (r.moved) {
      render();
      throw new Error(`${slotName(cur.index)} has blocks in both paths at the same place, which the editor can't show as they are, so it can't be edited live. Send it from the editor once to rearrange it.`);
    }
    state.name = cur.name; state.unitSlot = cur.index;
    L.slot = cur.index;
    render();
    ui.cleanSig = editorSig();
    L.base = model(); L.structural = false; L.why = ""; L.outOfSync = false; L.ready = true;
    log(`baseline ${slotName(cur.index)}: ` + [...L.base.blocks].map(([p, x]) => `${p}:${x.name}${x.on ? "" : "(off)"}`).join(" "));
    status(`Live: ${slotName(cur.index)} ${cur.name}` + (r.unknown ? ` (${r.unknown} block(s) not in the ${BUILDS[state.build]}: check "Your unit runs")` : ""));
  }
  // after Unit presets / Send / IR list ran in the session: does the editor still match what the unit runs?
  async function afterExternal(api) {
    const cur = await readCurrent(api);
    L.lastBlob = cur.blob;
    const u = modelOf(cur.blob);
    const ed = model();
    L.pending.clear(); L.ops.length = 0; L.adopt.clear(); L.snaps.clear(); L.verify = false; L.selSent = null;
    if (u.r.moved || cur.index !== state.unitSlot || u.m.sig !== ed.sig) {
      log(`after the builder's action: unit ${slotName(cur.index)}, editor ${slotName(state.unitSlot)}; differs in ` +
          Object.keys(ed.sigs).filter(k => ed.sigs[k] !== u.m.sigs[k]).join(", "));
      L.ready = false; L.outOfSync = true; L.slot = cur.index;
      status(`The unit runs ${slotName(cur.index)} ${cur.name}, not what the editor shows. Re-read it, or Apply the editor to it.`);
      return;
    }
    L.slot = cur.index; L.base = u.m; L.structural = false; L.why = ""; L.outOfSync = false; L.ready = true;
    onEdit();                                              // knob values that differ go over now
    status(`Live: ${slotName(cur.index)} ${cur.name}`);
  }

  // ---------- Apply (structure) and Save ----------
  async function apply() {
    const n = L.slot;
    const r = buildSpec();
    if (!r.spec.blocks.length) { toast("Add at least one block first."); return; }
    if (r.problems.length) { toast(r.problems[0]); return; }
    const all = state.rows.flat().filter(Boolean);
    if (presetLoad(all).load > 100 || all.filter(b => isAmp(byId[b.model])).length > AMP_LIMIT) { toast("Too much for the unit's DSP: take a block out first."); return; }
    if (!await ask(`Write the editor's preset into ${slotName(n)}, replacing what's saved there, and reload it? ` +
                   `The sound stops for a moment. It's built for the ${BUILDS[state.build]}: only do this if your unit runs exactly that.`,
                   APPLY_KEY, "Apply")) return;
    L.applying = true; L.ready = false; L.pending.clear(); L.ops.length = 0; L.adopt.clear(); L.snaps.clear(); L.verify = false; L.selSent = null; bar();
    status(`Writing ${slotName(n)}…`);
    try {
      await paused(async api => {
        let base = await api.presetRead(n);
        if (!isPreset(base)) base = await api.presetRead(0);
        const irs = {};
        if (r.spec.blocks.some(b => fwTable()[b.model][1] === 19)) {
          const l = await api.list();
          for (const e of l) if (e.md5) irs[e.slot] = e.md5;
          keepIrList(l);
        }
        const blob = PRESET.build(base, r.spec, fwTable(), irs);
        let same = false;
        for (let k = 0; k < 3 && !same; k++) {                 // the unit now and then scrambles a write (unitDialog)
          if (k) await sleep(1000);
          await api.presetWrite(n, blob, r.spec.name, sleep);
          const back = await api.presetRead(n);
          same = !!back && back.length === blob.length && back.every((x, i) => x === blob[i]);
        }
        if (!same) throw new Error(`${slotName(n)} read back differently after three writes, so it wasn't loaded. Don't load it on the unit; switch the unit off and on, then try again.`);
        await api.presetLoad(n);
        state.unitSlot = n;                                // before the live session's check of what the unit runs
      }, `writing ${slotName(n)}`);
      ui.cleanSig = editorSig();
      if (L.on) {
        L.base = model(); L.structural = false; L.why = ""; L.outOfSync = false; L.ready = true; L.slot = n;
        status(`Live: ${slotName(n)} ${state.name} (written and reloaded)`);
      }
    } catch (e) {
      status("Apply stopped: " + e.message);
    } finally { L.applying = false; bar(); }
  }
  async function saveSlot() {
    const n = L.slot, name = (state.name || "New Preset").trim();
    const bytes = new TextEncoder().encode(name);
    if (bytes.length > 16) { toast("The preset name can be at most 16 characters."); return; }
    const z = new Uint8Array(bytes.length + 1); z.set(bytes);
    try {
      const r = await run(api => request(api, 71, PRESET.M([107, 0], [108, n], [109, new PRESET.Raw(z)])));
      if (r.status !== 0) throw new Error(`the unit answered ${r.status}`);
      ui.cleanSig = editorSig();
      status(`Saved to ${slotName(n)} ${name}.`);
    } catch (e) { status("Save failed: " + e.message); }
  }

  const APPLY_KEY = "hxlive-apply-noask";
  // A confirm with "Don't show this again" (kept in localStorage under key): resolves true to go ahead
  function ask(text, key, okText) {
    try { if (key && localStorage.getItem(key) === "1") return Promise.resolve(true); } catch (e) { /* no storage */ }
    return new Promise(resolve => {
      const shade = el("div", { id: "hxliveask" });
      const box = el("div", { className: "box" });
      const tick = el("input", { type: "checkbox" });
      const lab = el("label"); lab.append(tick, " Don't show this again");
      const done = ok => {
        if (ok && tick.checked && key) try { localStorage.setItem(key, "1"); } catch (e) { /* no storage */ }
        shade.remove(); document.removeEventListener("keydown", onKey, true); resolve(ok);
      };
      const onKey = e => { if (e.key === "Escape") { e.preventDefault(); done(false); } };
      const no = el("button", { onclick: () => done(false) }, "Cancel");
      const yes = el("button", { className: "warn", onclick: () => done(true) }, okText || "OK");
      const row = el("div", { className: "row" }); row.append(lab, no, yes);
      box.append(el("p", {}, text), row);
      shade.append(box);
      shade.addEventListener("click", e => { if (e.target === shade) done(false); });
      document.addEventListener("keydown", onKey, true);
      document.body.append(shade);
      yes.focus();
    });
  }

  // ---------- on / off ----------
  async function start() {
    if (!fwTable()) { toast(`No model table for the ${BUILDS[state.build]}.`); return; }
    const dirty = state.rows.flat().some(Boolean) && editorSig() !== ui.cleanSig;
    if (dirty && !confirm("Live editing opens the preset running on the unit. What's in the editor now hasn't been sent or saved and will be replaced.")) return;
    L.on = true; L.ready = false; L.jobs.length = 0;
    FLASHER.irSession = (o, fn) => paused(fn, "a builder action");   // the builder's own unit actions
    bar();
    openLive();
    try { await reread(); } catch (e) { status(e.message); if (!L.ready) stop(); }
  }
  function off(ended) {
    L.on = false; L.ready = false; L.stop = true; L.pending.clear(); L.ops.length = 0; L.adopt.clear(); L.snaps.clear(); L.verify = false; L.selSent = null;
    FLASHER.irSession = originalSession;
    if (!ended) status("");
    bar();
  }
  function stop() { off(false); }

  // ---------- the bar (outside the builder's #app, which render() replaces) ----------
  const css = document.createElement("style");
  css.textContent = `
  #hxlive { position: fixed; right: 16px; top: 16px; z-index: 50; display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
    max-width: min(760px, calc(100vw - 32px)); padding: 10px 12px; border-radius: 14px; background: rgba(24,26,31,.94); color: #eceef2;
    font: 14px -apple-system, system-ui, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.35); }
  /* edits waiting for Apply: the whole bar says so, not only its button (the button alone was missed, 2026-12-11) */
  #hxlive.pending { box-shadow: 0 0 0 2px #ffb020, 0 8px 28px rgba(0,0,0,.35); }
  #hxlive.pending .st { color: #ffcc66; opacity: 1; }
  #hxlive button { font: inherit; border: 0; border-radius: 9px; padding: 7px 12px; background: #353a45; color: #eceef2; }
  #hxlive button:disabled { opacity: .4; }
  #hxlive .warn { background: #ffb020; color: #1a1205; }
  #hxlive .st { flex: 1 1 220px; min-width: 0; opacity: .9; }
  #hxliveask { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.5); }
  #hxliveask .box { max-width: min(520px, calc(100vw - 32px)); padding: 18px 20px; border-radius: 14px; background: #181a1f; color: #eceef2;
    font: 14px -apple-system, system-ui, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.45); }
  #hxliveask p { margin: 0 0 16px; line-height: 1.45; }
  #hxliveask .row { display: flex; gap: 8px; align-items: center; }
  #hxliveask label { flex: 1; opacity: .85; display: flex; gap: 6px; align-items: center; }
  #hxliveask button { font: inherit; border: 0; border-radius: 9px; padding: 7px 14px; background: #353a45; color: #eceef2; }
  #hxliveask .warn { background: #ffb020; color: #1a1205; }
  #hxlive[hidden] { display: none; }
  #hxlive .link { background: none; padding: 7px 4px; text-decoration: underline; opacity: .75; }
  .btn.hxlive-sw.on { background: #ff7a1a; border-color: #ff7a1a; color: #1a1205; font-weight: 700; }`;
  document.head.append(css);
  const el = (tag, attrs, text) => { const e = document.createElement(tag); Object.assign(e, attrs || {}); if (text) e.textContent = text; return e; };
  const root = el("div", { id: "hxlive" });
  // the switch sits in the builder's top bar, beside Send to unit; render() rebuilds the bar, so it's put back each time
  const sw = el("button", { className: "btn hxlive-sw", title: "Edit the preset running on the unit live: knobs and on/off go to the unit as you change them",
    onclick: () => (L.on ? stop() : start()) });
  const st = el("span", { className: "st" });
  const bRe = el("button", { onclick: () => reread().catch(e => status(e.message)) }, "Re-read unit");
  const bApply = el("button", { className: "warn", onclick: apply }, "Apply to unit");
  const bSave = el("button", { onclick: saveSlot });
  const bAsk = el("button", { className: "link", title: "Ask again before Apply to unit writes the slot",
    onclick: () => { try { localStorage.removeItem(APPLY_KEY); } catch (e) { /* no storage */ } bar(); } }, "Show Apply warning again");
  root.append(st, bRe, bApply, bSave, bAsk);
  document.body.append(root);
  function placeSwitch() {
    const tb = document.querySelector("#app .topbar");
    if (tb && sw.parentNode !== tb) tb.append(sw);
  }
  // the bar sits at the top right, just under the builder's top bar (Open, Save, Export): at the bottom it covered some
  // models' knobs (2026-12-12). The top bar's height changes with the window's width and below 980px it scrolls away,
  // so the bar follows its bottom edge
  function placeBar() {
    const tb = document.querySelector("#app .topbar");
    root.style.top = Math.max(0, tb ? tb.getBoundingClientRect().bottom : 0) + 8 + "px";
  }
  addEventListener("scroll", placeBar, { passive: true });
  addEventListener("resize", placeBar);
  function status(m) { L.msg = m; if (m) log("status: " + m); bar(); }
  function bar() {
    try { syncSel(); } catch (e) { console.error(e); }
    sw.textContent = L.on ? "● Live edit" : "○ Live edit";
    sw.classList.toggle("on", L.on);
    let m = L.msg;
    if (L.on && L.ready && L.structural) m = `Not live (${L.why || "structure changed"}): Apply to unit writes and reloads the preset.`;
    st.textContent = m || "";
    root.hidden = !L.on && !m;
    placeBar();
    let skip = false;
    try { skip = localStorage.getItem(APPLY_KEY) === "1"; } catch (e) { /* no storage */ }
    bAsk.hidden = !L.on || !skip;
    const idle = L.on && !L.applying;
    bRe.hidden = !L.on; bRe.disabled = !idle;
    root.classList.toggle("pending", L.on && (L.structural || L.outOfSync));
    bApply.hidden = !(L.on && (L.structural || L.outOfSync)); bApply.disabled = !idle || L.slot == null;
    bSave.hidden = !L.on; bSave.disabled = !idle || !L.ready || L.structural || L.slot == null;
    bSave.textContent = `Save to ${slotName(L.slot)}`;
  }
  bar();
  placeSwitch();

  // every edit in the builder ends in save(): check it for changes to send
  const builderSave = window.save;
  L.internals = { onNote, model, onEdit, modelOf, verify, follow };            // for checking the diff in the console without a unit
  window.save = function () {
    const r = builderSave.apply(this, arguments);
    try { placeSwitch(); placeBar(); onEdit(); } catch (e) { console.error(e); }
    return r;
  };
  // a block picked in the editor is selected on the unit too (op 78 {98: place}, as HX Edit does); picking a block
  // only redraws, so this watches render()
  const builderRender = window.render;
  window.render = function () {
    const r = builderRender.apply(this, arguments);
    try { syncSel(); } catch (e) { console.error(e); }
    return r;
  };
})();
