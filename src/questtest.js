// Quest performance test: an automated A/B sweep run inside VR.
// The player is placed at fixed Forest Walk spots (a jump, no motion); locomotion and snap turn are off while it runs.
// Each setting is applied, given a moment to settle, then the frame interval is measured. Results stay on the
// in-headset overlay at the end and are shown on the page after leaving VR.
//
// Test 6: per-pass GPU profile (each pass waited for in turn, so the passes add up to a little more than the frame),
// and Space Warp motion vectors (only when the session got a Space Warp projection layer; otherwise those steps say n/a).
// Sustained mode: one spot, 8 one-minute blocks alternating without / with Space Warp vectors, 10-second windows.

export const QT_SPOTS = ['trail', 'dense', 'glade'];
const base = (S) => S;
export const QT_CONFIGS = [
  { k: 'current', label: 'current build', apply: base },
  { k: 'profCur', label: 'current · per pass', apply: (S) => { S.profile = true; }, prof: true },
  { k: 'mvCur', label: 'current · multiview', apply: (S) => { S.bfOpt.mvDirect = true; }, mv: true },
  { k: 'profMv', label: 'multiview · per pass', apply: (S) => { S.profile = true; S.bfOpt.mvDirect = true; }, prof: true, mv: true },
  { k: 'profCell', label: 'per-cell · per pass', apply: (S) => { S.profile = true; S.bfOpt.cellShade = true; }, prof: true },
  { k: 'swCur', label: 'current + SW vectors', apply: (S) => { S.sw = true; }, sw: true },
  { k: 'swCell', label: 'per-cell + SW vectors', apply: (S) => { S.sw = true; S.bfOpt.cellShade = true; }, sw: true },
  { k: 'profSw', label: 'current+SW · per pass', apply: (S) => { S.sw = true; S.profile = true; }, sw: true, prof: true },
  { k: 'again', label: 'current (repeat)', apply: base },
];
// Conifer study: the same spots in equivalent stands. A stand change rebuilds the scene (a pause of a few seconds in
// the headset), so the first spot of each stand waits longer for the atlas and ground bakes to finish.
export const QT_STANDS = [
  { k: 'ref', label: 'deciduous ref (500)', stand: { scene: 'forest', pop: 500 } },
  { k: 'conCover', label: 'conifer, same cover', stand: { biome: { preset: 'dense', canopy: 0.93, density: 700 } } },
  { k: 'conLod15', label: 'same cover · lod 1.5', stand: { biome: { preset: 'dense', canopy: 0.93, density: 700 } }, apply: (S) => { S.bfOpt.coniferLod = 1.5; } },
  { k: 'conLod2', label: 'same cover · lod 2', stand: { biome: { preset: 'dense', canopy: 0.93, density: 700 } }, apply: (S) => { S.bfOpt.coniferLod = 2; } },
  { k: 'conEco', label: 'same cover · eco', stand: { biome: { preset: 'dense', canopy: 0.93, density: 700, sprayK: 1.35 } }, apply: (S) => { S.bfOpt.coniferLod = 1.5; } },
  { k: 'conDens', label: 'conifer, same density', stand: { biome: { preset: 'dense', canopy: 0.95, density: 540 } } },
  { k: 'sparse', label: 'sparse ponderosa', stand: { biome: { preset: 'sparse' } } },
  { k: 'ref2', label: 'deciduous ref (repeat)', stand: { scene: 'forest', pop: 500 } },
];
// Bottleneck study (resolution-independent costs): every rendering feature switched off alone, then in combinations,
// at the same three spots. Removal savings rank the bottlenecks; the combinations test the candidate fixes together.
// Milestones: 36 / 48 / 72 fps = 27.8 / 20.8 / 13.9 ms of render work per frame (targets for the work, not refresh rates).
const OFF = (...k) => (S) => { for (const x of k) S.bfOpt[x] = false; };
export const QT_ABLATE = [
  { k: 'ref', label: 'current forest (reference)' },
  { k: 'r270', label: 'ref at 270 internal rows', apply: (S) => { S.rtRows = 270; }, res: true },
  { k: 'noUg', label: '- understory', apply: OFF('understory'), drop: 'understory' },
  { k: 'noLeaf', label: '- leaves', apply: OFF('leaves'), drop: 'leaves' },
  { k: 'noBark', label: '- trunks and branches', apply: OFF('bark'), drop: 'bark' },
  { k: 'noGround', label: '- ground', apply: OFF('ground'), drop: 'ground' },
  { k: 'noSky', label: '- sky', apply: OFF('sky'), drop: 'sky' },
  { k: 'leafOnly', label: 'leaves alone', apply: OFF('understory', 'bark', 'ground', 'sky') },
  { k: 'empty', label: 'empty frame (fixed cost)', apply: OFF('understory', 'leaves', 'bark', 'ground', 'sky') },
  { k: 'mv', label: 'multiview (both eyes 1 pass)', apply: (S) => { S.bfOpt.mvDirect = true; }, mv: true },
  { k: 'cut', label: 'cut-out before projection', apply: (S) => { S.bfOpt.earlyCut = true; } },
  { k: 'imp', label: 'impostors for far trees', apply: (S) => { S.bfOpt.imp = true; } },
  { k: 'lod15', label: 'detail 1.5x sooner (LOD)', apply: (S) => { S.lodRows = Math.round((S.artRows || 270) / 1.5); } },
  { k: 'lod2', label: 'detail 2x sooner (LOD)', apply: (S) => { S.lodRows = Math.round((S.artRows || 270) / 2); } },
  { k: 'noInt', label: 'keep buried leaf cards', apply: (S) => { S.bfOpt.interior = false; } },
  { k: 'combo', label: 'multiview+cut+impostors', apply: (S) => { S.bfOpt.mvDirect = true; S.bfOpt.earlyCut = true; S.bfOpt.imp = true; }, mv: true },
  { k: 'combo15', label: 'combo + detail 1.5x', apply: (S) => { S.bfOpt.mvDirect = true; S.bfOpt.earlyCut = true; S.bfOpt.imp = true; S.lodRows = Math.round((S.artRows || 270) / 1.5); }, mv: true },
  { k: 'profRef', label: 'reference, per pass', apply: (S) => { S.profile = true; }, prof: true },
  { k: 'again', label: 'reference (repeat)' },
];
// fix check: the image-identical fixes alone and together (each renders the reference's exact pixels in SwiftShader), the
// remainder at 270 and at a tiny internal size (90 rows: what no resolution change can remove), and a per-pass profile
const FX4 = (S) => { Object.assign(S.bfOpt, { fullClear: true, idxCards: true, idxBark: true, spec: true }); };
// tiny internal size: 90 rows needs art rows 90 (alignment); detail stays that of 270 art rows, so the same geometry is drawn
const TINY = (S) => { S.artRows = 90; S.lodRows = 270; S.rtRows = 90; };
export const QT_FIXES = [
  { k: 'ref', label: 'current forest (reference)' },
  { k: 'clear', label: 'fix 1 full clear', apply: (S) => { S.bfOpt.fullClear = true; } },
  { k: 'idxC', label: 'fix 2 indexed cards', apply: (S) => { S.bfOpt.idxCards = true; } },
  { k: 'idxB', label: 'fix 3 indexed bark', apply: (S) => { S.bfOpt.idxBark = true; } },
  { k: 'spec', label: 'fix 4 per-pass shaders', apply: (S) => { S.bfOpt.spec = true; } },
  { k: 'all', label: 'fixes 1-4 together', apply: FX4 },
  { k: 'allR', label: 'fixes 1-4, 270 rows', apply: (S) => { FX4(S); S.rtRows = 270; }, res: true },
  { k: 'refT', label: 'reference, 90 rows', apply: (S) => { TINY(S); }, res: true },
  { k: 'allT', label: 'fixes 1-4, 90 rows', apply: (S) => { FX4(S); TINY(S); }, res: true },
  { k: 'allL', label: 'fixes + detail 1.5x (LOD)', apply: (S) => { FX4(S); S.lodRows = Math.round((S.artRows || 270) / 1.5); } },
  { k: 'profAll', label: 'fixes 1-4, per pass', apply: (S) => { FX4(S); S.profile = true; }, prof: true },
  { k: 'again', label: 'reference (repeat)' },
];
// visibility check (the forest has eyes, phase 1): the baked per-cell tree lists and tiers, alone and with fixes 1-4
const VIS1 = (S) => { S.bfOpt.vis = true; };
export const QT_VIS = [
  { k: 'ref', label: 'current forest (reference)' },
  { k: 'fix', label: 'fixes 1-4', apply: FX4 },
  { k: 'vis', label: 'baked visibility', apply: VIS1 },
  { k: 'visFix', label: 'baked visibility + fixes', apply: (S) => { FX4(S); VIS1(S); } },
  { k: 'visAgg', label: 'aggressive visibility + fixes', apply: (S) => { FX4(S); VIS1(S); S.bfOpt.visAgg = true; } },
  { k: 'visFixR', label: 'visibility + fixes, 270 rows', apply: (S) => { FX4(S); VIS1(S); S.rtRows = 270; }, res: true },
  { k: 'visFixL', label: 'visibility + fixes + LOD 1.5x', apply: (S) => { FX4(S); VIS1(S); S.lodRows = Math.round((S.artRows || 270) / 1.5); } },
  { k: 'profVis', label: 'visibility + fixes, per pass', apply: (S) => { FX4(S); VIS1(S); S.profile = true; }, prof: true },
  { k: 'again', label: 'reference (repeat)' },
];
// impostor check (visibility-driven impostors, experiment): the existing renderer, the two visibility sets, then obscured trees
// as eye-level sprites (conservative / aggressive), and everything together with fixes 1-4. 90-row steps keep the geometry and
// remove most fragment work, so geometry and fragment costs separate; per-pass profiles; movement steps teleport the
// player around a 3 m square in 0.75 m jumps (sprite direction switching, sprite <-> geometry swaps, hitches).
const IMPC = (S) => { S.bfOpt.vis = true; S.bfOpt.vimp = true; };
const IMPA = (S) => { S.bfOpt.vis = true; S.bfOpt.visAgg = true; S.bfOpt.vimp = true; S.bfOpt.vimpAgg = true; };
export const QT_IMP = [
  { k: 'ref', label: 'existing renderer' },
  { k: 'vis', label: 'baked visibility, safe', apply: VIS1 },
  { k: 'visAgg', label: 'baked visibility, aggressive', apply: (S) => { VIS1(S); S.bfOpt.visAgg = true; } },
  { k: 'impC', label: 'visibility + impostors, cons.', apply: IMPC },
  { k: 'impA', label: 'visibility + impostors, aggr.', apply: IMPA },
  { k: 'allImp', label: 'fixes 1-4 + aggr. impostors', apply: (S) => { FX4(S); IMPA(S); } },
  { k: 'refT', label: 'existing, 90 rows', apply: TINY, res: true },
  { k: 'impAT', label: 'aggr. impostors, 90 rows', apply: (S) => { IMPA(S); TINY(S); }, res: true },
  { k: 'allImpT', label: 'fixes + aggr. imp., 90 rows', apply: (S) => { FX4(S); IMPA(S); TINY(S); }, res: true },
  { k: 'profVisA', label: 'aggr. visibility, per pass', apply: (S) => { VIS1(S); S.bfOpt.visAgg = true; S.profile = true; }, prof: true },
  { k: 'profImp', label: 'aggr. impostors, per pass', apply: (S) => { IMPA(S); S.profile = true; }, prof: true },
  { k: 'mvRef', label: 'moving: existing', move: true },
  { k: 'mvVis', label: 'moving: aggr. visibility', apply: (S) => { VIS1(S); S.bfOpt.visAgg = true; }, move: true },
  { k: 'mvImpC', label: 'moving: impostors, cons.', apply: IMPC, move: true },
  { k: 'mvImpA', label: 'moving: impostors, aggr.', apply: IMPA, move: true },
  { k: 'again', label: 'existing (repeat)' },
];
// vector check (experiment, "bake the painting"): the current default (fixes 1-4 on), vector impostors automatic, then every
// tree forced to one vector level and to the texture impostor (what each representation costs per tree), 90-row steps to
// separate geometry from fragment cost, a per-pass profile, and movement steps (teleport jumps) for stability and LOD changes
const VECA = (S) => { FX4(S); S.bfOpt.vec = true; };
const VECF = (lv) => (S) => { VECA(S); S.bfDiag.forceVec = lv; };
export const QT_VEC = [
  { k: 'ref', label: 'current default (fixes on)', apply: FX4 },
  { k: 'vec', label: 'vector impostors, automatic', apply: VECA },
  { k: 'v1', label: 'all trees vector V1 clumps', apply: VECF(1) },
  { k: 'v2', label: 'all trees vector V2 masses', apply: VECF(2) },
  { k: 'v3', label: 'all trees vector V3 crown', apply: VECF(3) },
  { k: 'v0', label: 'all trees vector V0 tufts', apply: VECF(0) },
  { k: 'texAll', label: 'all trees texture impostor', apply: (S) => { FX4(S); S.bfDiag.forceLevel = 4; } },
  { k: 'refT', label: 'current default, 90 rows', apply: (S) => { FX4(S); TINY(S); }, res: true },
  { k: 'vecT', label: 'vector automatic, 90 rows', apply: (S) => { VECA(S); TINY(S); }, res: true },
  { k: 'profVec', label: 'vector automatic, per pass', apply: (S) => { VECA(S); S.profile = true; }, prof: true },
  { k: 'mvRef', label: 'moving: current default', apply: FX4, move: true },
  { k: 'mvVec', label: 'moving: vector automatic', apply: VECA, move: true },
  { k: 'again', label: 'current default (repeat)', apply: FX4 },
];
// movement: offsets [forward, right] in metres, one jump every MOVE_DT ms (a 3 m square, back to the start)
const MOVE_PATH = [[0, 0], [0.75, 0], [1.5, 0], [2.25, 0], [3, 0], [3, 0.75], [3, 1.5], [3, 2.25], [3, 3], [2.25, 3], [1.5, 3], [0.75, 3], [0, 3], [0, 2.25], [0, 1.5], [0, 0.75]];
const MOVE_DT = 400, MEASURE_MOVE = 6400;
const MILE = [[36, 1000 / 36], [48, 1000 / 48], [72, 1000 / 72]];
const SETTLE = 2000, MEASURE = 3000, SETTLE_STAND = 9000; // ms per step
const SETTLE_AB = 1300, MEASURE_AB = 2600; // bottleneck study: 19 settings x 3 spots, about 4 minutes
const LONG_SPOT = 'dense', LONG_BLOCK = 60000, LONG_BLOCKS = 8, LONG_WIN = 10000;

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN; };
const f1 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(1));

