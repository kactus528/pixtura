// Battlefield Lab (Phase 1: environmental scalability).
// Rolling terrain with hills, dirt paths and open clearings, populated by 1..500 trees that are all instances of a
// handful of baked prototypes. Every prototype's art lives once in a shared atlas with fixed addresses (as in the Tree
// Lab's direct mode); instances vary by scale, mirroring, a limited turn and a small foliage tint, never by texture.
// Lighting is baked, so instances are only mirrored across the vertical plane that contains the sun and turned a little:
// their lit side keeps facing the sun. Geometry has three distance tiers sharing the same texture addresses.
import { v3, rng, vnoise, smooth } from './math.js';
import { Builder, FLOATS, buildSiteEnv, bakeEmphasis } from './scene.js';
import { TREE_PARAMS, growSkeleton, growFoliage, barkMesh, emitLeavesD, treeGround } from './botany.js';
import { SLOT } from './scene.js';
import { buildFoliage, packClusters, spriteHulls } from './foliage.js';
import { generateUnderstory } from './understory.js';
import { runSync, within, keeping } from './loading.js';
import { coniferParams, CONIFER_KEYS, CONIFER_SPECIES, LOG_PROTOS } from './conifer.js';
import { OVERLAY_ROWS } from './materials.js';
import { VILLAGE, floorDist, padK, treeK, buildVillage } from './village.js';
import { WOODS, woodsHeight, woodsTreeK, buildWoods } from './woods.js';

export const BF = {
  half: 48, hmStep: 0.5, // heightmap: 0.5 m grid over the whole +-48 m map
  atlasW: 4096, atlasH: 1536, leafCols: 256, barkTpm: 64, align: 32, // shared surface atlas (mip k = art level k - 2)
  populations: [1, 10, 25, 50, 100, 250, 500],
  // geometry tiers: [max distance (m, before instance scale), bark branch levels kept, bark sides factor, leaf-card fraction]
  // ring step: keep every n-th ring along each branch (arc length is kept, so texture addresses stay put)
  tiers: [[16, 9, 1, 1, 1], [42, 2, 0.6, 0.34, 2], [1e9, 1, 0.45, 0.12, 3]],
  // directional impostors (hierarchical LOD, last level): each prototype baked from 16 azimuths x 3 elevations into one
  // texture whose mip k holds art level k + 1 (8, 4, 2 texels per metre), drawn as one quad per distant tree
  imp: { dirs: 16, els: [0, 30, 60], tpm: 8, levels: 3, dists: [16, 24, 32, 42], dist: 24 },
  // visibility-driven impostors (experiment, bfOpt.vimp): each prototype from 16 azimuths at standing eye height (96 sprites),
  // seen from eye level at a typical distance (so crowns are seen slightly from below), at art level 0 (16 texels per metre);
  // the sprites are re-derived from the live atlas whenever its lighting changes (one prototype per frame); optionally
  // (bfOpt.vimpRelight) a second image holds each texel's crown normal and rim depth for a relight between bakes.
  // Which trees: the baked visibility tier of the head's cell (1: <= 16 art px seen, 2: <= 160), beyond a minimum distance
  // (m, crown centre) per tier: conservative / aggressive. hyst: m of hysteresis on that distance.
  vimp: { dirs: 16, tpm: 16, levels: 3, eye: 1.65, dref: 14, cons: [0, 5, 12], agg: [0, 2.5, 5], hyst: 1 },
  // adaptive LOD (performance step 2): thresholds in art pixels per metre at the tree (projected size, not distance),
  // descending. fol: full cards -> clusters 50 % -> 25 % -> 10 %; imp: optional impostor below this; bark: tiers 0 -> 1 -> 2.
  // hyst: a tree changes level only when its size is this fraction past the threshold (no flicker at a boundary)
  lod: { fol: [7.6, 6.0, 2.9], imp: 0.6, bark: [7.6, 2.9], hyst: 0.08 }, // full cards where Phase 1 had full detail (16 m), 25 % to 42 m, 10 % beyond
  turn: 0.5, // +- instance turn (rad); full turns would put the baked lit side away from the sun
};
// six prototypes in three families (broad, tall, young); two seeds each
export const BF_PROTOS = [
  { seed: 11, trunkHeight: 3.0, spread: 3.6, primaries: 5, leafDensity: 0.6, leafSize: 0.45 },
  { seed: 41, trunkHeight: 3.2, spread: 3.9, primaries: 6, leafDensity: 0.6, leafSize: 0.45 },
  { seed: 23, trunkHeight: 4.2, spread: 2.8, primaries: 7, branchAngle: 0.6, leafDensity: 0.6, leafSize: 0.45 },
  { seed: 57, trunkHeight: 4.6, spread: 2.6, primaries: 6, branchAngle: 0.55, leafDensity: 0.6, leafSize: 0.45 },
  { seed: 31, trunkHeight: 2.2, spread: 2.6, primaries: 4, levels: 2, leafDensity: 0.6, leafSize: 0.45 },
  { seed: 73, trunkHeight: 2.5, spread: 2.4, primaries: 5, levels: 2, leafDensity: 0.65, leafSize: 0.42 },
].map((p) => ({ ...TREE_PARAMS, ...p, approach: 'D' }));

