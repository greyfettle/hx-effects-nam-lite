// tempo.js - the preset's tempo in the builder: a BPM box and a Tap button beside the preset name. Loaded after the
// builder's own script (whose top-level functions it wraps) and before live.js, which sends changes to the unit.
//
// A preset blob holds the tempo twice (float32): [5][16], the preset's, and [10][10][k][5], one for each snapshot.
// Which of them counts is the unit's Global Settings' choice (per snapshot, per preset or global). The editor keeps both in
// state.snaps (bpm, bpms), so the page's own save, file and "unsaved changes" checks include them. Without a tempo
// (a new preset, a file from before this) the box is empty and Send keeps what the slot has, as it always did.
(function () {
  "use strict";
  const MIN = 20, MAX = 240;
  const same = (a, b) => a === b || (a != null && b != null && Math.fround(a) === Math.fround(b));
  const usable = v => typeof v === "number" && isFinite(v) && v >= MIN && v <= MAX;
  const shown = v => v == null ? "" : String(Math.round(v * 10) / 10);

  // ---------- the control: the same nodes in every redraw ----------
  const css = document.createElement("style");
  css.textContent = `
  .bpm { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .bpm input { width: 64px; background: var(--panel-2); color: inherit; border: 1px solid var(--line); border-radius: 9px;
    padding: 7px 8px; font: inherit; font-size: 15px; color: var(--text); text-align: center; }
  .bpm .btn { touch-action: manipulation; -webkit-user-select: none; user-select: none; }`;
  document.head.append(css);
  const box = el("input", { id: "presetBpm", type: "text", inputmode: "decimal", autocomplete: "off", maxlength: "5", placeholder: "–",
    title: `The preset's tempo, ${MIN} to ${MAX} BPM. Empty: Send keeps the tempo the slot has` });
  const tap = el("button", { class: "btn", type: "button", id: "tapTempo", title: "Tap the tempo: two taps or more" }, "Tap");
  const wrap = el("div", { class: "bpm" }, box, el("label", { for: "presetBpm" }, "BPM"), tap);
  let typing = false, redrawing = false;
  function show() { if (!typing) box.value = shown(state.snaps.bpm); }

  function set(v) {
    const sn = state.snaps, old = sn.bpm;
    if (same(old, v)) { show(); return; }
    // snapshots that had the preset's tempo go along with it, and so does the one in use; others keep their own
    if (sn.bpms) sn.bpms = sn.bpms.map((x, k) => k === sn.cur || same(x, old) ? v : x);
    sn.bpm = v;
    show(); save();
  }
  function commit() {
    if (redrawing || !typing) return;                      // a redraw takes the box out of the page for a moment
    typing = false;
    const t = box.value.trim().replace(",", ".");
    if (t === "" || t === shown(state.snaps.bpm)) { show(); return; }
    const v = Number(t);
    if (!usable(v)) { toast(`The tempo is ${MIN} to ${MAX} BPM.`); show(); return; }
    set(v);
  }
  box.addEventListener("input", () => { typing = true; });
  box.addEventListener("blur", commit);
  box.addEventListener("keydown", e => {
    if (e.key === "Enter") { commit(); box.blur(); }
    else if (e.key === "Escape") { typing = false; show(); box.blur(); }
  });

  // Tap: the mean of the last taps' distances, to a whole BPM; a pause longer than a beat at 20 BPM starts again
  let taps = [];
  function onTap(t) {
    if (taps.length && t - taps[taps.length - 1] > 60000 / MIN + 100) taps = [];
    taps.push(t); if (taps.length > 8) taps.shift();
    if (taps.length < 2) return;
    typing = false;
    set(Math.min(MAX, Math.max(MIN, Math.round(60000 * (taps.length - 1) / (t - taps[0])))));
  }
  tap.addEventListener("pointerdown", e => { if (e.button === 0) onTap(e.timeStamp); });
  tap.addEventListener("keydown", e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) onTap(e.timeStamp); });

  // ---------- the builder's functions ----------
  const around = (name, f) => { const g = window[name]; window[name] = function (...a) { return f.call(this, g, a); }; };
  around("render", (g, a) => { redrawing = true; try { return g(...a); } finally { redrawing = false; } });
  around("renderHeader", (g, a) => {
    const h = g(...a), name = h.querySelector("#presetName");
    if (name) name.after(wrap); else h.append(wrap);
    show();
    return h;
  });
  around("loadFromBlob", (g, a) => { const r = g(...a); Object.assign(state.snaps, read(a[0])); return r; });
  around("buildSpec", (g, a) => { const r = g(...a); r.spec.bpm = state.snaps.bpm; r.spec.bpms = state.snaps.bpms; return r; });
  around("hlxFrame", (g, a) => {
    const t = g(...a), tone = t.data.tone, sn = state.snaps;
    if (sn.bpm != null) {
      tone.global["@tempo"] = sn.bpm;
      for (let k = 0; tone["snapshot" + k]; k++) tone["snapshot" + k]["@tempo"] = (sn.bpms || [])[k] ?? sn.bpm;
    }
    return t;
  });
  around("importHlx", (g, a) => {
    const r = g(...a), tone = a[0].data.tone, v = tone.global && tone.global["@tempo"];
    if (usable(v)) {
      state.snaps.bpm = v;
      state.snaps.bpms = state.snaps.names.map((_, k) => { const x = tone["snapshot" + k] && tone["snapshot" + k]["@tempo"]; return usable(x) ? x : v; });
      show(); save();
    }
    return r;
  });

  // ---------- the blob ----------
  function read(blob) {
    const body = PRESET.parse(blob).body, v = body[5] && body[5][16];
    if (typeof v !== "number") return {};
    return { bpm: v, bpms: body[10][10].slice(0, state.snaps.names.length).map(s => typeof s[5] === "number" ? s[5] : v) };
  }
  function write(blob, bpm, bpms) {
    const put = (path, v) => {
      const at = PRESET.spans(blob).get(path.join(","));
      if (!at) return;
      blob = at[2] === 0xca ? PRESET.setInPlace(blob, path, v) : PRESET.replaceNode(blob, path, PRESET.F(v));
    };
    put([5, 16], bpm);
    PRESET.parse(blob).body[10][10].forEach((_, k) => put([10, 10, k, 5], (bpms || [])[k] ?? bpm));
    return blob;
  }
  const build = PRESET.build;
  PRESET.build = (base, spec, ...rest) => {
    const blob = build(base, spec, ...rest);
    return spec.bpm == null ? blob : write(blob, spec.bpm, spec.bpms);
  };

  window.TEMPO = { show, onTap };
  render();
})();