export class QuestTest {
  constructor(S, place, mode = 'sweep', setStand = null) {
    this.S = S; this.place = place; this.mode = mode; this.setStand = setStand; // place(spotKey): puts the player at a preset spot
    this.steps = []; this.study = mode === 'ablate' || mode === 'fixes' || mode === 'vis' || mode === 'imp' || mode === 'vec'; this.list = mode === 'fixes' ? QT_FIXES : mode === 'vis' ? QT_VIS : mode === 'imp' ? QT_IMP : mode === 'vec' ? QT_VEC : QT_ABLATE;
    this.cfgs = mode === 'conifer' ? QT_STANDS : this.study ? this.list : QT_CONFIGS;
    if (mode === 'long') for (let b = 0; b < LONG_BLOCKS; b++) this.steps.push({ s: LONG_SPOT, c: QT_CONFIGS.find((c) => c.k === (b % 2 ? 'swCur' : 'current')), b });
    else if (mode === 'conifer') for (const c of QT_STANDS) for (const s of QT_SPOTS) this.steps.push({ s, c });
    else if (this.study) for (const s of QT_SPOTS) for (const c of this.list) this.steps.push({ s, c }); // spot by spot: one jump per spot
    else for (const s of QT_SPOTS) for (const c of QT_CONFIGS) this.steps.push({ s, c });
    this.i = -1; this.t0 = 0; this.iv = []; this.cpu = []; this.segs = {}; this.res = {}; this.wins = []; this.done = false; this.active = false;
    this.sw = null; this.swSeen = { avail: false, why: '' };
  }
  start(now) {
    const S = this.S;
    this.saved = { artRows: S.artRows, alignSS: S.alignSS, bfOpt: { ...S.bfOpt }, locomotion: S.locomotion, snapTurn: S.snapTurn, meter: S.meter, hud: S.hud, sw: S.sw, profile: S.profile };
    S.locomotion = false; S.snapTurn = false; S.meter = true; S.hud = true;
    this.active = true; this.pop = S.population; this.longT0 = now; this.next(now);
  }
  restore() {
    const S = this.S, v = this.saved; if (!v) return;
    S.artRows = v.artRows; S.alignSS = v.alignSS; S.lodRows = 0; S.bfOpt = { ...v.bfOpt }; S.locomotion = v.locomotion; S.snapTurn = v.snapTurn; S.sw = v.sw; S.profile = v.profile; S.rtRows = 0;
  }
  next(now) {
    const S = this.S, v = this.saved;
    this.i++; this.iv = []; this.cpu = []; this.segs = {}; this.swW = 0; this.swN = 0; this.t0 = now; this.winT = now; this.winIv = []; this.winCpu = [];
    if (this.i >= this.steps.length) { this.restore(); this.active = false; this.done = true; return; }
    const { s, c } = this.steps[this.i];
    S.artRows = this.study ? 270 : v.artRows; S.alignSS = this.study ? 3 : v.alignSS; S.lodRows = 0; S.sw = false; S.profile = false; S.rtRows = 0; // legacy steps: the manual resolution; the bottleneck study always at the reference 270 art rows
    S.bfOpt = { ...v.bfOpt, reference: false, earlyCut: false, understory: true, leaves: true, bark: true, ground: true, sky: true, interior: true, imp: false, cellShade: false, cellStop: 0, cellMV: false, cellDbg: false, mvDirect: false, coniferLod: 1, fullClear: false, idxCards: false, idxBark: false, spec: false, vis: false, visAgg: false, vimp: false, vimpAgg: false, vimpRelight: false, vec: false }; // each step starts from the current build (default performance options)
    this.settle = this.study ? SETTLE_AB : SETTLE;
    if (c.stand && this.setStand) { const key = JSON.stringify(c.stand); if (key !== this.standKey) { this.setStand(c.stand); this.standKey = key; this.settle = SETTLE_STAND; this.place(s); } }
    if (this.i === 0 || this.steps[this.i - 1].s !== s || this.steps[this.i - 1].c.move) this.place(s);
    this.jumpJ = -1; this.vst = { n: 0, f: 0, swaps: 0, dirSw: 0, maxSw: 0 };
    if (this.mode === 'vec') { S.bfDiag = S.bfDiag || {}; S.bfDiag.forceVec = null; S.bfDiag.forceLevel = null; this.vecN = [0, 0, 0, 0, 0]; this.vecF = 0; }
    (c.apply || base)(S);
  }
  // once per displayed frame, before rendering; iv = interval since the previous frame, cpu = submit + wait time of the previous frame
  frame(now, iv, cpu) {
    if (!this.active) return;
    const el = now - this.t0, { s, c, b } = this.steps[this.i], long = this.mode === 'long';
    if (this.sw) { this.swSeen.avail = this.sw.avail; this.swSeen.why = this.sw.why; if (c.sw) { this.swN++; if (this.sw.written) this.swW++; } }
    if (el > (this.settle || SETTLE)) {
      if (c.move) { const j = Math.floor((el - this.settle) / MOVE_DT) % MOVE_PATH.length; if (j !== this.jumpJ) { this.jumpJ = j; this.place(s, MOVE_PATH[j]); } }
      if (this.mode === 'vec' && this.vecSt) { this.vecSt.forEach((n, i) => { this.vecN[i] += n; }); this.vecF++; }
      const v = this.vimpSt; if (this.mode === 'imp' && v) { const t = this.vst; t.n += v.n; t.f++; t.swaps += v.swaps; t.dirSw += v.dirSw; t.maxSw = Math.max(t.maxSw, v.swaps); }
      this.iv.push(iv); this.cpu.push(cpu);
      if (this.seg) for (const [k, ms] of Object.entries(this.seg)) (this.segs[k] = this.segs[k] || []).push(ms);
      if (long) {
        this.winIv.push(iv); this.winCpu.push(cpu);
        if (now - this.winT > LONG_WIN) { this.wins.push({ b, t: (now - this.longT0) / 1000, sw: !!c.sw && this.swW > 0, work: med(this.winCpu), med: med(this.winIv), p95: pct(this.winIv, 0.95) }); this.winT = now; this.winIv = []; this.winCpu = []; }
      }
    } else if (long) this.winT = now;
    if (el > (long ? LONG_BLOCK : (this.settle || SETTLE) + (c.move ? MEASURE_MOVE : this.study ? MEASURE_AB : MEASURE))) {
      const key = long ? c.k + '#' + b : c.k, seg = {};
      for (const [k, a] of Object.entries(this.segs)) seg[k] = med(a);
      (this.res[key] = this.res[key] || {})[s] = { med: med(this.iv), avg: this.iv.reduce((x, y) => x + y, 0) / this.iv.length, p95: pct(this.iv, 0.95), work: med(this.cpu), n: this.iv.length, seg,
        sw: c.sw ? (this.swN ? this.swW / this.swN : 0) : null };
      if (this.mode === 'vec') { const r = this.res[key][s]; r.max = Math.max(...this.iv); r.levels = this.vecF ? this.vecN.map((n) => n / this.vecF) : null; }
      if (this.mode === 'imp') { const t = this.vst, r = this.res[key][s]; r.max = Math.max(...this.iv); r.wp95 = pct(this.cpu, 0.95); r.sprites = t.f ? t.n / t.f : 0; r.swaps = t.swaps; r.dirSw = t.dirSw; r.maxSw = t.maxSw; r.jumps = c.move ? Math.floor(MEASURE_MOVE / MOVE_DT) : 0; }
      this.next(now);
    }
  }
  status(now) { // overlay lines while running
    const { s, c } = this.steps[this.i], el = now - this.t0, long = this.mode === 'long';
    const swl = c.sw ? (this.sw && this.sw.avail ? (this.sw.written ? 'M Space Warp vectors written' : 'E Space Warp: ' + (this.sw.why || '').slice(0, 40)) : 'E Space Warp not available: step skipped') : '';
    return [`H ${long ? 'SUSTAINED TEST' : this.mode === 'ablate' ? 'BOTTLENECK STUDY' : this.mode === 'fixes' ? 'FIX CHECK' : this.mode === 'vis' ? 'VISIBILITY CHECK' : this.mode === 'imp' ? 'IMPOSTOR CHECK' : this.mode === 'vec' ? 'VECTOR CHECK' : 'QUEST TEST'} ${this.i + 1}/${this.steps.length} · ${s} · pop ${this.pop}`, `M ${c.label}`, swl,
      el < (this.settle || SETTLE) ? 'E settling…' : `M measuring ${Math.max(0, ((long ? LONG_BLOCK : (this.settle || SETTLE) + (c.move ? MEASURE_MOVE : this.study ? MEASURE_AB : MEASURE)) - el) / 1000).toFixed(0)} s`,
      c.move ? 'H you will be moved in short jumps: look ahead, watch the trees' : 'H stand still, look straight ahead', long ? 'H 8 minutes in all' : this.mode === 'conifer' ? 'H about 3 minutes in all' : this.mode === 'ablate' ? 'H about 4 minutes in all' : this.mode === 'fixes' ? 'H about 2.5 minutes in all' : this.mode === 'vis' ? 'H about 2 minutes in all' : this.mode === 'imp' ? 'H about 4 minutes in all' : this.mode === 'vec' ? 'H about 3 minutes in all' : 'H about 2.5 minutes in all', '', ...(long ? this.longTable().slice(-8) : this.table().slice(0, 9))];
  }
  table() { // median render time per frame (ms), the GPU waited for: not rounded to refresh intervals
    const L = [`H ${'setting'.padEnd(20)}${QT_SPOTS.map((s) => s.padStart(8)).join('')}`];
    for (const c of this.cfgs) {
      const r = this.res[c.k]; if (!r) continue;
      L.push(`M ${this.lab(c).slice(0, 20).padEnd(20)}${QT_SPOTS.map((s) => (r[s] ? `${Math.round(r[s].work)}/${Math.round(r[s].med)}` : '').padStart(8)).join('')}`);
    }
    return L;
  }
  longTable() {
    return ['H  min  SW   render  frame  p95', ...this.wins.map((w) => `M ${f1(w.t / 60).padStart(4)}  ${w.sw ? 'on ' : 'off'}  ${f1(w.work).padStart(6)} ${f1(w.med).padStart(6)} ${f1(w.p95).padStart(5)}`)];
  }
  lab(c) { return c.sw && !this.swSeen.avail ? c.label + ' (n/a)' : c.mv && this.mvOk === false ? c.label + ' (n/a)' : c.label; }
  lines(now) {
    if (this.active) return this.status(now);
    if (this.mode === 'long') return [`H DONE sustained · pop ${this.pop} · ms`, ...this.longTable().slice(-12), 'H results also on the page'];
    if (this.mode === 'conifer') return ['H DONE conifer study · render ms / frame ms', ...this.table(), 'H left grip hides this · results also on the page'];
    if (this.mode === 'imp') return ['H DONE impostor check · render ms (median)', `H ${'setting'.padEnd(26)}${QT_SPOTS.map((s) => s.padStart(7)).join('')}`, ...QT_IMP.filter((c) => this.res[c.k] && !c.prof).map((c) => `M ${c.label.slice(0, 26).padEnd(26)}${QT_SPOTS.map((s) => f1((this.res[c.k][s] || {}).work).padStart(7)).join('')}`), 'H left grip hides this · results sent / on the page'];
    if (this.mode === 'vec') return ['H DONE vector check · render ms (median)', `H ${'setting'.padEnd(26)}${QT_SPOTS.map((s) => s.padStart(7)).join('')}`, ...QT_VEC.filter((c) => this.res[c.k] && !c.prof).map((c) => `M ${c.label.slice(0, 26).padEnd(26)}${QT_SPOTS.map((s) => f1((this.res[c.k][s] || {}).work).padStart(7)).join('')}`), 'H left grip hides this · results sent / on the page'];
    if (this.mode === 'vis') return ['H DONE visibility check · render ms (median)', `H ${'setting'.padEnd(26)}${QT_SPOTS.map((s) => s.padStart(7)).join('')}`, ...QT_VIS.filter((c) => this.res[c.k] && !c.prof).map((c) => `M ${c.label.slice(0, 26).padEnd(26)}${QT_SPOTS.map((s) => f1((this.res[c.k][s] || {}).work).padStart(7)).join('')}`), this.visInfo ? `M table: ${this.visInfo.slice(0, 40)}` : '', 'H left grip hides this · results sent / on the page'];
    if (this.mode === 'fixes') return ['H DONE fix check · render ms (median)', `H ${'setting'.padEnd(26)}${QT_SPOTS.map((s) => s.padStart(7)).join('')}`, ...QT_FIXES.filter((c) => this.res[c.k] && !c.prof).map((c) => `M ${c.label.slice(0, 26).padEnd(26)}${QT_SPOTS.map((s) => f1((this.res[c.k][s] || {}).work).padStart(7)).join('')}`), 'H left grip hides this · results sent / on the page'];
    if (this.mode === 'ablate') return ['H DONE bottleneck study · saved ms when removed', ...this.rank().slice(0, 9).map((r) => `M ${r.label.slice(0, 26).padEnd(26)}${QT_SPOTS.map((s) => f1(r.save[s]).padStart(7)).join('')}`), 'H left grip hides this · results also on the page'];
    return [`H DONE pop ${this.pop} · render ms / frame ms${this.fallback ? ' (scene only)' : ''}`, ...this.table(), 'H left grip hides this · results also on the page'];
  }
  rank() { // settings by mean saving against the reference (ms of render work), largest first
    const ref = this.res.ref || {};
    return this.list.filter((c) => !['ref', 'again', 'empty', 'leafOnly'].includes(c.k) && !c.prof && this.res[c.k]).map((c) => {
      const save = {}; for (const s of QT_SPOTS) save[s] = ref[s] && this.res[c.k][s] ? ref[s].work - this.res[c.k][s].work : NaN;
      const v = QT_SPOTS.map((s) => save[s]).filter(isFinite); return { label: this.lab(c), k: c.k, save, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : -1e9 };
    }).sort((a, b) => b.mean - a.mean);
  }
  ablateText() {
    const fps = (ms) => (isFinite(ms) && ms > 0 ? 1000 / ms : NaN), mile = (ms) => { const m = MILE.filter(([, t]) => ms <= t).pop(); return m ? `${m[0]}` : '<36'; };
    const fx = this.mode === 'fixes', vs = this.mode === 'vis', vc = this.mode === 'vec';
    const rows = [`Pixtura ${fx ? 'fix check' : vs ? 'visibility check (the forest has eyes, phase 1)' : vc ? 'vector check (vector impostors, experiment: bake the painting, not the pixels)' : 'bottleneck study'} · population ${this.pop} · art rows 270 (reference) · each cell: render work with the GPU waited for (median ms) / frame interval (median ms) / milestone reached`,
      'Milestones (render work): 36 fps = 27.8 ms · 48 fps = 20.8 ms · 72 fps = 13.9 ms', ''];
    rows.push(['setting', ...QT_SPOTS].map((x, i) => (i ? x.padStart(20) : x.padEnd(30))).join(''));
    for (const c of this.list) { const r = this.res[c.k]; if (!r) continue;
      rows.push([this.lab(c).padEnd(30), ...QT_SPOTS.map((s) => (r[s] ? `${f1(r[s].work)} / ${f1(r[s].med)} / ${mile(r[s].work)}` : '–').padStart(20))].join('')); }
    rows.push('', fx || vc ? 'Savings against the reference (ms of render work, positive = faster):' : 'Removal savings against the reference (ms of render work; the bottleneck ranking):');
    for (const r of this.rank()) rows.push(['  ' + r.label.padEnd(28), ...QT_SPOTS.map((s) => f1(r.save[s]).padStart(20))].join(''));
    const ref = this.res.ref || {}, e = this.res.empty || {};
    if (ref.trail && e.trail) rows.push('', `Fixed cost (empty frame) is ${QT_SPOTS.map((s) => (e[s] && ref[s] ? Math.round(100 * e[s].work / ref[s].work) + ' %' : '–')).join(' / ')} of the reference; equivalent fps of the reference: ${QT_SPOTS.map((s) => (ref[s] ? fps(ref[s].work).toFixed(0) : '–')).join(' / ')}.`);
    if (fx) { const a = this.res.all || {}, aR = this.res.allR || {}, aT = this.res.allT || {}, rT = this.res.refT || {};
      rows.push('', `Resolution-independent remainder (90 rows): reference ${QT_SPOTS.map((s) => f1((rT[s] || {}).work)).join(' / ')} ms · with fixes ${QT_SPOTS.map((s) => f1((aT[s] || {}).work)).join(' / ')} ms`);
      rows.push(`With fixes 1-4: ${QT_SPOTS.map((s) => (a[s] ? `${s} ${f1(a[s].work)} ms (${mile(a[s].work)})` : '')).join(' · ')}; at 270 rows ${QT_SPOTS.map((s) => (aR[s] ? `${f1(aR[s].work)} (${mile(aR[s].work)})` : '–')).join(' / ')}`); }
    const p = this.res[fx ? 'profAll' : vs ? 'profVis' : vc ? 'profVec' : 'profRef']; if (p) {
      const names = [...new Set(QT_SPOTS.flatMap((s) => Object.keys((p[s] || {}).seg || {})))];
      if (names.length) { rows.push('', (fx ? 'Per pass, fixes 1-4' : vs ? 'Per pass, visibility + fixes' : vc ? 'Per pass, vector automatic + fixes' : 'Per pass, reference') + ' (ms, median; each pass waited for, so the sum is above the frame):'); for (const n of names) rows.push(['  ' + n.padEnd(28), ...QT_SPOTS.map((s) => f1(((p[s] || {}).seg || {})[n]).padStart(20))].join('')); }
    }
    if (vs) { rows.push('', `Baked table: ${this.visInfo || 'not reported'}`, 'Baked visibility changes which trees are drawn and how finely; fixes 1-4 keep the image. Trees hidden from everywhere around the cell are skipped; trees seen by 16 art pixels or fewer are drawn as foliage masses; up to about 160, one level coarser. Aggressive: also trees less than 15 % exposed one level coarser.'); return rows.join('\n'); }
    if (vc) {
      rows.push('', 'Trees per vector level (mean per frame; real / V0 / V1 / V2 / V3):');
      for (const k of ['vec', 'mvVec']) { const r = this.res[k]; if (!r) continue; rows.push(['  ' + QT_VEC.find((x) => x.k === k).label.padEnd(28), ...QT_SPOTS.map((s) => (r[s] && r[s].levels ? r[s].levels.map((n) => n.toFixed(0)).join('/') : '–').padStart(20))].join('')); }
      rows.push('Worst frame interval while moving (ms):'); for (const k of ['mvRef', 'mvVec']) { const r = this.res[k]; if (r) rows.push(['  ' + QT_VEC.find((x) => x.k === k).label.padEnd(28), ...QT_SPOTS.map((s) => f1((r[s] || {}).max).padStart(20))].join('')); }
      rows.push('', `Shapes: ${this.vecInfo || 'not reported'}`, 'Vector impostors change the image on purpose: smaller trees become the generator\'s own limbs and foliage masses as flat-toned shapes, with the pixel grid applied at runtime. Compare by eye in the movement steps (level changes, stereo depth, haze).');
      return rows.join('\n');
    }
    if (fx) { rows.push('', 'Fixes 1-4 render the reference\'s exact pixels (checked in SwiftShader: 0 differing pixels at all three spots). 90 and 270 rows and the LOD row change the image; they only show what remains.'); return rows.join('\n'); }
    rows.push('', `multiview: ${this.mvOk === true ? 'drawn' : this.mvOk === false ? 'not available (per-eye fallback, so its rows equal the reference)' : 'not measured'}`);
    rows.push('Removing a feature changes the image; those rows only locate the cost. The rows that keep the image are: multiview, cut-out before projection, impostors (far trees only), and the reference at 270 rows (resolution).');
    return rows.join('\n');
  }
  impText() { // impostor check: costs, geometry vs fragments, per pass, movement
    const mile = (ms) => { const m = MILE.filter(([, t]) => ms <= t).pop(); return m ? `${m[0]}` : '<36'; }, R = this.res, g = (k, s) => (R[k] || {})[s];
    const rows = [`Pixtura impostor check (visibility-driven tree impostors, experiment) · population ${this.pop} · art rows 270 · each cell: render work with the GPU waited for (median ms) / frame interval (median ms) / milestone reached`,
      'Milestones (render work): 36 fps = 27.8 ms · 48 fps = 20.8 ms · 72 fps = 13.9 ms', ''];
    rows.push(['setting', ...QT_SPOTS].map((x, i) => (i ? x.padStart(20) : x.padEnd(32))).join(''));
    for (const c of QT_IMP) { const r = R[c.k]; if (!r || c.prof || c.move) continue;
      rows.push([c.label.padEnd(32), ...QT_SPOTS.map((s) => (r[s] ? `${f1(r[s].work)} / ${f1(r[s].med)} / ${mile(r[s].work)}` : '–').padStart(20))].join('')); }
    rows.push('', 'Savings against the existing renderer (ms of render work, positive = faster):');
    for (const k of ['vis', 'visAgg', 'impC', 'impA', 'allImp']) { const c = QT_IMP.find((x) => x.k === k); if (!R[k]) continue;
      rows.push(['  ' + c.label.padEnd(30), ...QT_SPOTS.map((s) => (g('ref', s) && g(k, s) ? f1(g('ref', s).work - g(k, s).work) : '–').padStart(20))].join('')); }
    rows.push('', 'Geometry vs fragments: at 90 rows the same trees and detail are drawn with about a ninth of the pixels, so the 90-row time is mostly geometry and fixed cost, and 270 minus 90 is mostly fragment work.');
    for (const [nm, a, t] of [['existing', 'ref', 'refT'], ['aggr. impostors', 'impA', 'impAT'], ['fixes + aggr. impostors', 'allImp', 'allImpT']]) {
      rows.push(['  ' + (nm + ' geometry (90)').padEnd(38), ...QT_SPOTS.map((s) => f1((g(t, s) || {}).work).padStart(20))].join(''));
      rows.push(['  ' + (nm + ' fragments').padEnd(38), ...QT_SPOTS.map((s) => (g(a, s) && g(t, s) ? f1(g(a, s).work - g(t, s).work) : '–').padStart(20))].join('')); }
    for (const [k, nm] of [['profVisA', 'aggressive visibility'], ['profImp', 'aggressive impostors']]) { const p = R[k]; if (!p) continue;
      const names = [...new Set(QT_SPOTS.flatMap((s) => Object.keys((p[s] || {}).seg || {})))];
      if (names.length) { rows.push('', `Per pass, ${nm} (ms, median; each pass waited for, so the sum is above the frame):`); for (const n of names) rows.push(['  ' + n.padEnd(30), ...QT_SPOTS.map((s) => f1(((p[s] || {}).seg || {})[n]).padStart(20))].join('')); } }
    rows.push('', 'Trees drawn as sprites (mean per frame):');
    for (const k of ['impC', 'impA', 'allImp']) if (R[k]) rows.push(['  ' + QT_IMP.find((x) => x.k === k).label.padEnd(30), ...QT_SPOTS.map((s) => (g(k, s) ? g(k, s).sprites.toFixed(0) : '–').padStart(20))].join(''));
    rows.push('', `Movement (${MOVE_PATH.length} jumps of 0.75 m around a 3 m square, one every ${MOVE_DT} ms): render work median / 95th percentile / longest frame interval (ms) · sprite<->geometry swaps and sprite direction changes per jump`);
    for (const c of QT_IMP.filter((x) => x.move)) { const r = R[c.k]; if (!r) continue;
      rows.push(['  ' + c.label.padEnd(30), ...QT_SPOTS.map((s) => { const x = r[s]; if (!x) return '–'.padStart(30); const j = Math.max(1, x.jumps);
        return `${f1(x.work)}/${f1(x.wp95)}/${f1(x.max)} ${c.k.startsWith('mvImp') ? `${(x.swaps / j).toFixed(1)}sw ${(x.dirSw / j).toFixed(1)}dir` : ''}`.padStart(30); })].join('')); }
    rows.push('', `Baked table: ${this.visInfo || 'not reported'} · sprites: ${this.impInfo || 'not reported'}`,
      'Impostors replace a whole obscured tree (bark and leaves) by one alpha-tested quad seen from eye height, 16 directions per tree type; exposed trees stay geometry. They change the image (on purpose): compare by eye in the movement steps for direction switching, stereo depth, popping and haze.');
    return rows.join('\n');
  }
  text() { // plain text for the page and copy/paste
    if (this.mode === 'imp') return this.impText();
    if (this.study) return this.ablateText();
    const sw = this.swSeen;
    const swLine = `Space Warp: ${sw.avail ? 'projection layer granted' : 'not available'}${sw.why ? ' (' + sw.why + ')' : ''}`;
    if (this.mode === 'long') {
      const rows = [`Pixtura sustained test · ${LONG_SPOT} · population ${this.pop} · 10 s windows: render ms with the GPU waited for (median) · frame interval ms (median, p95)`, swLine, ''];
      rows.push('  min  SW    render   frame    p95');
      for (const w of this.wins) rows.push(`${f1(w.t / 60).padStart(5)}  ${w.sw ? 'on ' : 'off'}  ${f1(w.work).padStart(7)} ${f1(w.med).padStart(7)} ${f1(w.p95).padStart(6)}`);
      const by = (on) => this.wins.filter((w) => w.sw === on), off = by(false);
      rows.push('', `vectors off: first minute render ${f1(med(off.slice(0, 5).map((w) => w.work)))} ms · last off minute ${f1(med(off.slice(-5).map((w) => w.work)))} ms (a rise at the same spot suggests throttling)`);
      if (by(true).length) rows.push(`median frame interval: vectors off ${f1(med(off.map((w) => w.med)))} ms · vectors on ${f1(med(by(true).map((w) => w.med)))} ms (27.8 = half rate, Space Warp engaged)`);
      return rows.join('\n');
    }
    if (this.mode === 'conifer') {
      const rows = ['Pixtura conifer study · each cell: render ms with the GPU waited for (median) · frame interval ms (median); budget 13.9 ms', ''];
      rows.push(['stand', ...QT_SPOTS].map((x, i) => (i ? x.padStart(14) : x.padEnd(26))).join(''));
      for (const c of QT_STANDS) { const r = this.res[c.k]; if (!r) continue; rows.push([c.label.padEnd(26), ...QT_SPOTS.map((s) => (r[s] ? `${r[s].work.toFixed(1)} · ${r[s].med.toFixed(1)}` : '–').padStart(14))].join('')); }
      rows.push('', 'same cover: dense conifers at the reference forest\'s projected crown cover (0.93); same density: about the reference\'s stems per hectare.', 'lod: conifer detail bias (plates and clusters sooner); eco: larger, fewer needle sprays plus lod 1.5.');
      return rows.join('\n');
    }
    const rows = [`Pixtura Quest test 6 · population ${this.pop} · each cell: render ms with the GPU waited for (median) · frame interval ms (median); budget 13.9 ms`, swLine, ''];
    rows.push(['setting', ...QT_SPOTS].map((x, i) => (i ? x.padStart(14) : x.padEnd(26))).join(''));
    for (const c of QT_CONFIGS) {
      const r = this.res[c.k]; if (!r) continue;
      rows.push([this.lab(c).padEnd(26), ...QT_SPOTS.map((s) => (r[s] ? `${r[s].work.toFixed(1)} · ${r[s].med.toFixed(1)}` : '–').padStart(14))].join(''));
    }
    // per-pass profiles: each pass waited for in turn (the sum is a little above the frame because passes never overlap here)
    for (const c of QT_CONFIGS.filter((x) => x.prof)) {
      const r = this.res[c.k]; if (!r) continue;
      const names = [...new Set(QT_SPOTS.flatMap((s) => Object.keys((r[s] || {}).seg || {})))];
      if (!names.length) continue;
      rows.push('', `per pass, ${this.lab(c)} (ms, median):`);
      for (const n of names) rows.push(['  ' + n.padEnd(24), ...QT_SPOTS.map((s) => f1(((r[s] || {}).seg || {})[n]).padStart(14))].join(''));
    }
    const swc = QT_CONFIGS.filter((c) => c.sw && this.res[c.k]);
    if (swc.length) rows.push('', 'Space Warp vectors written on ' + swc.map((c) => `${c.label}: ${QT_SPOTS.map((s) => ((this.res[c.k][s] || {}).sw == null ? '–' : Math.round(this.res[c.k][s].sw * 100) + '%')).join('/')}`).join(' · ') + ' of frames');
    rows.push('', `multiview for the whole frame: ${this.mvOk === true ? 'drawn (one pass of draws for both eyes)' : this.mvOk === false ? 'not available, per-eye fallback' : 'not measured'}`);
    rows.push('per pass: the GPU is waited for after every pass and subsystem, which splits the tiled GPU\'s render passes, so these add up to more than the unprofiled frame.');
    rows.push('With Space Warp engaged the frame interval should sit near 27.8 ms (36 Hz rendered, 72 Hz displayed).');
    return rows.join('\n');
  }
}
