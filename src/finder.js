// Settings finder (runs inside VR in an Arcade stage, the Ravine: the heaviest stage, so what holds there holds in
// the others). Two parts, about 3 minutes in all; the player is held still and cannot be hurt, and is moved only by
// teleport jumps at a fixed heading (no motion, no turning by the program) during the speed test; during the choices
// you walk and turn with the sticks as in play (the game stays paused, the gun does not fire).
//
// 1. Speed test (about 30 s): at three spots, three internal resolutions are held and the render work is measured with
//    a one-pixel readback after every frame (the GPU waited for). Per spot a fit  work = a + b * rows^2  (cost follows
//    the pixel count). From the worst spot: the most internal rows that keep the work under 85 % of the frame budget,
//    for a 30, a 36 and a 72 fps target, with a margin for roll correction (its rolled bounding box).
// 2. "1 or 2?" (about 2 min, 8 to 14 choices): only settings this headset can hold are shown. Two versions of the
//    same view; A or X shows 1, B or Y shows 2, the trigger picks the one on screen (after both were seen), a stick
//    click says "same". The questions walk one setting at a time: pixel size (art rows), then pixel smoothness
//    (internal rows per art row), then frame rate (30, 36 or 72 fps target); two questions are asked again, sides
//    swapped, to check the answers hold. Blind: the headset shows only "1" and "2".
// The winner is saved for this headset and this map type (localStorage, keyed by the browser's user agent): forest maps
// and terrain maps each keep their own, found in their own map (the Woods, the Ravine).

const SETTLE = 900, SYNC = 1500;
const ARTS = [180, 220, 270, 320, 360, 420];
const HZS = [30, 36, 72]; // frame-rate targets: 30 (sharper, the display at 60 or 90 Hz for an even cadence), 36 (half of 72 Hz), 72
const MULTS = [1, 2, 3];
const HEADROOM = 0.85, ROLL_M = 1.1; // budget share; roll correction margin on rows (about 1.2x the pixels, a 5-6 degree roll)
const MIN_VIEW = 1200, MAX_Q = 14;
export const FINDER_KEY = 'pixtura.finder.v1';

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const f1 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(1));
const same = (x, y) => x && y && x.hz === y.hz && x.art === y.art && x.rows === y.rows;
const desc = (c) => `${c.art} art rows · ${c.rows} internal (${(c.rows / c.art).toFixed(1)}x) · ${c.hz} fps target`;