// ---------------------------------------------------------------- biomes (conifer study)
// A biome is a species mix and stand structure on the Forest Walk terrain (same trail, so walks and measurements compare
// like with like). The reference biome IS the Forest Walk: its prototypes, placements and terrain are untouched.
// mix: species weights (broadleaf = the six reference prototypes); density: trees per hectare where trees grow;
// age: mean age class (0 young, 1 mature, 2 old) and its spread; canopy: target projected crown cover of the stand
// (openings are made by a slow gap field until the cover matches); understory: understory density multiplier;
// terrain: 'forest' (the Forest Walk), 'meadow' (a wide open meadow inside the loop), 'slopes' (a steep mountainside)
export const SPECIES_KEYS = ['broadleaf', ...CONIFER_KEYS];
export const SPECIES_NAMES = { broadleaf: 'Broadleaf (reference oaks)', ...Object.fromEntries(CONIFER_KEYS.map((k) => [k, CONIFER_SPECIES[k].name])) };
export const BIOMES = {
  reference: { name: 'Deciduous forest (reference)', reference: true, mix: { broadleaf: 1 }, density: 540, age: 1, ageVar: 0.5, canopy: 0.8, understory: 1, terrain: 'forest' },
  dense: { name: 'Dense coniferous forest', mix: { douglas: 0.45, spruce: 0.25, lodgepole: 0.2, ponderosa: 0.1 }, density: 620, age: 1.1, ageVar: 0.6, canopy: 0.8, understory: 0.6, terrain: 'forest' },
  sparse: { name: 'Sparse ponderosa woodland', mix: { ponderosa: 0.9, douglas: 0.1 }, density: 160, age: 1.3, ageVar: 0.6, canopy: 0.3, understory: 1.1, terrain: 'forest' },
  mixed: { name: 'Mixed deciduous and coniferous forest', mix: { broadleaf: 0.5, douglas: 0.25, spruce: 0.1, ponderosa: 0.15 }, density: 540, age: 1, ageVar: 0.6, canopy: 0.7, understory: 0.9, terrain: 'forest' },
  meadow: { name: 'Mountain meadow surrounded by forest', mix: { lodgepole: 0.4, spruce: 0.3, douglas: 0.2, ponderosa: 0.1 }, density: 520, age: 1, ageVar: 0.7, canopy: 0.55, understory: 1.2, terrain: 'meadow' },
  slopes: { name: 'Forested mountain slopes', mix: { douglas: 0.4, ponderosa: 0.3, lodgepole: 0.3 }, density: 420, age: 1.1, ageVar: 0.8, canopy: 0.6, understory: 0.8, terrain: 'slopes' },
};
// the prototype set of a biome: the six broadleaf prototypes if it has any broadleaf, and each conifer species with a
// share at three ages (young, mature, old). Each carries its palette rows for the bake.
function protoSet(mix, withLogs = true, sprayK = 1) {
  const list = [];
  if ((mix.broadleaf || 0) > 0) BF_PROTOS.forEach((p) => list.push({ p, species: 'broadleaf', age: 1 }));
  for (const k of CONIFER_KEYS) if ((mix[k] || 0) > 0) for (const age of [0, 1, 2]) {
    const p = coniferParams(k, age, 101 + CONIFER_KEYS.indexOf(k) * 37 + age * 11, { sprayK });
    list.push({ p, species: k, age, palOvr: [OVERLAY_ROWS[p.palette.needles] + 1, OVERLAY_ROWS[p.palette.bark] + 1] });
  }
  if (withLogs) LOG_PROTOS.forEach((p) => list.push({ p, species: 'log', age: 2, palOvr: [0, OVERLAY_ROWS[p.bark] + 1] }));
  return list;
}

