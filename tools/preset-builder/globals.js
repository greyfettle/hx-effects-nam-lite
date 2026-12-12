// globals.js - the unit's Global Settings on a page of their own ("Set Globals…" in the top bar). Loaded
// after live.js, whose session and request() it uses. It reads with op 24 {118: id} (as HX Edit does when it connects).
// Since 2026-12-12 the settings in WRITABLE, and no others, can be changed: op 25 {118: id, 119: value}, then read back.
// Globals aren't in a preset, so the spare slot doesn't protect them: add an id there only after trying it on a unit.
//
// Ids, types and value names come from the stock 3.80 firmware (HANDOVER.md, "Global Settings tables"), the layout from the unit's own
// screens and the owner's manual. Master Volume, the Global EQ and the input gate exist only in this repo's firmware
// (ids 150-167): a unit without them refuses those ids, and the page leaves them out.
(function () {
  "use strict";
  const OFFON = ["Off", "On"], LEVEL = ["Inst", "Line"], MODE = ["Momentary", "Latching"], POS = ["Snapshot", "Preset", "Global"],
        PORTS = ["Off", "MIDI", "USB", "Both"];
  const hz = v => v >= 1000 ? `${+(v / 1000).toFixed(2)} kHz` : `${+v.toFixed(1)} Hz`, db = v => `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`;
  // the unit only looks at these when it next draws its switches or the preset's name
  const LATER = ". The unit shows a change once you switch mode, bank or preset";
  // [id, name, options or a function for the text, what it does]
  const PAGES = [
    ["Ins/Outs", [
      [31, "Input level", LEVEL, "Inst for guitar, bass and pedals; Line for synths, drum machines and mixers"],
      [0, "Output level", LEVEL, "Inst into pedals or the front of an amp; Line into a mixer, interface or recorder"],
      [2, "Send/Return 1", LEVEL, "Inst for pedals in the loop, Line for rack gear"],
      [3, "Send/Return 2", LEVEL, "The same for the second loop"]]],
    ["Master volume and input gate", [
      [157, "Master volume", v => `${Math.round(v * 100)}%`, "The level of everything the unit puts out", 1],
      [165, "Input gate", OFFON, "A noise gate straight after the input, for every preset", 1],
      [166, "Gate threshold", v => `${v} dB`, "Signal quieter than this is cut", 1],
      [167, "Gate decay", v => `${v * 10} ms`, "How slowly the gate closes", 1]]],
    ["Global EQ", [
      [150, "EQ", OFFON, "At the very end of the chain, for every preset", 1],
      [151, "Low cut", v => v < 20 ? "Off" : hz(v), "", 1], [152, "High cut", v => v > 20000 ? "Off" : hz(v), "", 1],
      [153, "Low freq", hz, "", 1], [154, "Low Q", v => v.toFixed(1), "", 1], [155, "Low gain", db, "", 1],
      [156, "Mid freq", hz, "", 1], [158, "Mid Q", v => v.toFixed(1), "", 1], [159, "Mid gain", db, "", 1],
      [160, "High freq", hz, "", 1], [161, "High Q", v => v.toFixed(1), "", 1], [162, "High gain", db, "", 1],
      [163, "EQ level", db, "", 1]]],
    ["Preferences", [
      [81, "Bypass type", ["Analog", "DSP"], "All bypass (MODE + TAP): Analog is true bypass, DSP lets echoes and reverb ring out"],
      [73, "Snapshot edits", ["Recall", "Discard"], "Whether changes to a snapshot are still there when you come back to it"],
      [65, "Tempo pitch", ["Authentic", "Transparent"], "Whether delay repeats bend in pitch when you tap a new tempo"],
      [82, "Pedal 1 jack", ["EXP 1", "Ext amp 1"], "An expression pedal, or channel switching for an amp"],
      [83, "Pedal 2 jack", ["EXP 2", "Ext amp 2"], "The same for the second jack"],
      [27, "Numbering", ["1A–32D", "0–127"], "How presets are numbered on the unit" + LATER],
      [103, "Snapshot reselect", ["Reload", "Toggle"], "Pressing the current snapshot's switch again: load it again, or go back to the previous one"]]],
    ["Switches", [
      [17, "Stomp select", ["Touch", "Press", "Both"], "What selects a block on the unit: touching its switch, pressing it, or either"],
      [19, "Stomp mode", ["4 switches", "6 switches"], "In Stomp mode: 4 makes the two left switches up and down, 6 gives all six to your blocks. The unit shows a change once you leave Stomp mode and come back"],
      [18, "Preset mode", MODE, "Momentary goes back to Stomp mode after you pick a preset"],
      [67, "Snapshot mode", MODE, "Momentary leaves Snapshot mode after you pick a snapshot"],
      [20, "Up/Down switches", ["Banks", "Presets", "Snapshots"], "What FS1 and FS4 step through"],
      [117, "Swap Up/Down", OFFON, "Swaps FS1 and FS4 when Stomp mode has 4 switches"]]],
    ["Pedals", [
      [68, "EXP 1 polarity", ["Normal", "Inverted"], "Invert it if the pedal works backwards"],
      [69, "EXP 2 polarity", ["Normal", "Inverted"], ""],
      [66, "EXP 1 position", POS, "Whether the pedal's position is kept for each snapshot, each preset, or stays as it is"],
      [71, "EXP 2 position", POS, ""]]],
    ["MIDI and tempo", [
      [9, "MIDI base channel", v => v === 16 ? "Omni" : String(v + 1), "The channel the unit sends and listens on"],
      [10, "MIDI thru", OFFON, "Pass what comes in on to MIDI OUT"],
      [13, "Receive MIDI clock", ["Off", "MIDI", "USB", "Auto"], "Follow another device's tempo"],
      [76, "Send MIDI clock", PORTS, ""],
      [14, "Tempo", POS, "Whether each snapshot, each preset or the whole unit has its own tempo"],
      // two tempos (3.80 firmware, the BPM knob at 0x28088712 and TAP at 0x280bd72a): with Tempo on Snapshot or Preset the unit
      // reads and writes 16, on Global 15. The page shows one BPM, the one that counts (bpmId), as the unit does. Writing the
      // other one changes what's playing but not the setting (seen on a unit, 2026-12-12), so it's never written
      [16, "Preset or snapshot BPM", v => `${+v.toFixed(1)} BPM`, ""],
      [15, "Global BPM", v => `${+v.toFixed(1)} BPM`, "Used when Tempo is set to Global"],
      [11, "USB MIDI", OFFON, "Send and receive MIDI over USB too"],
      [12, "Receive program changes", PORTS, ""],
      [77, "Send program changes", PORTS, "Send one when you pick a preset"],
      [135, "Snapshot CC send", OFFON, "Send a MIDI CC when you pick a snapshot"]]],
    ["Displays", [
      [25, "LED rings", ["Off/Bright", "Dim/Bright"], "How a bypassed block's switch is lit" + LATER],
      [26, "Tap LED", OFFON, "The flashing TAP light"]]],
  ];
  // the pages that don't set a level or the tone, the tempos (15, 16) through bpmId
  const WRITABLE = new Set(PAGES.filter(([t]) => ["Preferences", "Switches", "Pedals", "MIDI and tempo", "Displays"].includes(t))
    .flatMap(([, items]) => items.map(([id]) => id)));
  const BPM = 16, GLOBAL_BPM = 15, CHANNEL = 9, TEMPO = 14;
  const bpmId = mode => Number(mode) === 2 ? GLOBAL_BPM : BPM, isBpm = id => id === BPM || id === GLOBAL_BPM;
  const bpmHelp = mode => ["This snapshot's tempo", "This preset's tempo", "The global tempo, for every preset"][Number(mode)] || "";
  const same = (a, b) => typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.01 : Number(a) === Number(b);
  const ALL = PAGES.flatMap(([page, items]) => items.map(([id, name, how, , own]) => ({ id, name, how, page, own })));
  const text = (it, v) => {
    if (typeof it.how === "function") return typeof v === "number" ? it.how(v) : String(v);
    return it.how[Number(v)] ?? `? (${v})`;
  };

  const css = document.createElement("style");
  css.textContent = `
  #hxglobals { position: fixed; inset: 0; z-index: 55; display: flex; flex-direction: column; background: var(--bg); color: var(--text); }
  #hxglobals[hidden] { display: none; }
  #hxglobals .head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; padding: 12px 18px; background: #08090a;
    border-bottom: 1px solid var(--line); }
  #hxglobals h1 { font-size: 18px; margin: 0; }
  #hxglobals .say { flex: 1 1 220px; min-width: 0; color: var(--muted); }
  #hxglobals .say.bad { color: var(--warn); }
  #hxglobals .body { flex: 1; overflow: auto; -webkit-overflow-scrolling: touch; padding: 14px 18px 40px; }
  #hxglobals .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr)); gap: 12px 14px; align-items: start; }
  #hxglobals .col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  #hxglobals .panel { padding: 0; }
  #hxglobals .panel h2 { margin: 0; font-size: inherit; letter-spacing: 0; text-transform: none; color: inherit; }
  #hxglobals .fold { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 52px;
    padding: 10px 16px; border: 0; background: transparent; text-align: left; font-size: 16px; font-weight: 600; border-radius: var(--radius); }
  #hxglobals .fold::after { content: ""; flex: none; width: 8px; height: 8px; margin-right: 3px; border: solid var(--muted); border-width: 0 2px 2px 0;
    transform: rotate(-45deg); transition: transform .15s; }
  #hxglobals .fold[aria-expanded="true"]::after { transform: rotate(45deg); }
  #hxglobals .sets { padding: 0 16px 8px; }
  #hxglobals .sets[hidden] { display: none; }
  #hxglobals .opts button { padding: 7px 11px; min-height: 40px; font-size: 13px; border: 0; border-left: 1px solid var(--line); background: var(--panel-3); }
  #hxglobals .opts button:first-child { border-left: 0; }
  #hxglobals .opts button.on { background: var(--accent); color: #04121c; font-weight: 700; }
  #hxglobals .opts button:disabled { opacity: .5; }
  #hxglobals .set { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 14px; padding: 9px 0; border-top: 1px solid var(--line); }
  #hxglobals .set:first-of-type { border-top: 0; }
  #hxglobals .nm { flex: 1 1 170px; min-width: 0; }
  #hxglobals .nm small { display: block; color: var(--muted); font-size: 12px; }
  #hxglobals .opts { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
  #hxglobals .opts span { padding: 7px 11px; font-size: 13px; color: var(--muted); border-left: 1px solid var(--line); }
  #hxglobals .opts span:first-child { border-left: 0; }
  #hxglobals .opts span.on { background: var(--accent); color: #04121c; font-weight: 700; }
  #hxglobals .val { font-weight: 700; font-size: 15px; font-variant-numeric: tabular-nums; }
  #hxglobals select, #hxglobals .num input { min-height: 40px; padding: 7px 10px; background: var(--panel-3); border: 1px solid var(--line); border-radius: 9px; font-size: 16px; }
  #hxglobals .num { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); }
  #hxglobals .num input { width: 92px; color: var(--text); text-align: right; font-variant-numeric: tabular-nums; }
  #hxglobals .none { color: var(--muted); }`;
  document.head.append(css);

  let values = null, at = null, busy = false;               // id -> value, or undefined when the unit didn't give it
  const say = el("div", { class: "say", role: "status" }), cols = el("div", { class: "cols" }), body = el("div", { class: "body" }, cols);
  // which sections are open: none the first time, then as they were left
  const OPEN_KEY = "hx-globals-open";
  let opened = new Set();
  try { opened = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || "[]")); } catch (e) { /* no storage */ }
  function fold(titles, on) {
    for (const t of titles) on ? opened.add(t) : opened.delete(t);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...opened])); } catch (e) { /* no storage */ }
  }
  const every = el("button", { class: "btn", onclick: () => { fold(PAGES.map(([t]) => t), !opened.size); draw(); } });
  const again = el("button", { class: "btn", onclick: () => read() }, "Read again");
  const keep = el("button", { class: "btn", onclick: saveCopy, title: "All the values as a file, to compare or put back later" }, "Save a copy");
  const page = el("div", { id: "hxglobals", role: "dialog", "aria-label": "Global settings" },
    el("div", { class: "head" }, el("h1", {}, "Global settings"), say, every, again, keep,
      el("button", { class: "btn primary", onclick: close }, "Done")), body);
  page.hidden = true;
  document.body.append(page);
  function tell(t, bad) { say.textContent = t; say.classList.toggle("bad", !!bad); }

  function draw() {
    again.disabled = busy; keep.disabled = busy || !values;
    every.textContent = opened.size ? "Close all" : "Open all";
    let focus = cols.contains(document.activeElement) && document.activeElement.dataset.k;
    const panels = PAGES.map(([title, items], n) => {
      const shown = items.filter(([id, , , , own]) => !own || (values && values.has(id) && values.get(id) !== undefined));
      if (!shown.length) return null;
      const isOpen = opened.has(title);
      const sets = el("div", { class: "sets", id: "hxg" + n, hidden: !isOpen }, shown.map(([id, name, how, help]) => {
        // the BPM row is whichever tempo counts; below it the global one, while that isn't it
        const inUse = isBpm(id) && values ? bpmId(values.get(TEMPO)) : null;
        if (id === GLOBAL_BPM && inUse === GLOBAL_BPM) return null;
        if (id === BPM) { if (inUse) id = inUse; name = "BPM"; help = values ? bpmHelp(values.get(TEMPO)) : ""; }
        const v = values ? values.get(id) : undefined;
        const right = v === undefined ? el("span", { class: "none" }, values ? "not read" : "–")
          : isBpm(id) && id === inUse ? bpmBox(id, v)
          : id === CHANNEL && WRITABLE.has(id) ? el("select", { disabled: busy, "aria-label": name, onchange: e => change(id, Number(e.target.value)) },
            Array.from({ length: 17 }, (_, i) => el("option", { value: i, selected: i === v }, how(i))))
          : typeof how === "function" || !(Number(v) in how) ? el("span", { class: "val" }, text({ how }, v))
          : WRITABLE.has(id) ? el("span", { class: "opts", role: "group", "aria-label": name }, how.map((o, i) =>
            el("button", { class: i === Number(v) ? "on" : "", "aria-pressed": String(i === Number(v)), disabled: busy, "data-k": `${id}/${i}`, onclick: () => change(id, i) }, o)))
          : el("span", { class: "opts" }, how.map((o, i) => el("span", { class: i === Number(v) ? "on" : "" }, o)));
        return el("div", { class: "set" }, el("div", { class: "nm" }, name, help ? el("small", {}, help) : null), right);
      }),
      // not a value: id 164's is where the firmware keeps the input gate, so never write it. A reset is the 13 values' defaults
      title === "Global EQ" ? el("div", { class: "set" }, el("div", { class: "nm" }, "Reset EQ",
        el("small", {}, "Sets the whole EQ back to on and flat. Not from here yet: press its knob on the unit")),
        el("button", { class: "btn", disabled: true }, "Reset EQ")) : null);
      return el("section", { class: "panel" }, el("h2", {}, el("button", { class: "fold", "aria-expanded": String(isOpen), "aria-controls": "hxg" + n,
        "data-k": title, onclick: () => { fold([title], !isOpen); draw(); } }, title)), sets);
    });
    // two fixed columns, so opening a section never moves another to the other side
    const half = PAGES.length / 2;
    cols.replaceChildren(...[panels.slice(0, half), panels.slice(half)].map(p => el("div", { class: "col" }, p)));
    if (refocus && !busy) { focus = refocus; refocus = null; }
    if (focus) { const f = [...cols.querySelectorAll("[data-k]")].find(x => x.dataset.k === focus); if (f) f.focus({ preventScroll: true }); }
  }

  function bpmBox(id, v) {
    const box = el("input", { type: "number", inputmode: "decimal", min: 20, max: 240, step: "any", value: +v.toFixed(1), disabled: busy, "aria-label": "BPM" });
    const set = () => {
      const n = Math.round(Number(box.value) * 10) / 10;
      if (!box.isConnected || busy || same(n, +v.toFixed(1))) return;
      if (!(n >= 20 && n <= 240)) { tell("BPM goes from 20 to 240.", true); box.value = +v.toFixed(1); return; }
      change(id, n);
    };
    box.addEventListener("change", set);
    box.addEventListener("keydown", e => { if (e.key === "Enter") set(); });
    return el("span", { class: "num" }, box, "BPM");
  }

  // one value from the unit; undefined when it refuses the id
  async function get(L, api, id) {
    const r = await L.request(api, 24, PRESET.M([118, id]));
    return r.status === 0 && r.result && r.result[118] === id ? r.result[119] : undefined;
  }

  let refocus = null;                                        // the button just pressed, which is off while the unit answers
  async function change(id, want) {
    const it = isBpm(id) ? { name: "BPM", how: v => String(+v.toFixed(1)) } : ALL.find(x => x.id === id), L = window.HXLIVE;
    if (busy || !WRITABLE.has(id) || !values || values.get(id) === undefined || same(values.get(id), want)) return;
    refocus = Array.isArray(it.how) ? `${id}/${want}` : null;
    busy = true; tell(`Changing ${it.name} to ${text(it, want)}…`); draw();
    let sent = false;
    try {
      await L.unit(async api => {
        if (isBpm(id)) {                                     // Tempo may have been changed on the unit since it was read
          const mode = await get(L, api, TEMPO);
          values.set(TEMPO, mode);
          if (bpmId(mode) !== id) {
            for (const x of [BPM, GLOBAL_BPM]) values.set(x, await get(L, api, x));
            throw new Error("the Tempo setting was changed on the unit, so nothing was sent. The page now shows the tempo it uses");
          }
        }
        const now = await get(L, api, id);                   // as it is at this moment, and which type the unit uses for it
        const ok = isBpm(id) ? typeof now === "number" : typeof now === "boolean" || Number.isInteger(now);
        if (!ok) throw new Error(`the unit didn't give ${it.name} first, so nothing was sent`);
        values.set(id, now);
        if (same(now, want)) { tell(`${it.name} was already ${text(it, want)} on the unit.`); return; }
        sent = true;
        const r = await L.request(api, 25, PRESET.M([118, id], [119, isBpm(id) ? PRESET.F(want) : typeof now === "boolean" ? !!want : want]));
        const after = await get(L, api, id);
        values.set(id, after); at = new Date();
        // which tempo is in use goes with these two
        if (id === TEMPO || isBpm(id)) for (const x of [BPM, GLOBAL_BPM]) if (x !== id) values.set(x, await get(L, api, x));
        const said = r.status === 0 ? "" : ` (the unit answered with status ${r.status})`;
        if (after !== undefined && same(after, want)) tell(`${it.name} is now ${text(it, want)}, read back from the unit${said}.`);
        else tell(`${it.name} didn't change: the unit still gives ${after === undefined ? "nothing" : text(it, after)}${said}.` + (isBpm(id) ? " A MIDI clock may be setting it." : ""), true);
      });
    } catch (e) {
      if (sent) values.set(id, undefined);
      tell(`Couldn't change ${it.name}: ${e.message}.` + (sent ? " It may have changed all the same: tap Read again." : "") + (typeof usbHint === "function" ? usbHint(e) : ""), true);
    } finally { busy = false; draw(); }
  }

  async function read() {
    if (busy) return;
    const L = window.HXLIVE;
    if (!L || !L.unit) { tell("The page is still starting: try again in a moment.", true); return; }
    if (!navigator.usb) { tell("Reading the unit needs WebUSB: use Chrome or Edge on a computer.", true); return; }
    busy = true; tell("Reading the unit…"); draw();
    const got = new Map();
    let stopped = null;
    try {
      await L.unit(async api => {
        for (const it of ALL) {
          let v;
          try { v = await get(L, api, it.id); }
          catch (e) {
            // ids the stock firmware doesn't have: one that gets no answer at all ends the reading, the rest is good
            if (it.own && e.code !== "gone") { stopped = e; break; }
            throw e;
          }
          got.set(it.id, v);
        }
      });
      values = got; at = new Date();
      const missing = ALL.filter(it => !it.own && got.get(it.id) === undefined).map(it => it.name);
      const own = ALL.some(it => it.own && got.get(it.id) !== undefined);
      tell(`Read at ${at.toLocaleTimeString()}. Levels, the gate and the EQ can't be changed from here yet.` +
        (missing.length ? ` Not given by the unit: ${missing.join(", ")}.` : "") +
        (own ? "" : " The unit gave no Master Volume, Global EQ or input gate.") + (stopped ? ` (${stopped.message})` : ""), missing.length > 0);
    } catch (e) {
      tell("Couldn't read the unit: " + e.message + (typeof usbHint === "function" ? usbHint(e) : ""), true);
    } finally { busy = false; draw(); }
  }

  function saveCopy() {
    const file = { format: "hx-global-settings", version: 1, read: at.toISOString(),
      settings: ALL.map(it => { const v = values.get(it.id); return v === undefined ? { id: it.id, page: it.page, name: it.name, missing: true }
        : { id: it.id, page: it.page, name: it.name, value: v, shows: text(it, v) }; }) };
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: "application/json" })),
      download: `hx-globals-${at.toISOString().slice(0, 19).replace(/[T:]/g, "-")}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  let back = null;
  function open() { back = document.activeElement; page.hidden = false; app.inert = true; draw(); read(); }
  function close() { page.hidden = true; app.inert = false; if (back && back.isConnected) back.focus(); }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !page.hidden) close(); });

  // the button, in the top bar that render() rebuilds
  const header = window.renderHeader;
  window.renderHeader = function (...a) {
    const h = header(...a);
    const b = el("button", { class: "btn", onclick: open, title: "The unit's own settings, the same for every preset" }, "Set Globals…");
    const open1 = [...h.querySelectorAll(".btn.ic")][0];
    if (open1) open1.before(b); else h.append(b);
    return h;
  };
  window.HXGLOBALS = { open, close, read, ALL, get values() { return values; } };
  render();
})();
