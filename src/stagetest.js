// Quest stage test (runs inside VR, an Arcade stage such as the Ravine). The Forest tests are tied to Forest Walk spots;
// this one uses the stage's own presets and its Zombie Lab player. Stand still and look straight ahead: the player is
// teleported (a jump, no motion, no turning) between the spots, the campaign is paused and the player cannot be hurt.
//
// 1. Tiers: at each spot, three internal resolutions (top, middle, floor of the automatic ladder) are held: render
//    work with a one-pixel readback after every frame (the GPU waited for), then the real frame interval without it.
//    At the floor tier, one pass profile (per-segment times, each segment waited for).
// 2. Horde: at the slot and in the basin, eight zombies stand ahead in view; top and floor tiers again, plus the
//    zombie simulation time.
// 3. Automatic run: the shipped controller on its own while the player is teleported along the stage.

const SETTLE = 1200, SYNC = 1600, FREE = 1600, PROF = 1600;
const HORDE_N = 8;

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN; };
const f1 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(1));

export class StageTest {
  // zl: the Zombie Lab (state, the stage's player and horde); presets: the scene's spots; ar: the AdaptiveRes
  // controller; bounds(): [maxRows, minRows] the automatic mode would use now; o: { spots, horde, auto, name }
  constructor(S, zl, presets, ar, bounds, o = {}) {
    this.S = S; this.zl = zl; this.presets = presets; this.ar = ar; this.bounds = bounds; this.mode = 'stage';
    this.name = o.name || 'stage'; this.spots = (o.spots || ['start', 'descent', 'slot', 'basin', 'mouth']).filter((k) => presets[k]);
    this.hordeSpots = (o.horde || ['slot', 'basin']).filter((k) => presets[k]);
    this.autoPlan = (o.auto || this.spots.map((k) => [k, 10000])).filter(([k]) => presets[k]);
    this.active = false; this.done = false; this.adaptiveStep = false; this.noSync = false;
    this.res = {}; this.prof = {}; this.horde = {}; this.auto = []; this.i = -1;
  }
  place(k) {
    const p = this.presets[k], Z = this.zl.state; if (!p || !Z.pl) return;
    Z.pl.place(p.pos[0], p.pos[2], p.yaw); this.at = k;
  }
  spawnHorde(k) { // eight zombies ahead of the spot, 6–16 m away, spread across the view, standing (idle)
    const Z = this.zl.state, H = Z.horde, p = this.presets[k]; if (!H) return 0;
    H.clear(); const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); let n = 0;
    for (let i = 0; i < HORDE_N; i++) {
      const d = 6 + 10 * ((i * 0.618) % 1), s = (i % 2 ? 1 : -1) * (0.6 + 2.2 * ((i * 0.37) % 1)), x = p.pos[0] + fx * d - fz * s, z = p.pos[2] + fz * d + fx * s;
      H.spawnAt(x, z, { state: 'idle', until: 600, yaw: Math.atan2(p.pos[0] - x, p.pos[2] - z) }); n++;
    }
    return n;
  }
  start(now) {
    const S = this.S, A = this.ar, Z = this.zl.state, P = Z.pl;
    this.saved = { mag: P.mag, reserve: P.reserve, meter: S.meter, hud: S.hud, rtRows: S.rtRows, mode: A.cfg.mode, sw: S.sw, profile: S.profile, inv: P.cfg.invulnerable };
    S.meter = true; S.hud = true; S.sw = false; S.profile = false;
    P.cfg.invulnerable = true; P.hp = P.cfg.health; P.alive = true; Z.hold = true; if (Z.horde) Z.horde.clear();
    const [mx, mn] = this.bounds(); A.cfg.mode = 'locked'; const T = A.ladder(mx, mn);
    this.tiers = [...new Set([T[0], T[T.length >> 1], T[T.length - 1]])];
    this.steps = [];
    for (const s of this.spots) { for (const r of this.tiers) this.steps.push({ s, r, kind: 'res' }); this.steps.push({ s, r: this.tiers[this.tiers.length - 1], kind: 'prof' }); }
    for (const s of this.hordeSpots) for (const r of [this.tiers[0], this.tiers[this.tiers.length - 1]]) this.steps.push({ s, r, kind: 'horde' });
    this.budget = A.budget(); this.hz = A.cfg.hz; this.tAll = now; this.phase = 'fixed';
    this.active = true; this.next(now);
  }
  restore() {
    const S = this.S, v = this.saved; if (!v) return; this.saved = null;
    S.sw = v.sw; S.profile = v.profile; S.rtRows = 0; this.ar.cfg.mode = v.mode;
    this.adaptiveStep = false; this.noSync = false;
    const Z = this.zl.state; Z.hold = false; if (Z.pl) { Z.pl.cfg.invulnerable = v.inv; Z.pl.hp = Z.pl.cfg.health; Z.pl.alive = true; }
    if (Z.horde) Z.horde.clear(); if (this.zl.testReset) this.zl.testReset(); // the stage from its start, as before the test
    if (Z.pl) { Z.pl.mag = v.mag; Z.pl.reserve = v.reserve; } // the ammunition carried in (pickups touched during the test are laid again)
  }
  next(now) {
    const S = this.S, A = this.ar; this.i++; this.t0 = now; this.iv = []; this.work = []; this.ivFree = []; this.segs = []; this.zms = [];
    if (this.phase === 'fixed') {
      if (this.i < this.steps.length) {
        const st = this.steps[this.i], prev = this.steps[this.i - 1];
        if (!prev || prev.s !== st.s || prev.kind !== st.kind) {
          this.place(st.s);
          if (st.kind === 'horde') this.spawnHorde(st.s); else if (prev && prev.kind === 'horde') this.zl.state.horde.clear();
        }
        S.rtRows = st.r; S.profile = st.kind === 'prof'; this.adaptiveStep = false; this.noSync = st.kind === 'prof'; return;
      }
      if (this.zl.state.horde) this.zl.state.horde.clear();
      S.profile = false;
      this.phase = 'auto'; this.i = 0; A.cfg.mode = 'auto'; A.setRows(A.tiers[0]);
      A.loadE = null; A.missE = 0; A.calmSince = now; A.lastChange = now; A.backoff = {}; A.retryAt = {}; A.lastUp = null; A.el = 1; A.elN = 0; A.probe = null;
      this.autoT0 = now;
    }
    if (this.i >= this.autoPlan.length) { this.restore(); this.active = false; this.done = true; return; }
    const [s] = this.autoPlan[this.i]; this.place(s); this.adaptiveStep = true; this.noSync = true;
    this.stop = { s, t: now - this.autoT0, rows0: A.tiers[A.k], frames: 0, missed: 0, firstDown: null, firstUp: null, rows: [], load: [] };
  }
  // once per displayed frame before rendering: iv = interval since the previous frame, cpu = render time of the previous
  // frame (with the GPU waited for when the readback ran); this.seg = the previous frame's segment times when profiling
  frame(now, iv, cpu) {
    if (!this.active) return;
    const el = now - this.t0, B = this.budget, A = this.ar, Z = this.zl.state;
    if (Z.pl) { Z.pl.hp = Z.pl.cfg.health; Z.pl.alive = true; }
    if (this.phase === 'fixed') {
      const st = this.steps[this.i];
      if (st.kind === 'prof') {
        if (el > SETTLE && this.seg) this.segs.push({ ...this.seg });
        if (el > SETTLE + PROF) {
          const keys = new Set(); for (const g of this.segs) for (const k in g) keys.add(k);
          const o = {}; for (const k of keys) o[k] = med(this.segs.map((g) => g[k] || 0));
          this.prof[st.s] = { rows: st.r, seg: o, n: this.segs.length }; this.next(now);
        }
        return;
      }
      if (el > SETTLE && el <= SETTLE + SYNC) { this.work.push(cpu); this.iv.push(iv); }
      else if (el > SETTLE + SYNC + 300) { this.noSync = true; this.ivFree.push(iv); if (Z.horde) this.zms.push(Z.st ? Z.st.ms : NaN); }
      if (el > SETTLE + SYNC) this.noSync = true;
      if (el > SETTLE + SYNC + 300 + FREE) {
        const r = { work: med(this.work), w95: pct(this.work, 0.95), med: med(this.ivFree), p95: pct(this.ivFree, 0.95),
          miss: this.ivFree.filter((x) => x > B * 1.5).length / Math.max(1, this.ivFree.length), n: this.ivFree.length };
        if (st.kind === 'horde') { r.zms = med(this.zms); r.live = Z.horde ? Z.horde.list.filter((z) => z.state !== 'dead').length : 0; (this.horde[st.s] = this.horde[st.s] || {})[st.r] = r; }
        else (this.res[st.s] = this.res[st.s] || {})[st.r] = r;
        this.next(now);
      }
      return;
    }
    const g = this.stop, rows = A.tiers[A.k]; g.frames++; if (iv > B * 1.5) g.missed++;
    if (g.firstDown == null && rows < g.rows0) g.firstDown = el;
    if (g.firstUp == null && rows > g.rows0) g.firstUp = el;
    if (g.frames % 18 === 0) { g.rows.push(rows); if (A.loadE != null) g.load.push(A.loadE); }
    if (el > this.autoPlan[this.i][1]) { g.rows1 = rows; g.src = A.src; this.auto.push(g); this.next(now); }
  }
  table() {
    const L = []; if (!this.tiers) return L;
    L.push('M rows: ' + this.tiers.join(' / ') + ` · budget ${f1(this.budget)} ms`);
    for (const s of this.spots) { const R = this.res[s]; if (!R) continue; L.push(`M ${s.padEnd(8)} ` + this.tiers.map((r) => R[r] ? `${f1(R[r].work)}/${f1(R[r].med)}` : '–').join('  ')); }
    for (const s of this.hordeSpots) { const R = this.horde[s]; if (!R) continue; L.push(`M ${(s + '+Z').padEnd(8)} ` + [this.tiers[0], this.tiers[this.tiers.length - 1]].map((r) => R[r] ? `${f1(R[r].work)}/${f1(R[r].med)}` : '–').join('  ')); }
    return L;
  }
  lines() {
    if (this.active) {
      const head = this.phase === 'fixed'
        ? [`H STAGE TEST 1/2 ${this.i + 1}/${this.steps.length}`, `M ${this.steps[this.i].s} · ${this.steps[this.i].r} rows · ${{ res: this.noSync ? 'frame rate' : 'render work', prof: 'pass profile', horde: `${HORDE_N} zombies · ` + (this.noSync ? 'frame rate' : 'render work') }[this.steps[this.i].kind]}`]
        : [`H STAGE TEST 2/2 automatic ${this.i + 1}/${this.autoPlan.length}`, `M teleported to ${this.autoPlan[this.i][0]} · now ${this.ar.tiers[this.ar.k]} rows`];
      return [...head, 'H stand still, look straight ahead', 'H about 3 minutes in all', '', ...this.table().slice(0, 9)];
    }
    if (this.error) return ['E TEST STOPPED: ' + this.error, ...this.table(), 'H results so far also on the page'];
    return ['H DONE stage test · work ms / frame ms', ...this.table(), 'H left grip hides this · results also on the page'];
  }
  text() {
    const L = [`Quest stage test: ${this.name}`, `${new Date().toISOString()} · ${navigator.userAgent.slice(0, 120)}`,
      `target ${this.hz} Hz · budget ${f1(this.budget)} ms · tiers ${this.tiers ? this.tiers.join(' / ') : '–'} rows`, ''];
    if (this.error) L.push('STOPPED: ' + this.error, '');
    L.push('1. Fixed tiers (work = render with the GPU waited for; frame = real interval without the wait; ms)');
    L.push('spot      rows  work  w95  frame  p95  missed');
    const row = (name, r, x) => `${name.padEnd(9)} ${String(r).padStart(4)}  ${f1(x.work).padStart(4)} ${f1(x.w95).padStart(4)}  ${f1(x.med).padStart(5)} ${f1(x.p95).padStart(4)}  ${(x.miss * 100).toFixed(0).padStart(3)} %`;
    for (const s of this.spots) { const R = this.res[s]; if (R) for (const r of this.tiers) if (R[r]) L.push(row(s, r, R[r])); }
    L.push('', 'Pass profile at the floor tier (ms per segment, each waited for, median)');
    for (const s of this.spots) { const p = this.prof[s]; if (!p) continue; const e = Object.entries(p.seg).sort((a, b) => b[1] - a[1]);
      L.push(`${s.padEnd(9)} ${p.rows} rows: ` + (e.length ? e.map(([k, v]) => `${k} ${f1(v)}`).join(', ') : 'no segment times (profiling unavailable)')); }
    L.push('', `2. Horde: ${HORDE_N} zombies standing ahead (zsim = zombie simulation ms per frame)`);
    for (const s of this.hordeSpots) { const R = this.horde[s]; if (R) for (const r of Object.keys(R)) L.push(row(s + '+Z', r, R[r]) + `  zsim ${f1(R[r].zms)} · ${R[r].live} standing`); }
    L.push('', '3. Automatic run (teleports; rows start -> end, first change in ms, missed frames)');
    for (const g of this.auto) L.push(`${g.s.padEnd(9)} ${g.rows0} -> ${g.rows1} rows · down ${g.firstDown == null ? '–' : Math.round(g.firstDown)} · up ${g.firstUp == null ? '–' : Math.round(g.firstUp)} · missed ${g.missed}/${g.frames} (${(100 * g.missed / Math.max(1, g.frames)).toFixed(0)} %) · rows ${g.rows.join(' ')}`);
    return L.join('\n');
  }
}