// ---------------------------------------------------------------- terrain
const PATHS = [
  [[-50, 14], [-34, 11], [-20, 6], [-8, 4], [4, 2], [16, -3], [28, -2], [40, -8], [50, -10]],
  [[2, 2], [0, -10], [-6, -22], [-4, -34], [-10, -50]],
  [[6, 3], [12, 16], [10, 28], [18, 40], [22, 50]],
];
const CLEARINGS = [{ c: [2, 3], r: 13 }, { c: [-26, -20], r: 8 }, { c: [28, 22], r: 7 }, { c: [30, -24], r: 6 }];
function segDist(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
// Forest Walk (stability benchmark): one winding loop through dense woods, a path across it, one small glade.
// Trees stand close to the paths so canopies close over them.
const loop = (() => { const p = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2, r = 27 + 6 * Math.sin(3 * t + 0.7) + 2.5 * Math.sin(5 * t); p.push([r * Math.cos(t), r * Math.sin(t)]); } return p; })();
export const LAYOUTS = {
  battlefield: { paths: PATHS, clearings: CLEARINGS, minD: 2.8, pathClear: 2.6, populations: [1, 10, 25, 50, 100, 250, 500], first: [-9, -9], pathW: [0.8, 3.5] },
  forest: { paths: [loop, [[-30, 2], [-18, 7], [-7, -2], [4, 5], [15, -3], [30, 1]]], clearings: [{ c: [10, -14], r: 4.5 }], minD: 2.1, pathClear: 1.4,
    populations: [100, 250, 500, 750, 1000], first: null, pathW: [0.5, 2.0], walk: loop },
  // the Arcade Campaign's first stage (src/village.js): a road through an abandoned village into the forest
  village: { paths: [VILLAGE.road, VILLAGE.depart], clearings: [{ c: VILLAGE.court.c, r: VILLAGE.court.r }, { c: [3, 38], r: 5 }], minD: 2.4, pathClear: 2.2,
    populations: [150, 250, 350], first: null, pathW: [1.0, 2.8], floor: floorDist, pads: padK, treeK, village: true },
  // the second stage (src/woods.js): a narrow trail down through dense woods, a clearing, a climb to a ravine's rim
  woods: { paths: [WOODS.trail], clearings: [{ c: WOODS.clearing.c, r: WOODS.clearing.r }], minD: 2.0, pathClear: 1.5, populations: [250, 400, 500], first: WOODS.oak,
    pathW: [0.5, 1.9], treeK: woodsTreeK, terrain: 'woods', steepMax: 0.8, woods: true },
};
let LY = LAYOUTS.battlefield;
export function pathDist(x, z) { let d = 1e9; for (const P of LY.paths) for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segDist(x, z, P[i], P[i + 1])); return LY.floor ? Math.min(d, LY.floor(x, z)) : d; }
function clearingK(x, z) { let k = 0; for (const c of LY.clearings) k = Math.max(k, 1 - smooth(c.r * 0.7, c.r + 3, Math.hypot(x - c.c[0], z - c.c[1]))); return k; }
let TERRAIN = 'forest';
function rawHeight(x, z) {
  let h = 1.3 + 3.4 * vnoise(x / 23 + 5.3, z / 23 + 1.7) + 1.3 * vnoise(x / 9.5 + 2.1, z / 9.5 + 8.4) + 0.25 * vnoise(x / 3.3, z / 3.3);
  h += 3.2 * Math.exp(-((x + 30) ** 2 + (z - 26) ** 2) / 260) + 2.4 * Math.exp(-((x - 34) ** 2 + (z + 6) ** 2) / 180); // two hills
  if (TERRAIN === 'slopes') h = h * 1.6 + 0.24 * (40 - z) + 2.6 * vnoise(x / 13 + 7.7, z / 31 + 1.1) + 1.4 * Math.sin(x / 7.5 + 2 * vnoise(x / 20, z / 20)) * smooth(-30, 20, -z); // a mountainside rising to the north (-z) with spurs and gullies
  if (TERRAIN === 'village') { // a shallow valley: the start on a rise in the south, low hills east and west, rising gently north into the forest
    h = 1.0 + 1.2 * vnoise(x / 23 + 5.3, z / 23 + 1.7) + 0.5 * vnoise(x / 9.5 + 2.1, z / 9.5 + 8.4) + 0.2 * vnoise(x / 3.3, z / 3.3);
    h += 4.2 * smooth(24, 44, z) + 3 * smooth(20, 46, Math.abs(x)) * (0.7 + 0.6 * vnoise(x / 11, z / 13)) + 1.4 * smooth(30, 50, -z);
  }
  if (TERRAIN === 'woods') h = woodsHeight(x, z); // the Deep Woods: a rise, a valley, a climb, a ravine (src/woods.js)
  if (TERRAIN === 'meadow') h = h * 0.75 + 0.012 * (x * x + z * z) * 0.12; // a shallow basin: the meadow sits in the middle of the loop
  return h;
}
function buildHeightmap() {
  const n = Math.round(BF.half * 2 / BF.hmStep) + 1, hm = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -BF.half + i * BF.hmStep, z = -BF.half + j * BF.hmStep;
    let h = rawHeight(x, z);
    // clearings flatten toward a gentle local level; paths are eased into the slope
    const ck = clearingK(x, z); if (ck > 0) h = h * (1 - 0.55 * ck) + rawHeight(x * 0.2, z * 0.2) * 0.55 * ck;
    const pk = 1 - smooth(LY.pathW[0], LY.pathW[1], pathDist(x, z)); h -= 0.12 * pk;
    if (LY.pads) { const [k, at] = LY.pads(x, z); if (k > 0) { const c = VILLAGE.houses[at].c; h = h * (1 - k) + rawHeight(c[0], c[1]) * k; } } // level pads under the cottages
    hm[j * n + i] = h;
  }
  return { n, hm };
}
function sampler({ n, hm }) {
  return (x, z) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x + BF.half) / BF.hmStep)), fz = Math.max(0, Math.min(n - 1.001, (z + BF.half) / BF.hmStep));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
    const a = hm[j * n + i], b = hm[j * n + i + 1], c = hm[(j + 1) * n + i], d = hm[(j + 1) * n + i + 1];
    return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
  };
}
function buildGroundMesh(b, H) {
  const N = 96, S = BF.half * 2 / N; // 1 m cells
  const nrm = (x, z) => v3.norm([H(x - 0.5, z) - H(x + 0.5, z), 1, H(x, z - 0.5) - H(x, z + 0.5)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -BF.half + i * S, z0 = -BF.half + j * S, x1 = x0 + S, z1 = z0 + S;
    const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, H(x, z), z]);
    const ns = p.map((q) => nrm(q[0], q[2]));
    for (const k of [0, 3, 2, 0, 2, 1]) b.v(p[k], ns[k], [1, 0, 0], [0, 0, -1], [p[k][0], -p[k][2]], [499, 499], [999, 999], SLOT.TERRAIN, 1, 0.5);
  }
}

