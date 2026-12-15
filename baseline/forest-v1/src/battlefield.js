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
};
let LY = LAYOUTS.battlefield;
export function pathDist(x, z) { let d = 1e9; for (const P of LY.paths) for (let i = 0; i < P.length - 1; i++) d = Math.min(d, segDist(x, z, P[i], P[i + 1])); return d; }
function clearingK(x, z) { let k = 0; for (const c of LY.clearings) k = Math.max(k, 1 - smooth(c.r * 0.7, c.r + 3, Math.hypot(x - c.c[0], z - c.c[1]))); return k; }
function rawHeight(x, z) {
  let h = 1.3 + 3.4 * vnoise(x / 23 + 5.3, z / 23 + 1.7) + 1.3 * vnoise(x / 9.5 + 2.1, z / 9.5 + 8.4) + 0.25 * vnoise(x / 3.3, z / 3.3);
  h += 3.2 * Math.exp(-((x + 30) ** 2 + (z - 26) ** 2) / 260) + 2.4 * Math.exp(-((x - 34) ** 2 + (z + 6) ** 2) / 180); // two hills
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
function buildPrototypes() {
  const protos = [], allCards = [], barkData = [], barkAtlas = [];
  const rects = [];
  for (let v = 0; v < BF_PROTOS.length; v++) {
    const p = BF_PROTOS[v], sk = growSkeleton(p, [0, 0, 0]), g0 = sk.g0;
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
    const brRect = probe.surf.map((s) => { const R = { w: Math.ceil((Math.floor(s.umax * BF.barkTpm) + 2) / BF.align) * BF.align, h: Math.ceil((Math.floor(s.vmax * BF.barkTpm) + 2) / BF.align) * BF.align }; rects.push(R); return R; });
    // tiers: keep branch levels <= tier limit (roots and trunk always), fewer sides further away
    const tiers = BF.tiers.map(([, lev, sidesK, frac, ring], ti) => {
      const b = new Builder(); b.surf = [];
      const kept = [];
      sk.branches.forEach((br, i) => {
        if (br.level > lev || (ti === BF.tiers.length - 1 && br.root)) return; // the far tier drops the surface roots too
        barkMesh(b, ring > 1 ? thinRings(br, ring) : br, SLOT.BARK, sidesK); kept.push(i);
      });
      const first = barkData.length / FLOATS, d = b.d;
      for (let k = 0; k < d.length; k += FLOATS) d[k + 1] -= g0;
      for (let k = 0; k < d.length; k++) barkData.push(d[k]);
      const atl = new Array(b.count);
      b.surf.forEach((s, si) => { for (let q = s.start; q < s.end; q++) atl[q] = brRect[kept[si]]; });
      for (const a of atl) barkAtlas.push(a);
      return { first, count: b.count, cards: Math.max(1, Math.round(nC * frac)), leafScale: 1 / Math.sqrt(Math.max(frac, 1e-3)) };
    });
    let top = 0, rad = 0; for (const br of sk.branches) for (const q of br.pts) { top = Math.max(top, q[1] - g0); rad = Math.max(rad, Math.hypot(q[0], q[2])); }
    const folL = buildFoliage(allCards.slice(cardStart * 16), cardStart, nC, p.leafSize, p.seed);
    protos.push({ params: p, cardStart, cards: nC, tiers, height: top + p.leafSize, radius: rad + p.leafSize * 2 + 0.5, fol: folL });
  }
  const foliage = foliageTables(protos);
  // shared atlas: leaf cells first (cell = global card index), then all branch rectangles shelf-packed
  const nCards = allCards.length / 16, leafRows = Math.ceil(nCards / BF.leafCols), y0 = Math.ceil(leafRows * 16 / BF.align) * BF.align;
  let x = 0, y = y0, rowH = 0, ok = true, used = nCards * 256;
  for (const R of rects.slice().sort((a, c) => c.h - a.h)) {
    if (x + R.w > BF.atlasW) { x = 0; y += rowH; rowH = 0; }
    R.x = x; R.y = y; x += R.w; rowH = Math.max(rowH, R.h); used += R.w * R.h;
    if (y + R.h > BF.atlasH) ok = false;
  }
  const atlasVert = new Float32Array(barkAtlas.length * 4);
  barkAtlas.forEach((R, i) => atlasVert.set([R.x, R.y, R.w, R.h], i * 4));
  // card texture: 4 texels (16 floats) per card, 1024 cards per row
  const cardRows = Math.ceil(nCards / 1024), cardTex = new Float32Array(4096 * cardRows * 4);
  cardTex.set(allCards);
  return { protos, foliage, barkData: new Float32Array(barkData), barkVerts: barkData.length / FLOATS, atlasVert, cardTex, cardRows, nCards, atlas: { w: BF.atlasW, h: BF.atlasH, ok, used, top: y + rowH, leafCols: BF.leafCols } };
}

// ---------------------------------------------------------------- placements: an ordered list, so every population is a prefix
function placeTrees(H, n = 500) {
  const r = rng(2024), out = [], minD = LY.minD;
  const ok = (x, z) => Math.abs(x) < BF.half - 3 && Math.abs(z) < BF.half - 3 && pathDist(x, z) > LY.pathClear && clearingK(x, z) < 0.05
    && Math.abs(H(x + 1, z) - H(x - 1, z)) < 0.55 && Math.abs(H(x, z + 1) - H(x, z - 1)) < 0.55
    && out.every((t) => Math.hypot(t.pos[0] - x, t.pos[2] - z) > minD);
  const add = (x, z) => {
    const variant = Math.floor(r() * BF_PROTOS.length);
    out.push({ pos: [x, H(x, z) - 0.04, z], variant, scale: 0.82 + r() * 0.4, turn: (r() * 2 - 1) * BF.turn, mirror: r() < 0.5 ? 1 : 0, tint: r() * 2 - 1 });
  };
  if (LY.first) add(...LY.first); // the first tree stands at the edge of the main clearing, in view of the start position
  for (let tries = 0; out.length < n && tries < 120000; tries++) { const x = (r() * 2 - 1) * BF.half, z = (r() * 2 - 1) * BF.half; if (ok(x, z)) add(x, z); }
  return out;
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
const presetsOn = (H, PR = BF_PRESETS) => Object.fromEntries(Object.entries(PR).map(([k, p]) => [k, { pos: [p.x, H(p.x, p.z) + p.up, p.z], yaw: p.yaw, pitch: p.pitch }]));
// impostor cells: one square per (prototype, direction), side 2 * rho (the bounding sphere around the crown centre),
// a multiple of 4 texels at the base level so the two coarser levels stay aligned; one row of 16 azimuths per elevation
function impostorLayout(protos) {
  const I = BF.imp, cells = []; let y = 0, w = 0;
  for (const pr of protos) {
    const cy = pr.height * 0.5, rho = Math.hypot(pr.radius, cy) * 1.03, n = Math.ceil(2 * rho * I.tpm / 4) * 4;
    cells.push({ x: 0, y, n, cy, rho: n / I.tpm / 2 }); y += n * I.els.length; w = Math.max(w, n * I.dirs);
  }
  return { w: Math.ceil(w / 4) * 4, h: Math.ceil(y / 4) * 4, cells };
}
export function buildBattlefieldScene(opt = {}) {
  LY = LAYOUTS[opt.layout || 'battlefield'];
  const hmd = buildHeightmap(), H = sampler(hmd);
  const b = new Builder();
  buildGroundMesh(b, H);
  const P = buildPrototypes();
  const trees = placeTrees(H, LY.populations[LY.populations.length - 1]);
  const site = {
    height: H, rocks: [], isWater: () => false, isSolid: () => false, path: [[200, 200], [201, 201]], fire: null,
    moist: (x, z) => 0.15 * vnoise(x / 11, z / 11),
    wear: (x, z) => (1 - smooth(0.7, 1.9 + vnoise(x / 3, z / 3) * 0.8, pathDist(x, z))) + 0.12 * clearingK(x, z),
  };
  const env = buildSiteEnv(site);
  // bake origin for the prototypes: a quiet grass spot, so the environment maps give neutral wear and moisture
  const bakeO = [-36, H(-36, -36), -36];
  const population = LY.populations.includes(opt.population) ? opt.population : opt.layout === 'forest' ? 500 : 50;
  return {
    name: 'battlefield', data: new Float32Array(b.d), count: b.count, env, height: H, hazeBase: -20, hour: 15.0,
    emph: bakeEmphasis([{ a: [-48, 2, 3], b: [48, 2, 3], r: 60, w: 0.6 }]),
    firePos: [0, -100, 0], presets: presetsOn(H, opt.layout === 'forest' ? FOREST_PRESETS : BF_PRESETS), slots: { BARK: 'oakBark', FOLIAGE: 'oakLeaves', GRASS: 'lawn' },
    player: opt.layout === 'forest' ? { pos: [FOREST_PRESETS.trail.x, H(FOREST_PRESETS.trail.x, 0), 0], yaw: Math.PI } : { pos: [6, H(6, 15), 15], yaw: 0.35 },
    shadow: { c: [0, 4, 0], ext: 52 },
    bf: { ...P, trees, population, populations: LY.populations, layout: opt.layout || 'battlefield', walk: LY.walk ? LY.walk.map(([x, z]) => [x, H(x, z), z]) : null, hm: hmd, bakeO, imp: impostorLayout(P.protos) },
  };
}
export { treeGround };
