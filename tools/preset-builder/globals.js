// globals.js - the unit's Global Settings on a page of their own ("Set Globals…" in the top bar). Loaded
// after live.js, whose session and request() it uses. It reads with op 24 {118: id} (as HX Edit does when it connects).
// A change is op 25 {118: id, 119: value}, then read back; only the ids in PAGES are ever written.
// Globals aren't in a preset, so the spare slot doesn't protect them: what can make the level jump asks first.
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
  // the ids with a range: [least, most, the +/- step, the EQ's reset value, log slider]. The firmware's own limits
  // (tools/globaleq_settings_patch.py, inputgate_patch.py); its EQ setter doesn't check them, so this page has to.
  // Master Volume stops at 1%: the firmware starts up at full volume when 0 was saved
  const RANGE = { 157: [0.01, 1, 0.01], 166: [-96, 0, 1], 167: [1, 100, 1],
    151: [19.9, 1000, 0.03, 19.9, 1], 152: [1000, 20100, 0.03, 20100, 1],
    153: [20, 495, 0.03, 110, 1], 154: [0.1, 10, 0.1, 0.707], 155: [-12, 12, 0.1, 0],
    156: [125, 8000, 0.03, 2000, 1], 158: [0.1, 10, 0.1, 0.707], 159: [-12, 12, 0.1, 0],
    160: [500, 18000, 0.03, 8000, 1], 161: [0.1, 10, 0.1, 0.707], 162: [-12, 12, 0.1, 0], 163: [-60, 12, 0.1, 0] };
  const EQ_ON = 150, EQ_LEVEL = 163, MASTER = 157, GATE = [165, 166, 167], IO = [31, 0, 2, 3];
  const GAINS = [155, 159, 162, EQ_LEVEL], EQ = Object.keys(RANGE).map(Number).filter(id => RANGE[id].length > 3);
  const isFloat = id => id === BPM || id === GLOBAL_BPM || (id in RANGE && !GATE.includes(id));
  // only the unit's own knobs mark these for saving (2026-12-05 and 12-07 patches): set over USB they work, but a power
  // cycle brings the old ones back, unless one of the knobs is turned afterwards, which saves them all
  const UNSAVED = id => id >= 150;
  const BPM = 16, GLOBAL_BPM = 15, CHANNEL = 9, TEMPO = 14;
  const bpmId = mode => Number(mode) === 2 ? GLOBAL_BPM : BPM, isBpm = id => id === BPM || id === GLOBAL_BPM;
  const bpmHelp = mode => ["This snapshot's tempo", "This preset's tempo", "The global tempo, for every preset"][Number(mode)] || "";
  const same = (a, b) => typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.002 + 1e-5 * Math.abs(a) : Number(a) === Number(b);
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
  #hxglobals .slide { display: flex; align-items: center; gap: 8px; flex: 1 1 230px; max-width: 330px; }
  #hxglobals .slide input { flex: 1; min-width: 80px; height: 40px; accent-color: var(--accent); }
  #hxglobals .slide button { width: 40px; height: 40px; padding: 0; font-size: 18px; }
  #hxglobals .slide .val { width: 70px; text-align: right; }
  #hxglobals .note { padding: 9px 12px; margin: 0 0 6px; border: 1px solid var(--line-2); border-radius: 9px; color: var(--muted); font-size: 13px; }
  #hxglobals .ask { position: fixed; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(0,0,0,.6); }
  #hxglobals .ask > div { width: min(520px, 100%); max-height: 100%; overflow: auto; padding: 18px; background: var(--panel); border: 1px solid var(--line-2); border-radius: var(--radius); }
  #hxglobals .ask p { margin: 0 0 12px; font-size: 15px; }
  #hxglobals .ask ul { margin: 0 0 14px; padding: 0; list-style: none; }
  #hxglobals .ask li { padding: 6px 0; border-top: 1px solid var(--line); }
  #hxglobals .ask li small { color: var(--warn); }
  #hxglobals .ask .row { display: flex; justify-content: flex-end; gap: 10px; }
  #hxglobals .none { color: var(--muted); }`;
  document.head.append(css);

  let hadOwn = false, unsure = false;                       // the unit has ids 150 up; a value was sent and not read back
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
  const pick = el("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: () => {
    const f = pick.files[0]; if (f) f.text().then(restore, e => tell("Couldn't open the file: " + e.message, true)); pick.value = ""; } });
  const put = el("button", { class: "btn", onclick: () => pick.click(), title: "Put back the settings from a saved copy; it shows what would change first" }, "Restore a copy…");
  const page = el("div", { id: "hxglobals", role: "dialog", "aria-label": "Global settings" },
    el("div", { class: "head" }, el("h1", {}, "Global settings"), say, every, again, keep, put, pick,
      el("button", { class: "btn primary", onclick: close }, "Done")), body);
  page.hidden = true;
  document.body.append(page);
  function tell(t, bad) { say.textContent = t; say.classList.toggle("bad", !!bad); }

  function draw() {
    again.disabled = busy; keep.disabled = put.disabled = busy || !values;
    every.textContent = opened.size ? "Close all" : "Open all";
    let focus = cols.contains(document.activeElement) && document.activeElement.dataset.k;
    const panels = PAGES.map(([title, items], n) => {
      const shown = items.filter(([id, , , , own]) => !own || (values && values.has(id) && values.get(id) !== undefined));
      if (!shown.length) return null;
      const isOpen = opened.has(title);
      const sets = el("div", { class: "sets", id: "hxg" + n, hidden: !isOpen }, UNSAVED(shown[0][0]) ? el("div", { class: "note" },
        "Changes here work at once, but the unit forgets them when it's switched off. To keep them, turn any knob on its own Master Volume, EQ or gate screens one step and back, then wait 10 seconds. If a screen that's already open on the unit doesn't follow, leave it and come back.") : null, shown.map(([id, name, how, help]) => {
        // the BPM row is whichever tempo counts; below it the global one, while that isn't it
        const inUse = isBpm(id) && values ? bpmId(values.get(TEMPO)) : null;
        if (id === GLOBAL_BPM && inUse === GLOBAL_BPM) return null;
        if (id === BPM) { if (inUse) id = inUse; name = "BPM"; help = values ? bpmHelp(values.get(TEMPO)) : ""; }
        const v = values ? values.get(id) : undefined;
        const right = v === undefined ? el("span", { class: "none" }, values ? "not read" : "–")
          : isBpm(id) && id === inUse ? bpmBox(id, v)
          : id === CHANNEL ? el("select", { disabled: busy, "aria-label": name, onchange: e => change(id, Number(e.target.value)) },
            Array.from({ length: 17 }, (_, i) => el("option", { value: i, selected: i === v }, how(i))))
          : id in RANGE && typeof v === "number" ? slider(id, name, how, v)
          : typeof how === "function" || !(Number(v) in how) ? el("span", { class: "val" }, text({ how }, v))
          : el("span", { class: "opts", role: "group", "aria-label": name }, how.map((o, i) =>
            el("button", { class: i === Number(v) ? "on" : "", "aria-pressed": String(i === Number(v)), disabled: busy, "data-k": `${id}/${i}`, onclick: () => change(id, i) }, o)));
        return el("div", { class: "set" }, el("div", { class: "nm" }, name, help ? el("small", {}, help) : null), right);
      }),
      // not a value: id 164's is where the firmware keeps the input gate, so never write it. A reset is the 13 values' defaults
      title === "Global EQ" ? el("div", { class: "set" }, el("div", { class: "nm" }, "Reset EQ",
        el("small", {}, "Sets the whole EQ back to on and flat")),
        el("button", { class: "btn", disabled: busy, onclick: resetEq }, "Reset EQ…")) : null);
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

  // a slider with - and +: it sends when let go, and the text follows the finger
  function slider(id, name, how, v) {
    const [lo, hi, step, , log] = RANGE[id], clamp = x => Math.min(hi, Math.max(lo, x));
    const tidy = x => id === 151 && x < 20 ? lo : clamp(GATE.includes(id) ? Math.round(x) : log ? (x >= 1000 ? Math.round(x / 10) * 10 : Math.round(x)) : Math.round(x / step) * step);
    const N = 1000, pos = x => Math.round(N * (log ? Math.log(clamp(x) / lo) / Math.log(hi / lo) : (clamp(x) - lo) / (hi - lo)));
    const val = k => tidy(log ? lo * (hi / lo) ** (k / N) : lo + (hi - lo) * k / N);
    const shows = el("span", { class: "val" }, how(v));
    const bar = el("input", { type: "range", min: 0, max: N, value: pos(v), disabled: busy, "aria-label": name, "aria-valuetext": how(v),
      oninput: () => { shows.textContent = how(val(Number(bar.value))); }, onchange: () => change(id, val(Number(bar.value))) });
    const nudge = d => el("button", { class: "btn", disabled: busy, "aria-label": `${name} ${d < 0 ? "down" : "up"}`, "data-k": `${id}/${d}`,
      onclick: () => { refocus = `${id}/${d}`; change(id, log ? tidy(v + d * Math.max(1, v * step)) : tidy(v + d * step)); } }, d < 0 ? "−" : "+");
    return el("span", { class: "slide" }, nudge(-1), bar, nudge(1), shows);
  }

  // asks in the page: resolves true to go ahead
  function ask(msg, list, okText) {
    return new Promise(resolve => {
      const done = ok => { box.remove(); document.removeEventListener("keydown", key, true); resolve(ok); };
      const key = e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } };
      const no = el("button", { class: "btn", onclick: () => done(false) }, "Cancel");
      const box = el("div", { class: "ask", role: "alertdialog", "aria-label": msg }, el("div", {}, el("p", {}, msg),
        list ? el("ul", {}, list.map(([t, warn]) => el("li", {}, t, warn ? el("small", {}, " – " + warn) : null))) : null,
        el("div", { class: "row" }, no, el("button", { class: "btn primary", onclick: () => done(true) }, okText))));
      document.addEventListener("keydown", key, true);
      page.append(box); no.focus();
    });
  }
  // why a change could make the level jump, or null
  function jump(id, from, to) {
    if (IO.includes(id)) return "the level can jump";
    if (id === MASTER && to - from > 0.101) return "louder";
    if (GAINS.includes(id) && to - from > 6.01) return "louder";
    return null;
  }

  // one value from the unit; undefined when it refuses the id
  async function get(L, api, id) {
    const r = await L.request(api, 24, PRESET.M([118, id]));
    return r.status === 0 && r.result && r.result[118] === id ? r.result[119] : undefined;
  }
  const item = id => isBpm(id) ? { name: "BPM", how: v => String(+v.toFixed(1)) } : ALL.find(x => x.id === id);

  // one value to the unit: read first (its value now, and the type it uses), sent, read back. Gives what came of it
  async function write(L, api, id, want) {
    const it = item(id), now = await get(L, api, id);
    if (!(isFloat(id) ? typeof now === "number" : typeof now === "boolean" || Number.isInteger(now)))
      throw new Error(`the unit didn't give ${it.name} first, so it wasn't sent`);
    values.set(id, now);
    if (same(now, want)) return { ok: true, already: true };
    values.set(id, undefined); unsure = true;
    const r = await L.request(api, 25, PRESET.M([118, id], [119, isFloat(id) ? PRESET.F(want) : typeof now === "boolean" ? !!want : want]));
    const after = await get(L, api, id);
    values.set(id, after); at = new Date(); unsure = false;
    return { ok: after !== undefined && same(after, want), after, said: r.status === 0 ? "" : ` (the unit answered with status ${r.status})` };
  }
  // runs fn(L, api) in a session, with the page off meanwhile
  async function work(what, fn) {
    busy = true; unsure = false; draw();
    try { const L = window.HXLIVE; await L.unit(api => fn(L, api)); }
    catch (e) {
      tell(`${what}: ${e.message}.` + (unsure ? " Something may have changed all the same: tap Read again." : "") + (typeof usbHint === "function" ? usbHint(e) : ""), true);
    } finally { busy = false; draw(); }
  }
  let refocus = null;                                        // the button just pressed, which is off while the unit answers
  async function change(id, want) {
    const it = item(id);
    if (busy || !it || !values || values.get(id) === undefined || same(values.get(id), want)) return;
    const why = jump(id, values.get(id), want);
    if (why && !await ask(`${it.name}: ${text(it, values.get(id))} to ${text(it, want)}. This can make the level jump, so turn your amp or interface down first.`, null, "Change it")) { draw(); return; }
    if (Array.isArray(it.how)) refocus = `${id}/${want}`;
    tell(`Changing ${it.name} to ${text(it, want)}…`);
    await work(`Couldn't change ${it.name}`, async (L, api) => {
      if (isBpm(id)) {                                       // Tempo may have been changed on the unit since it was read
        const mode = await get(L, api, TEMPO);
        values.set(TEMPO, mode);
        if (bpmId(mode) !== id) {
          for (const x of [BPM, GLOBAL_BPM]) values.set(x, await get(L, api, x));
          throw new Error("the Tempo setting was changed on the unit, so nothing was sent. The page now shows the tempo it uses");
        }
      }
      const r = await write(L, api, id, want);
      // which tempo is in use goes with these two
      if (id === TEMPO || isBpm(id)) for (const x of [BPM, GLOBAL_BPM]) if (x !== id) values.set(x, await get(L, api, x));
      if (r.already) tell(`${it.name} was already ${text(it, want)} on the unit.`);
      else if (r.ok) tell(`${it.name} is now ${text(it, want)}, read back from the unit${r.said}.`);
      else tell(`${it.name} didn't change: the unit ${r.after === undefined ? "gives nothing" : "still gives " + text(it, r.after)}${r.said}.` + (isBpm(id) ? " A MIDI clock may be setting it." : ""), true);
    });
  }

  // several in one go, stopping at the first that doesn't take
  async function changeAll(what, list, done) {
    let n = 0;
    await work(what, async (L, api) => {
      for (const [id, want] of list) {
        const it = item(id);
        tell(`${it.name}: ${text(it, want)}… (${n + 1} of ${list.length})`);
        const r = await write(L, api, id, want).catch(e => { e.message = `${e.message}, at ${it.name} (${n} of ${list.length} done)`; throw e; });
        if (!r.ok) throw new Error(`${it.name} didn't take${r.said}, so it stopped there (${n} of ${list.length} done)`);
        n++;
      }
      for (const x of [BPM, GLOBAL_BPM]) values.set(x, await get(L, api, x));
      tell(done);
    });
  }

  async function resetEq() {
    if (busy) return;
    if (!await ask("Set the whole Global EQ back to on and flat? Your EQ settings on the unit are replaced, and the level can change if it's turned down now.", null, "Reset EQ")) return;
    // the bands first, then its level, then on
    await changeAll("The EQ reset didn't finish", [...EQ.filter(id => id !== EQ_LEVEL), EQ_LEVEL].map(id => [id, RANGE[id][3]]).concat([[EQ_ON, 1]]),
      "The Global EQ is on and flat, read back from the unit.");
  }

  // a saved copy back to the unit: checked, compared with the unit as it is now, shown, and only what differs is sent
  async function restore(src) {
    if (busy) return;
    let file;
    try { file = JSON.parse(src); } catch (e) { file = null; }
    if (!file || !/^(hxusb|hx)-global-settings$/.test(file.format) || !Array.isArray(file.settings)) { tell("That file isn't a saved copy of the global settings.", true); return; }
    if (!await read()) return;
    const want = new Map(), bad = [];
    for (const x of file.settings) {
      const it = x && ALL.find(y => y.id === x.id);
      if (!it || x.missing || x.id === BPM) continue;        // 16 is the preset's tempo, not a global setting
      const v = x.value, [lo, hi] = RANGE[x.id] || (x.id === GLOBAL_BPM ? [20, 240] : x.id === CHANNEL ? [0, 16] : [0, it.how.length - 1]);
      const fine = typeof v === "boolean" ? hi === 1 && !(x.id in RANGE) : typeof v === "number" && v > lo - 0.01 && v < hi + 0.01 && (isFloat(x.id) || Number.isInteger(v));
      if (fine) want.set(x.id, v); else bad.push(it.name);
    }
    if (bad.length) { tell(`The file has values the unit can't take (${bad.join(", ")}), so nothing was sent.`, true); return; }
    const skipped = [], global = Number(want.get(TEMPO) ?? values.get(TEMPO)) === 2, list = [];
    for (const [id, v] of want) {
      if (values.get(id) === undefined) { skipped.push(ALL.find(x => x.id === id).name); continue; }
      if (same(values.get(id), v)) continue;
      if (id === GLOBAL_BPM && !global) { skipped.push("Global BPM (only while Tempo is Global)"); continue; }
      list.push([id, v]);
    }
    const not = skipped.length ? ` Not restored: ${skipped.join(", ")}.` : "";
    if (!list.length) { tell("The unit already has the settings in that copy." + not); return; }
    // Tempo before the global tempo, and what can get louder last
    list.sort((a, b) => (b[0] === TEMPO) - (a[0] === TEMPO) || !!jump(a[0], values.get(a[0]), a[1]) - !!jump(b[0], values.get(b[0]), b[1]));
    const when = new Date(file.read), from = isNaN(when) ? "" : ` from ${when.toLocaleString()}`;
    if (!await ask(`Restore the copy${from}? ${list.length === 1 ? "This setting changes" : `These ${list.length} settings change`} on the unit.${not}`, list.map(([id, v]) => {
      const it = ALL.find(x => x.id === id);
      return [`${it.page}: ${it.name}, ${text(it, values.get(id))} → ${text(it, v)}`, jump(id, values.get(id), v)];
    }), "Restore")) { tell("Nothing was restored."); return; }
    await changeAll("The restore didn't finish", list, `Restored ${list.length} setting${list.length === 1 ? "" : "s"}, each read back from the unit.${not}` +
      (list.some(([id]) => UNSAVED(id)) ? " To keep Master Volume, the gate and the EQ, turn one of their knobs on the unit." : ""));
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
      values = got; at = new Date(); hadOwn = ALL.some(it => it.own && got.get(it.id) !== undefined);
      const missing = ALL.filter(it => !it.own && got.get(it.id) === undefined).map(it => it.name);
      tell(`Read at ${at.toLocaleTimeString()}.` +
        (missing.length ? ` Not given by the unit: ${missing.join(", ")}.` : "") +
        (hadOwn ? "" : " The unit gave no Master Volume, Global EQ or input gate.") + (stopped ? ` (${stopped.message})` : ""), missing.length > 0);
      return true;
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
  window.HXGLOBALS = { open, close, read, restore, ALL, get values() { return values; } };
  render();
})();