// fewer rings for distant tiers: keep both ends and every n-th ring. u is then measured along the chords, which is
// shorter than the full polyline by well under 1 % on these gently curved limbs (texture addresses barely move).
function thinRings(br, n) {
  const idx = []; for (let i = 0; i < br.pts.length; i += n) idx.push(i);
  if (idx[idx.length - 1] !== br.pts.length - 1) idx.push(br.pts.length - 1);
  return { ...br, pts: idx.map((i) => br.pts[i]), rad: idx.map((i) => br.rad[i]) };
}
// ---------------------------------------------------------------- foliage levels (foliage.js) -> GPU tables
// idx: one run of global card indices per prototype (interior-culled cards in cluster order); clusters: 8 texels each
//   0 centre xyz, atlas x | 1 T xyz, half width | 2 B xyz, half height | 3 N xyz, atlas y | 4..7 outline (8 x [u, v])
// levels per prototype: L[0] = 50 %, L[1] = 25 %, L[2] = 10 % of the original card count
export const FOL = { levels: [0.5, 0.25, 0.1], cluW: 2048 };
function foliageTables(protos) {
  const idx = [], all = [];
  for (const pr of protos) {
    const f = pr.fol; f.idxStart = idx.length; f.idxCount = f.order.length;
    for (const i of f.order) idx.push(pr.cardStart + i);
    f.clu.forEach((L) => L.forEach((c) => { c.memberStart = f.idxStart + c.run[0]; all.push(c); }));
  }
  const pack = packClusters(all, FOL.cluW);
  const recs = new Float32Array(Math.max(1, all.length) * 32); let k = 0;
  for (const pr of protos) {
    pr.fol.levelRange = pr.fol.clu.map((L) => { const start = k; for (const c of L) {
      recs.set([...c.c, c.x, ...c.T, c.hw, ...c.B, c.hh, ...c.N, c.y], k * 32); recs.set(c.hull.flat(), k * 32 + 16); c.index = k; k++; }
      return { start, count: L.length }; });
  }
  const idxRows = Math.ceil(Math.max(1, idx.length) / 4096), idxTex = new Float32Array(idxRows * 4096); idxTex.set(idx);
  const cluRows = Math.ceil(Math.max(1, k) * 8 / 4096), cluTex = new Float32Array(cluRows * 4096 * 4); cluTex.set(recs);
  return { idxTex, idxRows, cluTex, cluRows, clusters: all, atlas: pack, hulls: spriteHulls() };
}
// ---------------------------------------------------------------- prototypes (built once, baked once, shared)
// local frame: trunk base at the origin. Branch rectangles and leaf cells are assigned here, in one shared atlas.
function buildPrototypes(set) { return runSync(prototypeSteps(set)); }
function* prototypeSteps(set = BF_PROTOS.map((p) => ({ p, species: 'broadleaf', age: 1 }))) { // yields after each prototype (loading progress)
  const protos = [], allCards = [], barkData = [], barkAtlas = [], barkGnd = [];
  const rects = [];
  for (let v = 0; v < set.length; v++) {
    if (v) yield { stage: `Growing tree ${v + 1} of ${set.length}`, p: v / set.length };
    const p = set[v].p, sk = growSkeleton(p, [0, 0, 0]), g0 = sk.g0;
    const fol = growFoliage(p, sk), cards = [];
    emitLeavesD(fol, p, cards);
    // shuffle cards (deterministic) so any prefix is an even thinning of the whole crown (distance tiers draw prefixes)
    const nC = cards.length / 16, order = [...Array(nC).keys()], r = rng(p.seed * 131 + 7);
    for (let i = nC - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const cardStart = allCards.length / 16;
    for (const i of order) for (let k = 0; k < 16; k++) allCards.push(cards[i * 16 + k] - (k === 1 ? g0 : 0));
    // per-branch texture extents (identical for every tier: u = arc length, v = angle * radius)
    const probe = new Builder(); probe.surf = [];
    for (const br of sk.branches) barkMesh(probe, br, SLOT.BARK);
    // conifer limbs share rectangles by kind and length (dozens of thin, mostly hidden limbs per tree: one rectangle per
    // length class holds their bark; each limb bakes into it, so neighbouring limbs show one another's light)
    const shared = new Map();
    const brRect = probe.surf.map((s, i) => {
      const w = Math.ceil((Math.floor(s.umax * BF.barkTpm) + 2) / BF.align) * BF.align, h = Math.ceil((Math.floor(s.vmax * BF.barkTpm) + 2) / BF.align) * BF.align, key = sk.branches[i].shareRect;
      if (key) { const k = key + Math.ceil(w / 64); let R = shared.get(k); if (!R) { R = { w: Math.ceil(w / 64) * 64, h: 0 }; shared.set(k, R); rects.push(R); } R.h = Math.max(R.h, h); return R; }
      const R = { w, h }; rects.push(R); return R; });
    // tiers: keep branch levels <= tier limit (roots and trunk always), fewer sides further away
    const tiers = BF.tiers.map(([, lev, sidesK, frac, ring], ti) => {
      const b = new Builder(); b.surf = [];
      const kept = [];
      sk.branches.forEach((br, i) => {
        if (br.level > lev || (ti === BF.tiers.length - 1 && br.root)) return; // the far tier drops the surface roots too
        const c0 = b.count;
        barkMesh(b, ring > 1 ? thinRings(br, ring) : br, SLOT.BARK, sidesK); kept.push(i);
        // ground fit (vertex shader): height above the prototype's own ground, and how fully the vertex follows the real ground
        for (let q = c0; q < b.count; q++) {
          const x = b.d[q * FLOATS], y = b.d[q * FLOATS + 1], z = b.d[q * FLOATS + 2], hA = y - treeGround(x, z);
          barkGnd.push(hA, br.root || br.ground ? 1 : br.level === 0 ? 1 - smooth(0.2, 1.0, hA) : 0);
        }
      });
      const first = barkData.length / FLOATS, d = b.d;
      for (let k = 0; k < d.length; k += FLOATS) d[k + 1] -= g0;
      for (let k = 0; k < d.length; k++) barkData.push(d[k]);
      const atl = new Array(b.count);
      b.surf.forEach((s, si) => { for (let q = s.start; q < s.end; q++) atl[q] = brRect[kept[si]]; });
      for (const a of atl) barkAtlas.push(a);
      return { first, count: b.count, cards: nC ? Math.max(1, Math.round(nC * frac)) : 0, leafScale: 1 / Math.sqrt(Math.max(frac, 1e-3)) };
    });
    let top = 0, rad = 0; for (const br of sk.branches) for (const q of br.pts) { top = Math.max(top, q[1] - g0); rad = Math.max(rad, Math.hypot(q[0], q[2])); }
    const folL = nC ? buildFoliage(allCards.slice(cardStart * 16), cardStart, nC, p.leafSize, p.seed) // logs have no foliage
      : { keep: [], order: [], nBuried: 0, vis: [], clu: [[], [], []], mpp: p.leafSize / 16, mpp1: p.leafSize / 8, crownC: [0, 0, 0] };
    protos.push({ params: p, cardStart, cards: nC, tiers, height: top + p.leafSize, radius: rad + p.leafSize * (p.form === 'conifer' ? 1 : 2) + 0.5, fol: folL,
      species: set[v].species, age: set[v].age, palOvr: set[v].palOvr || null, form: p.form || 'broadleaf',
      gen: { sk, fol, order, g0, brRect } }); // the generator's own composition, kept for the vector-impostor experiment (data only)
  }
  const foliage = foliageTables(protos);
  // shared atlas: leaf cells first (cell = global card index), then all branch rectangles shelf-packed
  const nCards = allCards.length / 16, leafRows = Math.ceil(nCards / BF.leafCols), y0 = Math.ceil(leafRows * 16 / BF.align) * BF.align;
  let x = 0, y = y0, rowH = 0, used = nCards * 256;
  for (const R of rects.slice().sort((a, c) => c.h - a.h)) {
    if (x + R.w > BF.atlasW) { x = 0; y += rowH; rowH = 0; }
    R.x = x; R.y = y; x += R.w; rowH = Math.max(rowH, R.h); used += R.w * R.h;
  }
  // the atlas is as tall as its prototype set needs (at least the reference 1536; a multiple of 256 keeps 6 mips aligned)
  const atlasH = Math.max(BF.atlasH, Math.ceil((y + rowH) / 256) * 256), ok = atlasH <= 4096;
  const atlasVert = new Float32Array(barkAtlas.length * 4);
  barkAtlas.forEach((R, i) => atlasVert.set([R.x, R.y, R.w, R.h], i * 4));
  // card texture: 4 texels (16 floats) per card, 1024 cards per row
  const cardRows = Math.ceil(nCards / 1024), cardTex = new Float32Array(4096 * cardRows * 4);
  cardTex.set(allCards);
  return { protos, foliage, barkData: new Float32Array(barkData), barkGnd: new Float32Array(barkGnd), barkVerts: barkData.length / FLOATS, atlasVert, cardTex, cardRows, nCards, atlas: { w: BF.atlasW, h: atlasH, ok, used, top: y + rowH, leafCols: BF.leafCols } };
}

// ---------------------------------------------------------------- placements: an ordered list, so every population is a prefix
function placeTrees(H, n = 500) {
  const r = rng(2024), out = [], minD = LY.minD;
  const ok = (x, z) => Math.abs(x) < BF.half - 3 && Math.abs(z) < BF.half - 3 && pathDist(x, z) > LY.pathClear && clearingK(x, z) < 0.05
    && Math.abs(H(x + 1, z) - H(x - 1, z)) < (LY.steepMax ?? 0.55) && Math.abs(H(x, z + 1) - H(x, z - 1)) < (LY.steepMax ?? 0.55)
    && out.every((t) => Math.hypot(t.pos[0] - x, t.pos[2] - z) > minD) && (!LY.treeK || r() < LY.treeK(x, z));
  const add = (x, z) => {
    const variant = Math.floor(r() * BF_PROTOS.length);
    out.push({ pos: [x, H(x, z) - 0.04, z], variant, scale: 0.82 + r() * 0.4, turn: (r() * 2 - 1) * BF.turn, mirror: r() < 0.5 ? 1 : 0, tint: r() * 2 - 1 });
  };
  if (LY.first) add(...LY.first); // the first tree stands at the edge of the main clearing, in view of the start position
  for (let tries = 0; out.length < n && tries < 120000; tries++) { const x = (r() * 2 - 1) * BF.half, z = (r() * 2 - 1) * BF.half; if (ok(x, z)) add(x, z); }
  return out;
}

// biome placements: an ecological site preference per species, a stocking density, an age distribution and openings
// that bring the projected crown cover to the biome's target. Ordered randomly, so every population is a prefix.
//   site: wet = hollow (below its 12 m neighbourhood); sun = slope facing the sun side (+x, -z here); steep = slope
const SITE = {
  broadleaf: (e) => 0.4 + 0.9 * e.wet - 0.5 * e.steep,
  ponderosa: (e) => 0.35 + 0.9 * e.sun + 0.4 * e.steep - 0.7 * e.wet,
  lodgepole: (e) => 0.6 + 0.3 * (1 - e.steep) - 0.2 * e.wet + 0.2 * e.edge,
  spruce: (e) => 0.25 + 1.2 * e.wet - 0.4 * e.sun,
  douglas: (e) => 0.6 + 0.5 * e.steep - 0.4 * e.sun + 0.2 * e.wet,
};
function siteAt(H, x, z) {
  const gx = (H(x + 1.5, z) - H(x - 1.5, z)) / 3, gz = (H(x, z + 1.5) - H(x, z - 1.5)) / 3, steep = Math.min(1, Math.hypot(gx, gz) * 1.6);
  let nb = 0; for (const [a, b] of [[8, 0], [-8, 0], [0, 8], [0, -8], [6, 6], [-6, 6], [6, -6], [-6, -6]]) nb += H(x + a, z + b);
  const wet = Math.max(0, Math.min(1, (nb / 8 - H(x, z)) * 0.9 + 0.35)), sun = Math.max(0, Math.min(1, 0.5 + (-gx * 0.85 + gz * 0.5) * 1.5)); // downhill toward the sun = sunny
  return { steep, wet, sun, edge: clearingK(x, z) > 0.01 ? 1 : 0 };
}
// projected crown cover of a stand (share of the map under at least one crown disc, 1 m grid); logs excluded
export function crownCover(list, protos) {
  const N = 96, g = new Uint8Array(N * N); let c = 0;
  for (const t of list) { if (t.log) continue; const pr = protos[t.variant], R = Math.max(0.5, (pr.radius - (pr.form === 'conifer' ? 0.4 : 0.6)) * 0.82 * t.scale), cx = t.pos[0] + 48, cz = t.pos[2] + 48;
    for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(N - 1, Math.ceil(cz + R)); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(N - 1, Math.ceil(cx + R)); i++)
      if (!g[j * N + i] && Math.hypot(i + 0.5 - cx, j + 0.5 - cz) < R) { g[j * N + i] = 1; c++; } }
  return c / (N * N);
}
export function placeBiome(H, biome, protos, seed = 2024, site = null) { // site (optional): { ok(x, z), steepMax } from another terrain
  const r = rng(seed), mix = biome.mix, keys = SPECIES_KEYS.filter((k) => (mix[k] || 0) > 0);
  const byKey = {}; protos.forEach((pr, i) => { (byKey[pr.species] = byKey[pr.species] || []).push(i); });
  const spacing = Math.sqrt(10000 / Math.max(20, biome.density)), minD = Math.max(1.6, 0.72 * spacing);
  const steepMax = site && site.steepMax ? site.steepMax : TERRAIN === 'slopes' ? 1.5 : 0.55;
  const grid = new Map(), G = minD, gk = (x, z) => Math.floor((x + 60) / G) * 1000 + Math.floor((z + 60) / G);
  const near = (x, z, d) => { const i0 = Math.floor((x + 60) / G), j0 = Math.floor((z + 60) / G); for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const t of grid.get(i * 1000 + j) || []) if (Math.hypot(t.pos[0] - x, t.pos[2] - z) < d) return true; return false; };
  const ok = (x, z) => Math.abs(x) < BF.half - 3 && Math.abs(z) < BF.half - 3 && pathDist(x, z) > LY.pathClear + 0.9 && clearingK(x, z) < 0.05 // conifer boles are wider: a little more room beside the trail
    && Math.abs(H(x + 1, z) - H(x - 1, z)) < steepMax && Math.abs(H(x, z + 1) - H(x, z - 1)) < steepMax && (!site || site.ok(x, z));
  // candidates: Poisson-disc darts at the stocking density; species by mix x site preference; age by the distribution
  const cand = [];
  for (let tries = 0; tries < 60000 && cand.length < 4000; tries++) {
    const x = (r() * 2 - 1) * BF.half, z = (r() * 2 - 1) * BF.half;
    if (!ok(x, z) || near(x, z, minD * (0.85 + 0.3 * r()))) continue;
    const e = siteAt(H, x, z); let tot = 0; const w = keys.map((k) => { const v = (mix[k] || 0) * Math.max(0.05, SITE[k](e)); tot += v; return v; });
    let q = r() * tot, sp = keys[0]; for (let i = 0; i < keys.length; i++) { q -= w[i]; if (q <= 0) { sp = keys[i]; break; } }
    let variant;
    if (sp === 'broadleaf') variant = byKey.broadleaf[Math.floor(r() * byKey.broadleaf.length)];
    else { const g = (r() + r() + r() - 1.5) * 1.4, a = Math.max(0, Math.min(2, Math.round(biome.age + g * biome.ageVar))); variant = byKey[sp][a]; }
    const t = { pos: [x, H(x, z) - 0.04, z], variant, scale: 0.84 + r() * 0.34, turn: (r() * 2 - 1) * BF.turn, mirror: r() < 0.5 ? 1 : 0, tint: r() * 2 - 1, species: sp, gap: 0 };
    const k = gk(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); cand.push(t);
  }
  // openings: a slow two-octave gap field; trees stand where it exceeds a threshold found by bisection on crown cover
  const off = r() * 100;
  for (const t of cand) t.gap = 0.7 * vnoise(t.pos[0] / 17 + off, t.pos[2] / 17 - off) + 0.3 * vnoise(t.pos[0] / 6.5 - off, t.pos[2] / 6.5 + off);
  const cover = (list) => crownCover(list, protos);
  let lo = -0.01, hi = 1.01, out = cand;
  if (cover(cand) > biome.canopy) for (let it = 0; it < 14; it++) { const th = (lo + hi) / 2, L = cand.filter((t) => t.gap > th); if (cover(L) > biome.canopy) lo = th; else hi = th; }
  out = cand.filter((t) => t.gap > lo);
  // fallen and decaying logs: under the stand (more where it is dense), clear of the trail and of standing boles
  const logs = byKey.log || [], nLog = logs.length ? Math.round(24 * (biome.understory ?? 1) * Math.min(1.4, out.length / 300)) : 0;
  for (let k = 0, tries = 0; k < nLog && tries < 4000; tries++) {
    const x = (r() * 2 - 1) * (BF.half - 6), z = (r() * 2 - 1) * (BF.half - 6);
    if (pathDist(x, z) < 4.5 || clearingK(x, z) > 0.3 || out.some((t) => !t.log && Math.hypot(t.pos[0] - x, t.pos[2] - z) < 2.2)) continue;
    let near = 0; for (const t of out) if (!t.log && Math.hypot(t.pos[0] - x, t.pos[2] - z) < 9) near++;
    if (r() > near / 6) continue;
    out.push({ pos: [x, H(x, z) - 0.04, z], variant: logs[k % logs.length], scale: 0.8 + r() * 0.4, turn: (r() * 2 - 1) * BF.turn, mirror: r() < 0.5 ? 1 : 0, tint: r() * 2 - 1, species: 'log', log: true }); k++;
  }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } // random order: prefixes thin evenly
  return { trees: out, cover: cover(out), candidates: cand.length, minD };
}

