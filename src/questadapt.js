// Quest adaptive pixel density test (runs inside VR, Forest Walk). Two parts, stand still and look straight ahead:
//
// 1. Tier sweep. At an open spot (glade), the trail and the dense forest, each internal-resolution tier is held for a
//    few seconds: first with a one-pixel readback after every frame (render work with the GPU waited for), then
//    without it (the frame interval the headset really shows). This gives the cost curve per spot, so the thresholds
//    come from measurement rather than from assuming that fewer pixels give a proportionally faster frame.
// 2. Automatic run. The controller runs on its own while the player is teleported (a jump, no motion, no turning)
//    between open terrain and dense forest; the tier timeline, the reaction times and the missed frames are recorded.
//
// The results are shown in the headset at the end and on the page after leaving VR, with suggested thresholds.

const SPOTS = ['glade', 'trail', 'dense']; // open terrain .. dense forest
const SETTLE = 1200, SYNC = 1600, FREE = 1600; // ms per tier: settle, measure with readback, measure without
const AUTO = [['glade', 14000], ['dense', 14000], ['glade', 18000], ['dense', 14000], ['trail', 10000], ['glade', 14000]];

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN; };
const f1 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(1));

export class QuestAdapt {
  // ar: the AdaptiveRes controller; bounds(): [maxRows, minRows] the automatic mode would use now
  constructor(S, place, ar, bounds) {
    this.S = S; this.place = place; this.ar = ar; this.bounds = bounds; this.mode = 'adaptive';
    this.active = false; this.done = false; this.adaptiveStep = false; this.noSync = false;
    this.sweep = {}; this.auto = []; this.phase = 'sweep'; this.i = -1;
  }
  start(now) {
    const S = this.S, A = this.ar;
    this.saved = { locomotion: S.locomotion, snapTurn: S.snapTurn, meter: S.meter, hud: S.hud, rtRows: S.rtRows, mode: A.cfg.mode, sw: S.sw, profile: S.profile };
    S.locomotion = false; S.snapTurn = false; S.meter = true; S.hud = true; S.sw = false; S.profile = false;
    const [mx, mn] = this.bounds(); A.cfg.mode = 'locked'; const T = A.ladder(mx, mn);
    this.tiers = T.filter((r, i) => i % 2 === 0 || i === T.length - 1); // every other tier and the floor: about 90 s in all
    this.steps = []; for (const s of SPOTS) for (const r of this.tiers) this.steps.push({ s, r });
    this.budget = A.budget(); this.hz = A.cfg.hz; this.tAll = now;
    this.active = true; this.next(now);
  }
  restore() {
    const S = this.S, v = this.saved; if (!v) return;
    S.locomotion = v.locomotion; S.snapTurn = v.snapTurn; S.sw = v.sw; S.profile = v.profile; S.rtRows = 0; this.ar.cfg.mode = v.mode;
    this.adaptiveStep = false; this.noSync = false;
  }
  next(now) {
    const S = this.S, A = this.ar; this.i++; this.t0 = now; this.iv = []; this.work = []; this.ivFree = [];
    if (this.phase === 'sweep') {
      if (this.i < this.steps.length) {
        const { s, r } = this.steps[this.i];
        if (this.i === 0 || this.steps[this.i - 1].s !== s) this.place(s);
        S.rtRows = r; this.adaptiveStep = false; this.noSync = false; return;
      }
      // the automatic run starts from the top tier with a fresh controller (what it learned in the sweep is dropped)
      this.phase = 'auto'; this.i = 0; A.cfg.mode = 'auto'; A.setRows(A.tiers[0]);
      A.loadE = null; A.missE = 0; A.calmSince = now; A.lastChange = now; A.backoff = {}; A.retryAt = {}; A.lastUp = null; A.el = 1; A.elN = 0; A.probe = null;
      this.logFrom = A.log.length ? A.log[A.log.length - 1].t : -1; this.autoT0 = now;
    }
    if (this.i >= AUTO.length) { this.restore(); this.active = false; this.done = true; return; }
    const [s] = AUTO[this.i]; this.place(s); this.adaptiveStep = true; this.noSync = true;
    this.stop = { s, t: now - this.autoT0, rows0: A.tiers[A.k], frames: 0, missed: 0, firstDown: null, firstUp: null, rows: [], load: [] };
  }
  // once per displayed frame before rendering: iv = interval since the previous frame, cpu = render time of the previous
  // frame (with the GPU waited for when the readback ran)
  frame(now, iv, cpu) {
    if (!this.active) return;
    const el = now - this.t0, B = this.budget, A = this.ar;
    if (this.phase === 'sweep') {
      if (el > SETTLE && el <= SETTLE + SYNC) { this.work.push(cpu); this.iv.push(iv); }
      else if (el > SETTLE + SYNC + 300) { this.noSync = true; this.ivFree.push(iv); } // 300 ms for the readback's effect to clear
      if (el > SETTLE + SYNC) this.noSync = true;
      if (el > SETTLE + SYNC + 300 + FREE) {
        const { s, r } = this.steps[this.i];
        (this.sweep[s] = this.sweep[s] || {})[r] = { work: med(this.work), w95: pct(this.work, 0.95), med: med(this.ivFree), p95: pct(this.ivFree, 0.95),
          miss: this.ivFree.filter((x) => x > B * 1.5).length / Math.max(1, this.ivFree.length), n: this.ivFree.length };
        this.next(now);
      }
      return;
    }
    const g = this.stop, rows = A.tiers[A.k]; g.frames++; if (iv > B * 1.5) g.missed++;
    if (g.firstDown == null && rows < g.rows0) g.firstDown = el;
    if (g.firstUp == null && rows > g.rows0) g.firstUp = el;
    if (g.frames % 18 === 0) { g.rows.push(rows); if (A.loadE != null) g.load.push(A.loadE); }
    if (el > AUTO[this.i][1]) {
      g.rows1 = rows; g.src = A.src; g.el = A.el; this.auto.push(g); this.next(now);
    }
  }
  lines(now) {
    if (this.active) {
      const head = this.phase === 'sweep'
        ? [`H ADAPTIVE TEST 1/2 tier sweep ${this.i + 1}/${this.steps.length}`, `M ${this.steps[this.i].s} · internal ${this.steps[this.i].r} rows · ${this.noSync ? 'frame rate' : 'render work'}`]
        : [`H ADAPTIVE TEST 2/2 automatic ${this.i + 1}/${AUTO.length}`, `M teleported to ${AUTO[this.i][0]} · now ${this.ar.tiers[this.ar.k]} rows`];
      return [...head, 'H stand still, look straight ahead', 'H about 3 minutes in all', '', ...this.table().slice(0, 9)];
    }
    if (this.error) return ['E TEST STOPPED: ' + this.error, ...this.table(), 'H results so far also on the page'];
    return ['H DONE adaptive test · work ms / frame ms', ...this.table(), ...this.autoLines().slice(0, 4), 'H left grip hides this · results also on the page'];
  }
  table() { // the sweep so far: rows x spots, render work / frame interval (medians)
    const L = [`H ${'rows'.padEnd(6)}${SPOTS.map((s) => s.padStart(10)).join('')}`];
    for (const r of this.tiers || []) {
      if (!SPOTS.some((s) => this.sweep[s] && this.sweep[s][r])) continue;
      L.push(`M ${String(r).padEnd(6)}${SPOTS.map((s) => { const x = this.sweep[s] && this.sweep[s][r]; return (x ? `${f1(x.work)}/${f1(x.med)}` : '').padStart(10); }).join('')}`);
    }
    return L;
  }
  autoLines() {
    return this.auto.map((g) => `M ${g.s.padEnd(6)} ${g.rows0}->${g.rows1} rows · missed ${(100 * g.missed / Math.max(1, g.frames)).toFixed(1)} %`
      + (g.firstDown != null ? ` · down after ${(g.firstDown / 1000).toFixed(1)} s` : '') + (g.firstUp != null ? ` · up after ${(g.firstUp / 1000).toFixed(1)} s` : ''));
  }
  // the cost curve per spot: work = a + b * pixelShare, least squares; elasticity = d log(work) / d log(pixels), top to floor
  fit(s) {
    const d = this.sweep[s]; if (!d) return null; const top = this.tiers[0];
    const pts = this.tiers.filter((r) => d[r] && isFinite(d[r].work)).map((r) => [(r / top) ** 2, d[r].work]);
    if (pts.length < 2) return null;
    const n = pts.length, sx = pts.reduce((t, p) => t + p[0], 0), sy = pts.reduce((t, p) => t + p[1], 0);
    const sxx = pts.reduce((t, p) => t + p[0] * p[0], 0), sxy = pts.reduce((t, p) => t + p[0] * p[1], 0);
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
    const hi = pts[0], lo = pts[pts.length - 1], el = Math.log(hi[1] / lo[1]) / Math.log(hi[0] / lo[0]);
    return { a, b, el, share: b / (a + b) };
  }
  text() {
    const B = this.budget || 1000 / 72, rows = [];
    rows.push(`Pixtura adaptive pixel density test · target ${this.hz || 72} Hz (budget ${f1(B)} ms) · art rows ${this.S.artRows}`);
    rows.push('Tier sweep, each cell: render work with the GPU waited for (median ms) · frame interval without the readback (median ms) · missed frames (over 1.5x budget)', '');
    rows.push(['rows', ...SPOTS].map((x, i) => (i ? x.padStart(22) : x.padEnd(6))).join(''));
    for (const r of this.tiers || []) rows.push([String(r).padEnd(6), ...SPOTS.map((s) => { const x = this.sweep[s] && this.sweep[s][r]; return (x ? `${f1(x.work)} · ${f1(x.med)} · ${Math.round(x.miss * 100)}%` : '–').padStart(22); })].join(''));
    rows.push('', 'cost curve, work = fixed + scaled x (rows / top rows)^2:');
    const held = [], failed = [];
    for (const s of SPOTS) {
      const f = this.fit(s); if (!f) continue;
      rows.push(`  ${s.padEnd(6)} fixed ${f1(f.a)} ms + scaled ${f1(f.b)} ms · ${Math.round(f.share * 100)} % of the top tier scales with pixels · elasticity ${f.el.toFixed(2)} (1 = proportional)`);
      for (const r of this.tiers) { const x = this.sweep[s][r]; if (!x || !isFinite(x.work)) continue; (x.miss < 0.03 && x.med < B * 1.1 ? held : failed).push(x.work / B); }
    }
    // thresholds from the sweep: the highest work/budget that still held the refresh rate, the lowest that did not
    const hMax = held.length ? Math.max(...held) : NaN, fMin = failed.length ? Math.min(...failed) : NaN;
    rows.push('', `held ${this.hz || 72} Hz up to work = ${isFinite(hMax) ? Math.round(hMax * 100) + ' %' : '–'} of the budget; the first miss came at ${isFinite(fMin) ? Math.round(fMin * 100) + ' %' : '– (never missed)'}.`);
    const down = isFinite(hMax) && isFinite(fMin) ? Math.min(hMax, fMin) * 0.97 : isFinite(hMax) ? hMax : NaN;
    if (isFinite(down)) rows.push(`suggested: step down above ${Math.round(down * 100)} % (current ${Math.round(this.ar.cfg.down * 100)} %), step up when the next tier is predicted under ${Math.round(down * 0.85 * 100)} % (current ${Math.round(this.ar.cfg.up * 100)} %).`);
    rows.push('', 'Automatic run (teleports, no motion), per stop: start -> end rows, missed frames, first change:');
    for (const g of this.auto) rows.push(`  ${(g.t / 1000).toFixed(0).padStart(3)} s ${g.s.padEnd(6)} ${g.rows0} -> ${g.rows1} rows · missed ${(100 * g.missed / Math.max(1, g.frames)).toFixed(1)} %`
      + `${g.firstDown != null ? ` · first down after ${(g.firstDown / 1000).toFixed(2)} s` : ''}${g.firstUp != null ? ` · first up after ${(g.firstUp / 1000).toFixed(1)} s` : ''} · load ${f1(med(g.load))} ms [${g.src}] · learned elasticity ${f1(g.el)}`);
    const log = this.ar.log.filter((e) => e.t > this.logFrom && e.t >= this.autoT0);
    rows.push('', `tier changes in the automatic run: ${log.length}`);
    for (const e of log) rows.push(`  ${((e.t - this.autoT0) / 1000).toFixed(1).padStart(5)} s ${e.from} -> ${e.to}: ${e.why}`);
    if (this.error) rows.push('', 'The test stopped early: ' + this.error);
    rows.push('', 'Work is measured with a readback after every frame, which stops the CPU and GPU from overlapping; the frame interval columns are measured without it.');
    return rows.join('\n');
  }
}
