// Adaptive pixel density: keeps a target refresh rate by choosing the internal rendering rows from a short ladder of
// discrete tiers. Only the internal resolution moves (G-buffer, silhouettes, visibility); the artistic resolution (art
// rows: cell size, art-texel density, brush marks) is never touched, so gravity-aligned cells keep their size and place
// in the world and the image keeps its look; only edge precision changes from tier to tier.
//
// Signals, best first: GPU time from the timer extension (where the browser has it); else "work" time from an
// occasional synchronous probe (one 1-pixel readback, which cannot return before the GPU has finished the frame);
// always the frame interval (missed frames), which shows overload but never headroom.
//
// Down fast: a step as soon as the smoothed load or the missed-frame rate crosses its threshold (two steps when far
// over), then a short settle so the next decision sees the new tier. Up slowly: only after a calm dwell, only if the
// next tier's cost is predicted under the up threshold (its last measured cost when known, else today's cost scaled by
// the pixel ratio, which over-estimates because part of the frame does not scale), and a tier that had to be left
// again soon after an upgrade is not retried for a growing back-off. Tiers are fixed for the session, so the render
// targets of recently used tiers can stay allocated and switching never allocates every frame.

export const RES_MODES = ['manual', 'auto', 'locked'];
export const RES_DEFAULTS = {
  mode: 'manual', hz: 72, minRows: 0, maxRows: 0, // 0 = from the manual settings (max) / the art rows (min)
  step: 0.9,          // rows ratio between tiers (0.9 rows = 0.81 pixels)
  down: 0.92,         // smoothed load above this share of the budget: step down
  downHard: 1.25,     // far over: two steps
  up: 0.78,           // predicted load of the next tier under this share: may step up
  missDown: 0.2,      // smoothed share of frames over 1.5x budget that forces a step down (one isolated spike does not)
  dwellUp: 2500,      // ms of calm before an upgrade
  settle: 350,        // ms after any change before the next decision
  probeEvery: 36,     // frames between synchronous work probes when there is no GPU timer (0 = never)
  signal: 'auto',     // auto | gpu | probe | interval
};

const round2 = (v) => Math.max(16, 2 * Math.round(v / 2));