// viewpoints: x, z, height above the terrain (eye height for the ground views), yaw, pitch
export const BF_PRESETS = {
  edge: { x: 6, z: 15, up: 1.7, yaw: 0.35, pitch: 0.08 },
  path: { x: -30, z: 10, up: 1.7, yaw: -1.45, pitch: 0.04 },
  forest: { x: 33, z: 16, up: 1.7, yaw: 1.12, pitch: 0.05 },
  tactical: { x: 26, z: 34, up: 20, yaw: 0.72, pitch: 0.48 },
};
export const FOREST_PRESETS = {
  trail: { x: 27 + 6 * Math.sin(0.7), z: 0, up: 1.7, yaw: Math.PI, pitch: 0.03 },
  dense: { x: -12, z: 18, up: 1.7, yaw: 0.9, pitch: 0.02 },
  canopy: { x: -20.5, z: 6, up: 1.7, yaw: -0.4, pitch: -0.55 },
  glade: { x: 10, z: -14, up: 1.7, yaw: 2.6, pitch: 0.02 },
};
export const VILLAGE_PRESETS = {
  start: { x: 3.4, z: 41.5, up: 1.7, yaw: 0.12, pitch: 0.1 },
  street: { x: 0.3, z: 17, up: 1.7, yaw: 0, pitch: 0.02 },
  court: { x: -1, z: -8.5, up: 1.7, yaw: 0.05, pitch: 0.03 },
  over: { x: 16, z: 34, up: 14, yaw: 0.45, pitch: 0.42 },
};
// the village's materials: stone cottages with timber frames and old wooden shingles, rubble footings, plank doors
export const WOODS_PRESETS = {
  start: { x: 35.6, z: 41.2, up: 1.7, yaw: 1.0, pitch: 0.06 },
  valley: { x: -6.6, z: 28.6, up: 1.7, yaw: 1.3, pitch: 0.02 },
  clearing: { x: -25.4, z: -2.2, up: 1.7, yaw: -0.41, pitch: 0.02 },
  climb: { x: -1.2, z: -20.6, up: 1.7, yaw: -2.2, pitch: 0.05 },
  overlook: { x: 16.6, z: -31.4, up: 1.7, yaw: 0.95, pitch: -0.3 }, // down the ravine, west
};
// the woods' materials: the village's oak forest; boulders of natural rock; the hunters' camp in timber and planks
export const WOODS_SLOTS = { BARK: 'oakBark', FOLIAGE: 'oakLeaves', GRASS: 'lawn', ROCK: 'naturalRock', TIMBER: 'timber', GATE: 'oldPlanks', IRON: 'iron', STEEL: 'darkness' };
export const VILLAGE_SLOTS = { BARK: 'oakBark', FOLIAGE: 'oakLeaves', GRASS: 'lawn', WALL: 'cottageStone', PLINTH: 'cyclopean', TIMBER: 'timber', GATE: 'oldPlanks', ROOF: 'woodShingles', ROCK: 'naturalRock', IRON: 'iron',
  FRIEZE: 'mortar', TOWER: 'limewash', STAIRS: 'limestone', BRONZE: 'looseSoil', GOLD: 'dryGrass', STEEL: 'darkness' }; // the cottages' joints, plaster, dressed stone; garden soil; hay (slots the terrain does not use)