// two saved results per headset, one per map type: 'forest' (tree maps: the Forest Walk, the Zombie Lab, the Village,
// the Woods…) and 'terrain' (rock and mesh maps: the Ravine, the Terrain Lab). An older single result came from the Ravine.
export const KINDS = { forest: 'forest maps', terrain: 'terrain maps' };
const rec = (all, ua) => { const r = all[ua]; return !r ? {} : r.art != null ? { terrain: r } : r; };
export function loadProfile(kind, ua = navigator.userAgent) {
  try { const all = JSON.parse(localStorage.getItem(FINDER_KEY) || '{}'); return rec(all, ua)[kind] || null; } catch (e) { return null; }
}
export function saveProfile(p, kind, ua = navigator.userAgent) {
  try { const all = JSON.parse(localStorage.getItem(FINDER_KEY) || '{}'), r = rec(all, ua); if (p) r[kind] = p; else delete r[kind];
    if (Object.keys(r).length) all[ua] = r; else delete all[ua]; localStorage.setItem(FINDER_KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
}

export class SettingsFinder {
  // zl: the Zombie Lab; presets: the stage's spots; ar: the AdaptiveRes controller; bounds(): [maxRows, minRows];
  // o: { spots, setArt(v), onDone(profile), deroll, name, levels }
  constructor(S, zl, presets, ar, bounds, o = {}) {
    this.S = S; this.zl = zl; this.presets = presets; this.ar = ar; this.bounds = bounds; this.o = o; this.mode = 'finder';
    this.name = o.name || 'stage'; this.spots = (o.spots || ['start', 'slot', 'basin']).filter((k) => presets[k]);
    this.active = false; this.done = false; this.adaptiveStep = false; this.noSync = false;
    this.meas = {}; this.fits = {}; this.qs = []; this.btn = {}; this.presses = {}; this.phase = 'idle';
  }
  place(k) { const p = this.presets[k], Z = this.zl.state; if (!p || !Z.pl) return; Z.pl.place(p.pos[0], p.pos[2], p.yaw); this.at = k; }
  setArt(v) { if (this.o.setArt) this.o.setArt(v); else this.S.artRows = v; }
  start(now) {
    const S = this.S, A = this.ar, Z = this.zl.state, P = Z.pl;
    this.saved = { meter: S.meter, hud: S.hud, art: S.artRows, mode: A.cfg.mode, hz: A.cfg.hz, sw: S.sw, inv: P.cfg.invulnerable, mag: P.mag, reserve: P.reserve };
    S.meter = true; S.hud = true; S.sw = false;
    P.cfg.invulnerable = true; P.hp = P.cfg.health; P.alive = true; Z.hold = true; if (Z.horde) Z.horde.clear();
    A.cfg.mode = 'locked';
    const [mx] = this.bounds(); this.maxR = mx;
    this.levels = (this.o.levels || [0.25, 0.55, 1].map((f) => Math.round(Math.max(180, mx * f)))).filter((r, i, a) => a.indexOf(r) === i);
    this.steps = []; for (const s of this.spots) for (const r of this.levels) this.steps.push({ s, r });
    this.deroll = this.o.deroll != null ? !!this.o.deroll : !!S.deroll;
    this.tAll = now; this.i = -1; this.active = true; this.noSync = true; this.place(this.spots[0]); this.phase = 'intro1'; this.introT = now; // a card first: what happens, then the trigger starts it
  }
  restore() {
    const S = this.S, v = this.saved; if (!v) return; this.saved = null; this.savedHud = { meter: v.meter, hud: v.hud };
    S.sw = v.sw; S.rtRows = 0; this.setArt(v.art); this.ar.cfg.mode = v.mode; this.ar.cfg.hz = v.hz;
    this.adaptiveStep = false; this.noSync = false;
    const Z = this.zl.state; Z.hold = false; Z.walk = false; if (Z.pl) { Z.pl.cfg.invulnerable = v.inv; Z.pl.hp = Z.pl.cfg.health; Z.pl.alive = true; }
    if (Z.horde) Z.horde.clear(); if (this.zl.testReset) this.zl.testReset();
    if (Z.pl) { Z.pl.mag = v.mag; Z.pl.reserve = v.reserve; }
  }
  // ---- part 1: speed test
  nextSpeed(now) {
    this.i++; this.t0 = now; this.work = [];
    if (this.i >= this.steps.length) { this.fit(); this.buildCands(); this.phase = 'intro2'; this.introT = now; this.noSync = true; this.q = 0; this.plan = { stage: 'art', hz: 36 }; return; } // the card for part 2: the buttons
    const st = this.steps[this.i], prev = this.steps[this.i - 1];
    if (!prev || prev.s !== st.s) this.place(st.s);
    this.setArt(Math.min(ARTS[0], st.r)); this.S.rtRows = st.r; this.noSync = false;
  }
  fit() { // least squares  work = a + b * r^2  per spot
    for (const s of this.spots) {
      const pts = (this.meas[s] || []).filter((p) => isFinite(p.w)); if (pts.length < 2) continue;
      const n = pts.length, X = pts.map((p) => p.r * p.r), Y = pts.map((p) => p.w), mx = X.reduce((a, b) => a + b) / n, my = Y.reduce((a, b) => a + b) / n;
      let sxy = 0, sxx = 0; for (let k = 0; k < n; k++) { sxy += (X[k] - mx) * (Y[k] - my); sxx += (X[k] - mx) ** 2; }
      const b = Math.max(1e-9, sxx > 0 ? sxy / sxx : 0), a = Math.max(0, my - b * mx); this.fits[s] = { a, b };
    }
  }
  predict(rows) { // worst spot, with the roll correction margin
    const r = rows * (this.deroll ? ROLL_M : 1); let w = 0;
    for (const s in this.fits) { const f = this.fits[s]; w = Math.max(w, f.a + f.b * r * r); }
    return w;
  }
  rMax(hz) { // the most internal rows that keep the predicted work under the headroom
    const B = 1000 / hz * HEADROOM; let r = this.maxR;
    for (const s in this.fits) { const f = this.fits[s]; r = Math.min(r, f.a >= B ? 0 : Math.sqrt((B - f.a) / f.b) / (this.deroll ? ROLL_M : 1)); }
    return Math.floor(r);
  }
  buildCands() {
    this.cap = Object.fromEntries(HZS.map((h) => [h, this.rMax(h)])); this.cands = [];
    for (const hz of HZS) for (const art of [...new Set([...ARTS, Math.floor(this.cap[hz] / 10) * 10])].filter((a) => a >= ARTS[0]).sort((x, y) => x - y)) { // plus the finest size each target can hold
      if (art > this.cap[hz]) continue;
      for (const m of MULTS) {
        const rows = Math.max(art, Math.min(art * m, this.cap[hz])), c = { hz, art, rows, mult: m };
        const old = this.cands.find((x) => same(x, c)); if (old) old.mult = Math.max(old.mult, m); else this.cands.push(c);
      }
    }
    if (!this.cands.length) this.cands.push({ hz: 36, art: ARTS[0], rows: ARTS[0], mult: 1, over: true }); // nothing holds: the lightest
  }
  arts(hz) { return [...new Set(this.cands.filter((c) => c.hz === hz).map((c) => c.art))].sort((a, b) => a - b); }
  smooth(hz, art) { // smoothest first; versions too close to tell apart (internal rows within 25 %) are not asked about
    const L = this.cands.filter((c) => c.hz === hz && c.art === art).sort((a, b) => b.rows - a.rows), out = [];
    for (const c of L) if (!out.length || out[out.length - 1].rows >= c.rows * 1.25) out.push(c);
    return out;
  }
  best(hz, art, ratio) { // the version at this art row count: the smoothest, or the one nearest the given smoothness
    const L = this.smooth(hz, art); if (!L.length) return null;
    return ratio == null ? L[0] : L.reduce((p, c) => (Math.abs(c.rows / c.art - ratio) < Math.abs(p.rows / p.art - ratio) ? c : p));
  }
  // ---- part 2: the questions (one setting at a time)
  nextQuestion(now) {
    const pair = this.q >= MAX_Q ? null : this.nextPair();
    if (!pair) { this.finish(now); return; }
    const [x, y, why, orig] = pair, flip = !orig && this.q % 2 === 1; // sides alternate (no fixed side for the better guess)
    this.cur = { n: this.q + 1, v: flip ? [y, x] : [x, y], why, orig, t0: now, shown: null, seen: [false, false], viewMs: [0, 0], iv: [[], []], lastT: now, switchT: now };
    if (this.q === 0) this.place(this.spots[0]); // then you walk where you like (the sticks, as in play)
    this.show(0, now);
  }
  nextPair() {
    const P = this.plan;
    for (let guard = 0; guard < 12; guard++) {
      if (P.stage === 'art') { // pixel size: a staircase from the art row count nearest 270
        const A = this.arts(P.hz); if (!A.length) { P.stage = 'fps'; continue; }
        if (P.art == null) { P.art = A.reduce((p, c) => (Math.abs(c - 270) < Math.abs(p - 270) ? c : p)); P.dir = null; P.choice = this.best(P.hz, P.art); } // the default answer: the smoothest at that size
        const i = A.indexOf(P.art), up = A[i + 1], dn = A[i - 1];
        const other = P.dir === 'down' ? dn : P.dir === 'up' ? up : (up != null ? up : dn);
        if (other == null || P.stop) { P.stage = 'smooth'; P.stop = false; continue; }
        P.other = other; return [this.best(P.hz, P.art), this.best(P.hz, other), 'pixel size'];
      }
      if (P.stage === 'smooth') { // pixel smoothness at the chosen pixel size
        const L = this.smooth(P.hz, P.art); P.sm = P.sm || { k: 0 };
        if (L.length < 2 || P.sm.k >= 2) { P.stage = 'fps'; P.sm = null; continue; }
        if (P.sm.k === 0) { P.sm.k = 1; return [L[0], L[L.length - 1], 'pixel smoothness']; }
        const mid = L[L.length >> 1]; P.sm.k = 2;
        if (L.length < 3 || same(mid, P.choice)) continue;
        return [P.choice, mid, 'pixel smoothness'];
      }
      if (P.stage === 'fps') { // the frame-rate targets not tried yet, one at a time, against the chosen look
        P.fpsTried = P.fpsTried || [P.hz]; if (!P.fpsTried.includes(P.hz)) P.fpsTried.push(P.hz);
        const oh = HZS.filter((h) => !P.fpsTried.includes(h)).sort((a, b) => (a < P.hz ? 0 : 1) - (b < P.hz ? 0 : 1) || Math.abs(a - P.hz) - Math.abs(b - P.hz))[0]; // slower (sharper) first
        if (oh == null || !P.choice) { P.stage = 'check'; continue; }
        P.fpsTried.push(oh); const alt = this.fpsAlt(oh, P.choice);
        if (!alt) continue;
        return [P.choice, alt, 'frame rate']; // a win for the other target walks pixel size and smoothness again there
      }
      if (P.stage === 'check') { // two earlier questions again, sides swapped
        P.checks = P.checks || this.qs.filter((q) => q.pick != null && q.pick !== 'same' && !q.check).slice(0, 1).concat(this.qs.filter((q) => q.why === 'frame rate' && q.pick !== 'same').slice(-1));
        P.checks = P.checks.filter((q, i, a) => a.indexOf(q) === i);
        const q = P.checks.shift(); if (!q) return null;
        return [q.v[1], q.v[0], 'check: ' + q.why, q]; // sides swapped (not re-flipped)
      }
    }
    return null;
  }
  fpsAlt(hz, ch) { // the look at another frame-rate target that shows the difference: a slower target the same pixel size
    // made smoother (or else the next size up, sharper), a faster one the nearest size it can hold
    const A = this.arts(hz); if (!A.length) return null;
    const far = (c) => c && !same(c, ch) && !(c.art === ch.art && Math.max(c.rows, ch.rows) < 1.25 * Math.min(c.rows, ch.rows));
    if (hz < ch.hz) { for (const a of A.filter((x) => x >= ch.art)) { const c = this.best(hz, a); if (far(c)) return c; } return null; }
    const art = A.filter((a) => a <= ch.art).pop() || A[0], c = this.best(hz, art, ch.rows / ch.art); return c && !same(c, ch) ? c : null;
  }
  show(k, now) {
    const c = this.cur; if (!c) return;
    if (c.shown != null) c.viewMs[c.shown] += now - c.lastT;
    c.shown = k; c.seen[k] = true; c.lastT = now; c.switchT = now;
    const v = c.v[k]; this.setArt(v.art); this.S.rtRows = v.rows; if (this.ar.cfg.hz !== v.hz) { this.ar.cfg.hz = v.hz; if (this.o.onHz) this.o.onHz(v.hz); } // the display rate follows (30: 60 or 90 Hz)
  }
  answer(pick, now) { // pick: 0, 1 or 'same'
    const c = this.cur, P = this.plan; if (!c) return false;
    if (pick !== 'same' && !(c.seen[0] && c.seen[1])) { this.flash = { t: performance.now(), text: 'E see both versions first (A and B)' }; return false; } // both first
    if (c.shown != null) { c.viewMs[c.shown] += now - c.lastT; c.lastT = now; }
    if (c.viewMs[0] + c.viewMs[1] < MIN_VIEW) { this.flash = { t: performance.now(), text: 'E look a moment longer, then press again' }; return false; }
    this.flash = { t: performance.now(), text: pick === 'same' ? 'H got it: the two look the same' : `H got it: you kept version ${pick + 1}` }; // a confirmation on the panel
    const rec = { n: c.n, why: c.why, v: c.v, pick, ms: now - c.t0, viewMs: c.viewMs.map(Math.round), fps: c.iv.map((a) => (a.length ? 1000 / med(a) : NaN)), check: c.why.startsWith('check') };
    this.qs.push(rec); this.q++;
    const win = pick === 'same' ? (this.predict(c.v[0].rows) <= this.predict(c.v[1].rows) ? c.v[0] : c.v[1]) : c.v[pick]; // "same": the lighter one
    if (rec.check) { const orig = c.orig; rec.of = orig ? orig.n : null;
      rec.agree = orig ? (orig.pick === 'same' || pick === 'same' ? null : same(orig.v[orig.pick], c.v[pick])) : null; }
    else if (c.why === 'pixel size') {
      const moved = win.art !== P.art;
      if (moved) { P.dir = win.art > P.art ? 'up' : 'down'; P.art = win.art; }
      else if (P.dir == null && P.other > P.art && pick !== 'same') P.dir = 'down'; // kept against the bigger count: try the smaller side once
      else P.stop = true;
      if (pick === 'same') P.stop = true; P.choice = win;
    } else if (c.why === 'pixel smoothness') P.choice = win;
    else if (c.why === 'frame rate') {
      if (win.hz !== P.hz && pick !== 'same') { P.hz = win.hz; P.art = win.art; P.dir = null; P.stage = 'art'; P.stop = false; P.choice = win; P.fpsWon = true; } // explore the new frame rate
      else P.choice = P.choice || win;
    }
    this.cur = null; this.nextQuestion(now); return true;
  }
  finish(now) {
    const P = this.plan, w = P.choice || this.cands[0];
    const checks = this.qs.filter((q) => q.check && q.agree != null);
    this.winner = w; this.profile = { kind: this.o.kind || 'terrain', art: w.art, ss: w.mult, rows: w.rows, hz: w.hz, at: new Date().toISOString(), stage: this.name,
      consistent: checks.length ? `${checks.filter((q) => q.agree).length}/${checks.length}` : '–' };
    this.cur = null; this.restore(); this.active = false; this.done = true; this.doneAt = now;
    if (this.o.onDone) this.o.onDone(this.profile);
    this.sendLog();
  }
  sendLog() { if (this.o.onLog && !this.sent) { this.sent = true; this.o.onLog(this.text()); } } // saved for Claude at once (not only when VR is left)
  quit(now) { // hold B and Y: stop the finder (nothing saved) and leave VR; after the end, just leave VR
    if (this.active) { this.quitted = true; this.cur = null; this.restore(); this.active = false; this.done = true; this.doneAt = now; this.sendLog(); }
    this.closed = true; if (this.savedHud) { Object.assign(this.S, this.savedHud); this.savedHud = null; }
    if (this.o.onLeave) this.o.onLeave();
  }
  // ---- input: either hand; A/X show 1, B/Y show 2, trigger picks the one on screen, a stick click says "same"
  input(sources, now, pulse) {
    if (!this.active && !(this.done && !this.closed)) return;
    for (const src of sources) {
      const gp = src.gamepad; if (!gp) continue;
      const key = src.handedness, prev = this.btn[key] || [], on = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), edge = (i) => on(i) && !prev[i];
      for (let i = 0; i < gp.buttons.length; i++) if (edge(i)) { const k = `${key} ${i}`; this.presses[k] = (this.presses[k] || 0) + 1; } // for the log: what the headset reports
      if (!this.active) { if (edge(0)) { this.closed = true; if (this.savedHud) { Object.assign(this.S, this.savedHud); this.savedHud = null; } } } // the result card: the trigger plays on
      else if (this.phase === 'intro1' || this.phase === 'intro2') { if (edge(0) && this.press('go', now) && pulse) pulse(gp, 1); }
      else if (this.phase !== 'pref') { /* the speed test: nothing to press */ }
      else if (edge(4)) { if (this.press('1', now) && pulse) pulse(gp, 1); } else if (edge(5)) { if (this.press('2', now) && pulse) pulse(gp, 2); }
      else if (edge(0)) { if (this.press('pick', now) && pulse) pulse(gp, 2); }
      else if (edge(1) || edge(3)) { if (this.press('same', now) && pulse) pulse(gp, 1); } // grip or stick click: the two look the same
      this.btn[key] = gp.buttons.map((b) => b.pressed);
    }
    const by = !!(this.btn.left && this.btn.left[5] && this.btn.right && this.btn.right[5]); // B and Y held together
    if (!by) this.quitT = null; else if (this.quitT == null) this.quitT = now; else if (now - this.quitT > 1500) { this.quitT = null; this.quit(now); }
  }
  press(b, now) { // also the desktop test's way in
    if (b === 'go') { // the intro cards: the trigger starts the next part (not in the first second: no accidental start)
      if (now - this.introT < 1000) return false;
      if (this.phase === 'intro1') { this.phase = 'speed'; this.nextSpeed(now); return true; }
      if (this.phase === 'intro2') { this.phase = 'pref'; this.zl.state.walk = true; this.nextQuestion(now); return true; } // the choices: walk and turn freely (the game stays paused, no firing, no harm)
      return false;
    }
    const c = this.cur; if (!c) return false;
    if (b === '1' || b === '2') { const k = b === '1' ? 0 : 1; if (c.shown !== k) this.show(k, now); return true; }
    if (b === 'pick') return this.answer(c.shown, now);
    if (b === 'same') return this.answer('same', now);
    return false;
  }
  frame(now, iv, cpu) {
    if (this.done && this.savedHud && now - this.doneAt > 15000) { Object.assign(this.S, this.savedHud); this.savedHud = null; } // the result panel goes by itself
    if (!this.active) return;
    const Z = this.zl.state; if (Z.pl) { Z.pl.hp = Z.pl.cfg.health; Z.pl.alive = true; }
    if (this.phase === 'speed') {
      const el = now - this.t0, st = this.steps[this.i];
      if (el > SETTLE) this.work.push(cpu);
      if (el > SETTLE + SYNC) { (this.meas[st.s] = this.meas[st.s] || []).push({ r: st.r, w: med(this.work), n: this.work.length }); this.nextSpeed(now); }
      return;
    }
    const c = this.cur; if (c && c.shown != null && now - c.switchT > 300 && iv > 0 && iv < 200) c.iv[c.shown].push(iv);
  }
  lines() {
    const qh = this.quitT != null ? [`E leaving… keep holding (${Math.max(0, 1.5 - (performance.now() - this.quitT) / 1000).toFixed(1)} s)`] : ['M hold B and Y together: quit the finder'];
    const L = this.lines0(); return this.active ? [...L, ...qh] : this.done && !this.closed && this.winner ? [...L, 'H trigger: play on · hold B and Y: leave VR'] : L;
  }
  lines0() {
    if (this.active && this.phase === 'intro1') return ['H SETTINGS FINDER', 'M Finds the best look this headset can run.', 'M Step 1 (30 s): stand still, look ahead,', 'M   while it measures the headset.', 'M Step 2 (2 min): pick the better of two looks,', 'M   about 10 times.', 'H Pull the trigger to start step 1'];
    if (this.active && this.phase === 'intro2') return ['H STEP 2: WHICH LOOKS BETTER?', 'M You get two versions of this view.', 'M A or X button: show version 1', 'M B or Y button: show version 2', 'M Walk, turn and look around as you like.', 'M Trigger: keep the version you see now', 'M Grip or stick click: the two look the same', 'H Pull the trigger to start step 2'];
    if (this.active && this.phase === 'speed') return [`H SETTINGS FINDER 1/2 · speed ${this.i + 1}/${this.steps.length}`, `M ${this.steps[this.i].s} · ${this.steps[this.i].r} rows`, 'H stand still, look straight ahead', 'M about 30 seconds'];
    if (this.active) {
      const c = this.cur; if (!c) return ['H SETTINGS FINDER'];
      const left = Math.max(0, MIN_VIEW - c.viewMs[0] - c.viewMs[1] - (c.shown != null ? performance.now() - c.lastT : 0));
      const fl = this.flash && performance.now() - this.flash.t < 1600 ? [this.flash.text] : [];
      const next = !c.seen[1] ? 'H press B or Y to see version 2' : !c.seen[0] ? 'H press A or X to see version 1' : left > 0 ? 'M keep comparing…' : 'H trigger: keep the version you see now';
      return [...fl, `H CHOICE ${c.n} · YOU SEE VERSION ${c.shown === 0 ? '1' : '2'}`, next, 'M A or X: version 1 · B or Y: version 2', 'M walk and look around as you like', 'M grip or stick click: they look the same'];
    }
    if (this.error) return ['E FINDER STOPPED: ' + this.error, 'H results so far also on the page'];
    if (this.quitted) return ['H SETTINGS FINDER STOPPED', 'M nothing saved · leaving VR'];
    if (!this.winner) return ['H SETTINGS FINDER'];
    const none = !this.qs.length ? ['M only one look holds here: nothing to choose'] : [];
    return ['H YOUR SETTINGS', ...none, `M ${this.winner.art} art rows · ${this.winner.rows} internal`, `M ${this.winner.hz} fps target · answers held ${this.profile.consistent}`, `H saved for ${KINDS[this.o.kind || 'terrain']} on this headset`, 'M (the panel goes by itself)'];
  }
  text() {
    const L = [`Settings finder: ${this.name} · for ${KINDS[this.o.kind || 'terrain']}`, `${new Date().toISOString()} · ${navigator.userAgent.slice(0, 120)}`,
      `roll correction ${this.deroll ? 'on (rows margin ' + ROLL_M + 'x)' : 'off'} · headroom ${HEADROOM * 100} % of the frame budget · view max ${this.maxR || '–'} rows`, ''];
    if (this.error) L.push('STOPPED: ' + this.error, '');
    if (this.quitted) L.push('QUIT by the player (B and Y held) before the end: nothing saved', '');
    L.push('1. Speed test (render work with the GPU waited for, median ms)');
    for (const s of this.spots) { const m = this.meas[s]; if (!m) continue; const f = this.fits[s];
      L.push(`${s.padEnd(8)} ` + m.map((p) => `${p.r} rows ${f1(p.w)}`).join(' · ') + (f ? `  fit ${f.a.toFixed(2)} + ${(f.b * 1e6).toFixed(2)}e-6*r^2` : '')); }
    if (this.cap) L.push(`most internal rows that hold: ` + HZS.map((h) => `${this.cap[h]} at ${h} fps`).join(' · '), `${this.cands.length} affordable settings: ` + this.cands.map((c) => `${c.hz}/${c.art}/${c.rows}`).join(' '));
    L.push('', '2. Choices (shown = the version on screen; fps = measured while it was on screen)');
    for (const q of this.qs) L.push(`${String(q.n).padStart(2)}. ${q.why.padEnd(24)} 1 = ${desc(q.v[0])} [${f1(q.fps[0])} fps]`, `    ${''.padEnd(24)} 2 = ${desc(q.v[1])} [${f1(q.fps[1])} fps]`,
      `    picked ${q.pick === 'same' ? 'same' : q.pick + 1} after ${(q.ms / 1000).toFixed(1)} s (viewed ${q.viewMs[0]} / ${q.viewMs[1]} ms)${q.check ? ` · ${q.agree == null ? 'no verdict' : q.agree ? 'agrees' : 'DISAGREES'} with choice ${q.of}` : ''}`);
    L.push('', 'buttons the headset reported (hand index: presses): ' + (Object.entries(this.presses).map(([k, n]) => `${k}: ${n}`).join(', ') || 'none'));
    if (this.winner) L.push('', `Winner: ${desc(this.winner)} · internal multiplier ${this.winner.mult}x · predicted work ${f1(this.predict(this.winner.rows))} ms · answers held ${this.profile.consistent}`);
    else L.push('', '(not finished: nothing saved)');
    if (this.winner && !this.qs.length) L.push('No questions: only one look this headset can hold here (others too close to tell apart).');
    return L.join('\n');
  }
}