export class AdaptiveRes {
  constructor(cfg = {}) { this.cfg = { ...RES_DEFAULTS, ...cfg }; this.reset(); }
  reset() {
    this.k = 0; this.tiers = []; this.sig = ''; this.loadE = null; this.missE = 0; this.calmSince = 0; this.lastChange = 0;
    this.backoff = {}; this.retryAt = {}; this.log = []; this.frame = 0; this.src = 'interval'; this.lastUp = null;
    this.el = 1; this.elN = 0; this.probe = null; this.ivE = null; // learned elasticity: frame cost ~ pixels^el (1 = proportional, the cautious start)
  }
  // the ladder: maxRows, maxRows*step, ... down to minRows (both included); rebuilt only when its inputs change
  ladder(maxRows, minRows) {
    const sig = `${maxRows}|${minRows}|${this.cfg.step}`;
    if (sig === this.sig) return this.tiers;
    const T = [round2(maxRows)];
    while (T[T.length - 1] * this.cfg.step > minRows + 1) T.push(round2(T[T.length - 1] * this.cfg.step));
    if (T[T.length - 1] > minRows) { if (T.length > 1 && T[T.length - 1] < minRows * 1.05) T.pop(); T.push(round2(minRows)); } // no near-duplicate tier just above the floor
    const keep = this.tiers[this.k];
    this.tiers = [...new Set(T)]; this.sig = sig; this.backoff = {}; this.retryAt = {};
    this.k = keep ? Math.max(0, this.tiers.findIndex((r) => r <= keep)) : 0; if (this.k < 0) this.k = this.tiers.length - 1;
    return this.tiers;
  }
  budget() { return 1000 / Math.max(10, this.cfg.hz); }
  wantProbe() { // the caller does one synchronous readback this frame (only when no GPU timer feeds the controller)
    const c = this.cfg; if (c.signal === 'interval' || c.signal === 'gpu' || !c.probeEvery) return false;
    return this.src !== 'gpu' && this.frame % c.probeEvery === 1; // the first probe on the first frame
  }
  // one displayed frame. s = { now, iv (frame interval ms), gpu (ms, this frame's timer result or null), work (probe ms or null) }
  // returns the rows of the current tier
  update(s) {
    const c = this.cfg, B = this.budget(), T = this.tiers; this.frame++;
    if (!T.length) return 0;
    if (c.mode !== 'auto') { this.calmSince = s.now; return T[this.k]; }
    // inputs: load (ms of GPU work per frame) and missed frames
    let sample = null;
    if (s.gpu != null && isFinite(s.gpu) && c.signal !== 'probe' && c.signal !== 'interval') { sample = s.gpu; this.src = 'gpu'; }
    else if (s.work != null && isFinite(s.work) && c.signal !== 'interval') {
      // a target slower than the display (36 fps): the CPU of one frame runs while the GPU draws the one before, so the
      // frame costs about the larger of the two, not their sum. The GPU part is the wait after submission, plus half the
      // submission (the GPU starts on what is flushed while the CPU is still submitting): cautious.
      sample = s.sub != null && isFinite(s.sub) && this.pipelined() ? Math.max(s.sub, s.work - 0.5 * s.sub) : s.work; if (this.src !== 'gpu') this.src = 'probe'; }
    if (sample != null) this.loadE = this.loadE == null ? sample : this.loadE + (sample - this.loadE) * (this.src === 'gpu' ? 0.12 : 0.35);
    if (s.iv > 0 && s.iv < 500) { this.missE += ((s.iv > B * (this.pipelined() ? 1.4 : 1.5) ? 1 : 0) - this.missE) * 0.12; this.ivE = this.ivE == null ? s.iv : this.ivE + (s.iv - this.ivE) * 0.1; }
    // learn how the frame cost actually scales with the pixel count: compare the load just before a change with the
    // load settled after it (same place, a second apart), as an exponent on the pixel ratio
    const P = this.probe;
    if (P && this.loadE != null && s.now - P.t > c.settle + 700 && P.before > 0) {
      const pr = (P.to / P.from) ** 2, lr = this.loadE / P.before;
      if (Math.abs(Math.log(pr)) > 0.05 && lr > 0) { const e = Math.min(1.3, Math.max(0.1, Math.log(lr) / Math.log(pr))); this.el += (e - this.el) * (this.elN < 3 ? 0.5 : 0.25); this.elN++; }
      this.probe = null;
    }
    if (s.now - this.lastChange < c.settle) return T[this.k];
    const load = this.effLoad(), over = load != null ? load / B : null;
    // down: fast
    const hard = (over != null && over > c.downHard) || this.missE > 0.45;
    if ((over != null && over > c.down) || this.missE > c.missDown) {
      if (this.k < T.length - 1) {
        // an upgrade that failed soon after: back off before retrying that tier
        if (this.lastUp && this.lastUp.k === this.k && s.now - this.lastUp.t < 8000) {
          const r = T[this.k]; this.backoff[r] = Math.min(120000, (this.backoff[r] || 4000) * 2); this.retryAt[r] = s.now + this.backoff[r];
        }
        // how far: the first tier the learned cost curve says fits under 90 % of the threshold (at most 4 tiers at once);
        // a low learned exponent (little saved per tier) jumps further, which errs on the safe side
        let to = Math.min(T.length - 1, this.k + (hard ? 2 : 1));
        if (over != null && over > c.down) {
          const goal = c.down * 0.9 * B, cap = Math.min(T.length - 1, this.k + 4);
          let j = this.k + 1; while (j < cap && load * ((T[j] / T[this.k]) ** 2) ** this.el > goal) j++;
          to = Math.max(to, j);
        }
        const byLoad = over != null && over > c.down;
        this.move(to, s.now, byLoad ? `load ${(load).toFixed(1)} ms (${(over * 100).toFixed(0)} % of budget)` : `missed ${(this.missE * 100).toFixed(0)} % of frames`);
      }
      this.calmSince = s.now; return T[this.k];
    }
    // up: slow, predicted, with back-off
    const calm = this.missE < 0.02 && (over == null || over < c.up);
    if (!calm) { this.calmSince = s.now; return T[this.k]; }
    // climbing (the last change was a successful step up): half the dwell; with a learned curve, up to two tiers at once
    const climbing = this.lastUp && this.lastUp.t === this.lastChange, dwell = climbing ? c.dwellUp * 0.5 : c.dwellUp;
    if (this.k > 0 && s.now - this.calmSince > dwell) {
      const pred = (j) => (load == null ? null : load * ((T[j] / T[this.k]) ** 2) ** Math.max(this.el, 0.5) * 1.03); // learned exponent, never below 0.5 upward
      let j = this.k - 1;
      if (!(this.retryAt[T[j]] > s.now)) {
        const p1 = pred(j);
        if (p1 == null ? this.src === 'interval' : p1 / B < c.up) {
          if (p1 != null && this.elN >= 2 && j > 0 && !(this.retryAt[T[j - 1]] > s.now) && pred(j - 1) / B < c.up * 0.95) j--;
          const p = pred(j);
          this.lastUp = { k: j, t: s.now };
          this.move(j, s.now, p == null ? 'calm: trying the next tier' : `predicted ${p.toFixed(1)} ms at ${T[j]} rows (cost ~ pixels^${this.el.toFixed(2)})`);
          this.calmSince = s.now;
        }
      }
    }
    return T[this.k];
  }
  // the load the decisions use. The probe times a whole frame from its start (game, culling and submission on the CPU, then
  // the GPU, end to end), which over-states the cost when CPU and GPU overlap. When the target is slower than the display
  // (36 fps on a 72 Hz headset) and frames keep coming faster than the budget, the frame interval bounds the real cost:
  // the frame cannot cost more than the time between frames. At a target equal to the display rate the interval never
  // goes under the budget, so this changes nothing there.
  pipelined() { return this.cfg.hz < 50; } // a budget of more than one display frame (72 Hz and up headsets)
  effLoad() {
    const B = this.budget(); let l = this.loadE;
    if (l != null && this.src !== 'gpu' && this.ivE != null && this.ivE < B * 0.95) l = Math.min(l, this.ivE);
    return l;
  }
  move(k, now, why) {
    const from = this.tiers[this.k]; this.k = k; this.lastChange = now;
    const to = this.tiers[k]; if (from === to) return;
    // the new tier's load is unknown until measured: scale the estimate by the learned exponent meanwhile
    if (this.loadE != null) { this.probe = { t: now, from, to, before: this.loadE }; this.loadE *= ((to / from) ** 2) ** this.el; }
    this.missE *= 0.3;
    this.log.push({ t: now, from, to, why }); if (this.log.length > 40) this.log.shift();
  }
  // manual pick (locked/manual modes, or a test): jump to the tier nearest these rows
  setRows(rows) { if (!this.tiers.length) return; let b = 0; for (let i = 0; i < this.tiers.length; i++) if (Math.abs(this.tiers[i] - rows) < Math.abs(this.tiers[b] - rows)) b = i; this.k = b; }
  status() {
    const B = this.budget(), T = this.tiers, last = this.log[this.log.length - 1];
    return { mode: this.cfg.mode, rows: T[this.k], tier: this.k, tiers: T.length, max: T[0], min: T[T.length - 1], load: this.effLoad(), probe: this.loadE, iv: this.ivE, budget: B, src: this.src, miss: this.missE, last, el: this.el, elN: this.elN };
  }
}