const presetsOn = (H, PR = BF_PRESETS) => Object.fromEntries(Object.entries(PR).map(([k, p]) => [k, { pos: [p.x, H(p.x, p.z) + p.up, p.z], yaw: p.yaw, pitch: p.pitch }]));
// impostor cells: one square per (prototype, direction), side 2 * rho (the bounding sphere around the crown centre),
// a multiple of 4 texels at the base level so the two coarser levels stay aligned; one row of 16 azimuths per elevation
// eye-level impostor atlas: one row of 16 sprites per prototype, rows stacked (mip k = art level k)
function vimpLayout(protos) {
  const I = BF.vimp, cells = []; let y = 0, w = 0;
  for (const pr of protos) {
    const cy = pr.height * 0.5, rho = Math.hypot(pr.radius, cy) * 1.03, n = Math.ceil(2 * rho * I.tpm / 4) * 4;
    cells.push({ x: 0, y, n, cy, rho: n / I.tpm / 2, el: Math.atan2(I.eye - cy, I.dref) * 180 / Math.PI }); y += n; w = Math.max(w, n * I.dirs);
  }
  return { w: Math.ceil(w / 4) * 4, h: Math.ceil(y / 4) * 4, cells, ok: w <= 8192 && y <= 8192 };
}
function impostorLayout(protos) {
  const I = BF.imp, cells = []; let y = 0, x = 0, colW = 0, h = 0; // blocks stack in columns no taller than 4096
  for (const pr of protos) {
    const cy = pr.height * 0.5, rho = Math.hypot(pr.radius, cy) * 1.03, n = Math.ceil(2 * rho * I.tpm / 4) * 4, bh = n * I.els.length;
    if (y + bh > 4096) { x += colW; y = 0; colW = 0; }
    cells.push({ x, y, n, cy, rho: n / I.tpm / 2 }); y += bh; colW = Math.max(colW, n * I.dirs); h = Math.max(h, y);
  }
  const w = Math.ceil((x + colW) / 4) * 4, hh = Math.ceil(h / 4) * 4;
  return { w, h: hh, cells, ok: w * hh <= 4096 * 2048 }; // optional aerial-view level: skipped when it would cost more than 32 MB
}
// opt.biome: { preset, mix, density, age, ageVar, canopy, understory } (Battlefield Lab biomes, on the Forest Walk layout)
export function biomeOf(b) { const B = { ...BIOMES[(b && b.preset) || 'reference'], ...(b || {}) }; B.mix = { ...BIOMES[B.preset || 'reference'].mix, ...((b && b.mix) || {}) }; return B; }
export const isReferenceBiome = (B) => !B || ((B.preset || 'reference') === 'reference' && JSON.stringify(biomeOf(B)) === JSON.stringify(biomeOf({ preset: 'reference' })));
export function buildBattlefieldScene(opt = {}) { return runSync(battlefieldSteps(opt)); }
// the same build in steps (yields { stage, p }); the layout globals are put back after each step, as other code may run between
export function battlefieldSteps(opt = {}) {
  const biome = opt.biome && !isReferenceBiome(opt.biome) ? biomeOf(opt.biome) : null;
  if (biome) opt = { ...opt, layout: 'forest' };
  const ly = biome && biome.terrain === 'meadow' ? { ...LAYOUTS.forest, clearings: [{ c: [0, 0], r: 17 }, ...LAYOUTS.forest.clearings] } : LAYOUTS[opt.layout || 'battlefield'];
  const ter = biome ? biome.terrain : ly.terrain || 'forest', put = () => { LY = ly; TERRAIN = ter; }; put();
  return keeping(battlefieldGen(opt, biome), put);
}
function* battlefieldGen(opt, biome) {
  yield { stage: 'Shaping the ground', p: 0 };
  const hmd = buildHeightmap(), H = sampler(hmd);
  const b = new Builder();
  buildGroundMesh(b, H);
  const vil = LY.village ? buildVillage(b, H) : LY.woods ? buildWoods(b, H) : null; // cottages, rocks, logs and props into the static mesh (collision: bf.village)
  const wds = !!LY.woods;
  yield { stage: 'Growing trees', p: 0.12 };
  const P = yield* within(biome ? prototypeSteps(protoSet(biome.mix, true, biome.sprayK || 1)) : prototypeSteps(), 0.12, 0.85, 'Growing trees');
  yield { stage: 'Planting the forest', p: 0.85 };
  let trees, stand = null;
  if (biome) { stand = placeBiome(H, biome, P.protos); trees = stand.trees; }
  else trees = placeTrees(H, LY.populations[LY.populations.length - 1]);
  yield { stage: 'Mapping wear and moisture', p: 0.93 };
  const pops = biome ? [...new Set([0.25, 0.5, 0.75, 1].map((f) => Math.max(1, Math.round(trees.length * f))))] : LY.populations;
  const site = {
    height: H, rocks: [], isWater: () => false, isSolid: () => false, path: [[200, 200], [201, 201]], fire: null,
    moist: (x, z) => 0.15 * vnoise(x / 11, z / 11),
    wear: (x, z) => (1 - smooth(0.7, 1.9 + vnoise(x / 3, z / 3) * 0.8, pathDist(x, z))) + 0.12 * clearingK(x, z),
  };
  const env = buildSiteEnv(site);
  // bake origin for the prototypes: a quiet grass spot, so the environment maps give neutral wear and moisture
  const bakeO = [-36, H(-36, -36), -36];
  const population = biome ? trees.length : LY.populations.includes(opt.population) ? opt.population : opt.layout === 'forest' || wds ? 500 : vil ? 350 : 50;
  const V = wds ? WOODS.start : VILLAGE.start;
  return {
    name: 'battlefield', data: new Float32Array(b.d), count: b.count, env, height: H, hazeBase: -20, hour: 15.0,
    emph: bakeEmphasis([{ a: [-48, 2, 3], b: [48, 2, 3], r: 60, w: 0.6 }]),
    firePos: [0, -100, 0], presets: presetsOn(H, wds ? WOODS_PRESETS : vil ? VILLAGE_PRESETS : opt.layout === 'forest' ? FOREST_PRESETS : BF_PRESETS),
    slots: wds ? WOODS_SLOTS : vil ? VILLAGE_SLOTS : { BARK: 'oakBark', FOLIAGE: 'oakLeaves', GRASS: 'lawn' },
    player: vil ? { pos: [V.x, H(V.x, V.z), V.z], yaw: V.yaw } : opt.layout === 'forest' ? { pos: [FOREST_PRESETS.trail.x, H(FOREST_PRESETS.trail.x, 0), 0], yaw: Math.PI } : { pos: [6, H(6, 15), 15], yaw: 0.35 },
    shadow: { c: [0, 4, 0], ext: 52 },
    ...(wds ? { hour: 17.3, hazeBase: -14 } : vil ? { hour: 16.4, hazeBase: -14 } : {}), // warm late-afternoon sun over the village; a lower, golden one in the woods
    bf: { ...P, trees, population, populations: pops, layout: opt.layout || 'battlefield', H, understoryOn: opt.layout === 'forest' || !!vil, village: vil, walk: LY.walk ? LY.walk.map(([x, z]) => [x, H(x, z), z]) : null, hm: hmd, bakeO, imp: impostorLayout(P.protos), vimp: vimpLayout(P.protos),
      biome, stand, ly: LY, terrain: TERRAIN },
  };
}
// a tree stand for another terrain (the Terrain Lab): the same prototypes, placement, instancing and LOD as the Forest Walk,
// on a caller's surface. hm = { n, hm } on this module's grid (+-BF.half, BF.hmStep); site.ok(x, z) says where a tree may stand.
export function buildTreeStand(o) { return runSync(treeStandSteps(o)); }
export function treeStandSteps({ hm, site, biome: bo = {}, seed = 2024, bakeO }) {
  const biome = { ...BIOMES.mixed, ...bo, mix: { ...(bo.mix || BIOMES.mixed.mix) } };
  const ly = { paths: [], clearings: [], pathClear: 0, pathW: [0, 0], populations: [1], walk: null }, put = () => { LY = ly; TERRAIN = 'forest'; }; put();
  return keeping(treeStandGen(hm, site, biome, seed, bakeO), put);
}
function* treeStandGen(hm, site, biome, seed, bakeO) {
  const H = sampler(hm), P = yield* within(prototypeSteps(protoSet(biome.mix, false, biome.sprayK || 1)), 0, 0.9, 'Growing trees');
  yield { stage: 'Planting trees', p: 0.9 };
  const stand = placeBiome(H, biome, P.protos, seed, site), trees = stand.trees;
  return { ...P, trees, population: trees.length, populations: [...new Set([0.25, 0.5, 0.75, 1].map((f) => Math.max(1, Math.round(trees.length * f))))],
    layout: 'stand', H, understoryOn: false, walk: null, hm, bakeO: bakeO || [0, H(0, 0), 0], imp: impostorLayout(P.protos), vimp: vimpLayout(P.protos),
    biome, stand, ly: LY, terrain: TERRAIN };
}
// place a stand again (same prototypes) on a changed surface; at most cap trees (the renderer's instance buffers)
export function restandTrees(bf, hm, site, seed = 2024, cap = bf.trees.length) {
  LY = bf.ly; TERRAIN = bf.terrain; bf.hm = hm; bf.H = sampler(hm);
  const stand = placeBiome(bf.H, bf.biome, bf.protos, seed, site); bf.stand = stand; bf.trees = stand.trees.slice(0, cap);
  return bf.trees;
}
// understory (Forest Walk): ecology from the terrain and the trees of the current population; regenerated when either
// the population or an ecological control changes (a fraction of a second, never per frame)
export function understoryFor(bf, opt = {}) {
  LY = bf.ly || LAYOUTS[bf.layout]; TERRAIN = bf.terrain || 'forest';
  if (bf.biome) { const bl = (bf.biome.mix.broadleaf || 0) / Object.values(bf.biome.mix).reduce((a, x) => a + x, 0);
    opt = { ...opt, density: (opt.density ?? 1) * bf.biome.understory, conifer: true, famScale: { grass: 0.12 + 0.88 * bl, fern: 0.35 + 0.65 * bl, herb: 0.5 + 0.5 * bl } }; }
  const n = Math.min(bf.population, bf.trees.length);
  return generateUnderstory({ H: bf.H, half: BF.half, step: BF.hmStep, trees: bf.trees.slice(0, n), protos: bf.protos, pathDist, clearingK }, opt);
}
export { treeGround };
