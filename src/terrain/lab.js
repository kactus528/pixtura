// Terrain Lab: the volumetric terrain prototype as a Pixtura scene. Builds the prototype map, meshes its chunks into one vertex
// buffer (each chunk in its own slot, so an edit re-uploads only the chunks it re-meshed), walks the volume with ground and wall
// collision (desktop and VR), and offers a few edits (carve, fill, smooth, lock, regenerate a region) to show localized updates.
import { TerrainMap, CH } from './field.js';
import { meshChunk } from './mesh.js';
import { EnvLayers, ENV_LAYERS } from './env.js';
import { protoDoc, placePrototype } from './protomap.js';
import { generateHeight } from './generate.js';
import { noise2, fbm2, ridged2 } from './noise.js';
import { FLOATS, SLOT, Builder, buildSiteEnv, bakeEmphasis } from '../scene.js';
import { BF, treeStandSteps, restandTrees } from '../battlefield.js';
import { runSync, within } from '../loading.js';

const capV = (n) => Math.ceil(n * 1.15 + 32), capI = (n) => Math.ceil((n * 1.15 + 48) / 3) * 3; // headroom so most edits rewrite a chunk in place

class Arena { // first-fit allocator over a growing range; freed ranges are reused
  constructor(base) { this.base = base; this.end = base; this.free = []; }
  alloc(cap) { const i = this.free.findIndex((f) => f.cap >= cap); if (i >= 0) { const f = this.free[i]; this.free.splice(i, 1); return f; } const f = { first: this.end, cap }; this.end += cap; return f; }
  release(f) { this.free.push({ first: f.first, cap: f.cap }); }
}
// 3D Morton order of a chunk key: chunks near each other in space sit near each other in the buffers, so the visible
// set of a view collapses into few contiguous index ranges
const spread = (v) => { v &= 0x3ff; v = (v | (v << 16)) & 0x30000ff; v = (v | (v << 8)) & 0x300f00f; v = (v | (v << 4)) & 0x30c30c3; return (v | (v << 2)) & 0x9249249; };
const morton = (K) => { const [x, y, z] = K.split(',').map(Number); return spread(x) | (spread(y) << 1) | (spread(z) << 2); };
const byMorton = (list) => list.sort((a, b) => morton(a[0]) - morton(b[0]));
// chunk -> a vertex slot and an index slot; indices are written with the slot's base vertex added (WebGL2 has no base-vertex draw)
const frustum = (m) => { const r = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]], R0 = r(0), R1 = r(1), R2 = r(2), R3 = r(3);
  return [[1, R0], [-1, R0], [1, R1], [-1, R1], [1, R2], [-1, R2]].map(([k, q]) => [R3[0] + k * q[0], R3[1] + k * q[1], R3[2] + k * q[2], R3[3] + k * q[3]]); };
class ChunkBuffer {
  constructor(vbase, ibase) { this.slots = new Map(); this.V = new Arena(vbase); this.I = new Arena(ibase); this.bytes = 0; }
  layout(staticV, staticI, meshes) {
    for (const [K, m] of byMorton([...meshes])) if (m.idx.length) { const v = this.V.alloc(capV(m.verts)), i = this.I.alloc(capI(m.idx.length)); this.slots.set(K, { v, i, nv: m.verts, ni: m.idx.length, m }); }
    const data = new Float32Array(this.V.end * FLOATS), index = new Uint32Array(this.I.end);
    data.set(staticV, 0); index.set(staticI, 0);
    for (const s of this.slots.values()) { data.set(s.m.data, s.v.first * FLOATS); for (let k = 0; k < s.ni; k++) index[s.i.first + k] = s.m.idx[k] + s.v.first; }
    return { data, index };
  }
  write(R, s, m) {
    R.geomWrite(s.v.first, m.data);
    const g = new Uint32Array(Math.max(s.ni, m.idx.length)); for (let k = 0; k < m.idx.length; k++) g[k] = m.idx[k] + s.v.first; // the rest stays 0: degenerate
    R.idxWrite(s.i.first, g); this.bytes += m.data.byteLength + g.byteLength;
  }
  place(R, K, m) {
    let s = this.slots.get(K); const nv = m.verts, ni = m.idx.length;
    if (s && nv <= s.v.cap && ni <= s.i.cap) { this.write(R, s, m); s.nv = nv; s.ni = ni; s.m = m; if (!ni) { this.V.release(s.v); this.I.release(s.i); this.slots.delete(K); } return; }
    if (s) { R.idxWrite(s.i.first, new Uint32Array(s.ni)); this.bytes += s.ni * 4; this.V.release(s.v); this.I.release(s.i); this.slots.delete(K); }
    if (!ni) return;
    s = { v: this.V.alloc(capV(nv)), i: this.I.alloc(capI(ni)), nv: 0, ni: 0, m };
    R.geomReserve(this.V.end); R.idxReserve(this.I.end);
    this.write(R, s, m); s.nv = nv; s.ni = ni; this.slots.set(K, s);
  }
  // visible index ranges for these views: a chunk is drawn when its box meets either eye's frustum; neighbours in the buffer
  // merge into one range (the padding between them is degenerate triangles)
  cull(views, map) {
    const P = views.map((v) => frustum(v.vpm)), sz = CH * map.v, h = sz / 2 + map.v, list = this.cullList || (this.cullList = []);
    list.length = 0; if (this.I.base) list.push([0, this.I.base]);
    let tested = 0, kept = 0;
    for (const [K, sl] of this.slots) {
      if (!sl.ni) continue; tested++;
      if (!sl.c) { const [x, y, z] = K.split(',').map(Number); sl.c = [map.min[0] + (x + 0.5) * sz, map.min[1] + (y + 0.5) * sz, map.min[2] + (z + 0.5) * sz]; }
      let vis = false;
      for (const pl of P) { let inside = true; for (const [a, b, c, d] of pl) if (a * sl.c[0] + b * sl.c[1] + c * sl.c[2] + d < -h * (Math.abs(a) + Math.abs(b) + Math.abs(c))) { inside = false; break; } if (inside) { vis = true; break; } }
      if (vis) { list.push([sl.i.first, sl.ni]); kept++; }
    }
    list.sort((p, q) => p[0] - q[0]);
    const R = this.ranges || (this.ranges = { counts: new Int32Array(1024), offs: new Int32Array(1024), n: 0, total: 0 });
    if (R.counts.length < list.length) { R.counts = new Int32Array(list.length * 2); R.offs = new Int32Array(list.length * 2); }
    let n = 0, total = 0, f0 = -1, e0 = -1;
    for (const [f, c] of list) {
      if (f0 >= 0 && f <= e0 + 96) { e0 = Math.max(e0, f + c); continue; } // close enough: one range (the gap is padding or a small hidden chunk)
      if (f0 >= 0) { R.offs[n] = f0 * 4; R.counts[n] = e0 - f0; total += e0 - f0; n++; }
      f0 = f; e0 = f + c;
    }
    if (f0 >= 0) { R.offs[n] = f0 * 4; R.counts[n] = e0 - f0; total += e0 - f0; n++; }
    R.n = n; R.total = total; R.chunks = kept; R.of = tested; return R;
  }
  used() { let v = 0, i = 0; for (const s of this.slots.values()) { v += s.nv; i += s.ni; } return { v, i }; }
  waste() { const u = this.used(); return 1 - (u.i + this.I.base) / Math.max(1, this.I.end); }
  compact(R, staticV, staticI) { // re-lay every chunk end to end (after a big regeneration left holes, or new static geometry)
    const meshes = byMorton([...this.slots].map(([K, s]) => [K, s.m])); this.slots.clear(); this.V = new Arena(staticI.length); this.I = new Arena(staticI.length); this.sV = staticV; this.sI = staticI;
    const { data, index } = this.layout(staticV, staticI, meshes); R.geomReserve(this.V.end); R.idxReserve(this.I.end); R.geomWrite(0, data); R.idxWrite(0, index); this.bytes += data.byteLength + index.byteLength;
  }
}

// ---- trees: the Forest Walk's stand (prototypes, placement, instancing, LOD) on the volume's open ground
const TREE_PATH = [[24, 17], [12, 13], [0, 16], [-6, 8], [-12, 2]];
function topY(map, x, z) { const h = map.raycast([x, map.max[1] - 0.3, z], [0, -1, 0], map.max[1] - map.min[1]); return h ? h.p[1] : null; }
function segD(x, z, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); }
// may a tree stand at (x, z)? on the top surface only where it is the generated ground (not an arch top, a carved
// mouth or a cliff ledge), gentle, open to the sky, off the path and clearings, and clear of the built features
export function treeOk(map, x, z) {
  const y = topY(map, x, z); if (y == null) return false;
  if (Math.abs(y - map.heightAt(x, z)) > 0.8 || y < map.gen.waterY + 0.3) return false;
  if (map.grad(x, y + 0.05, z)[1] < 0.86) return false;
  for (const c of (map.doc.constraints && map.doc.constraints.paint) || []) if ((c.kind === 'clearing' || c.kind === 'road') && Math.hypot(x - c.p[0], z - c.p[1]) < c.r * 0.85) return false;
  for (const [ax, az, ar] of map.treeAvoid || []) if (Math.hypot(x - ax, z - az) < ar) return false; // viewpoints stay clear
  const TP = map.treePath || TREE_PATH; for (let i = 0; i < TP.length - 1; i++) if (segD(x, z, TP[i], TP[i + 1]) < 2.2) return false;
  for (const F of map.feats || []) { const k = F.src && F.src.op; if ((k === 'arch' || k === 'blob' || F.src.id === 'mouth') && x > F.min[0] - 3 && x < F.max[0] + 3 && z > F.min[2] - 3 && z < F.max[2] + 3) return false; }
  return true;
}
function treeHM(map) { // the top surface on the tree module's grid (root fitting and placement slopes)
  const n = Math.round(BF.half * 2 / BF.hmStep) + 1, hm = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -BF.half + i * BF.hmStep, z = -BF.half + j * BF.hmStep; hm[j * n + i] = topY(map, x, z) ?? map.heightAt(x, z); }
  return { n, hm };
}
export const TREE_BIOME = { mix: { broadleaf: 0.4, douglas: 0.25, spruce: 0.15, ponderosa: 0.2 }, density: 320, canopy: 0.42, age: 1, ageVar: 0.6, understory: 0 };
function* buildTrees(map, opt = {}) {
  const t0 = performance.now(), hm = treeHM(map);
  const bf = yield* treeStandSteps({ hm, site: { ok: (x, z) => treeOk(map, x, z), steepMax: 0.75 }, biome: { ...TREE_BIOME, ...(opt.biome || {}) }, seed: opt.seed ?? 2024, bakeO: [0, topY(map, 0, 16) ?? 3, 16] });
  bf.cap = bf.trees.length; standDone(bf);
  bf.ms = performance.now() - t0; return bf;
}
function standDone(bf) {
  for (const t of bf.trees) t.base = [...t.pos];
  const N = bf.trees.length; bf.populations = [...new Set([0, Math.round(N / 4), Math.round(N / 2), N])]; // 0 = no trees (left stick click steps through)
}
// after a whole-map regeneration: a new stand on the new ground (same prototypes, so nothing is rebuilt on the GPU)
export function restand(bf, map) {
  const t0 = performance.now(); restandTrees(bf, treeHM(map), { ok: (x, z) => treeOk(map, x, z), steepMax: 0.75 }, (map.doc.generator.seed | 0) * 7 + 2024, bf.cap);
  standDone(bf); bf.ms = performance.now() - t0; return bf.trees.length;
}
// after an edit: re-seat the trees inside the box on the new surface, hide the ones whose spot is no longer valid
export function regroundTrees(bf, map, min, max) {
  let moved = 0, hidden = 0;
  for (const t of bf.trees) {
    const [x, , z] = t.base; if (min && (x < min[0] || x > max[0] || z < min[2] || z > max[2])) continue;
    if (treeOk(map, x, z)) { const y = topY(map, x, z) - 0.04; if (t.pos[1] !== y) { t.pos[1] = y; moved++; } t.hidden = false; }
    else { if (!t.hidden) hidden++; t.hidden = true; t.pos[1] = -1e4; } // far below the world: culled, and outside the shadow map
  }
  return { moved, hidden };
}

// ---------------------------------------------------------------- backdrop: land beyond the map edge, out to the far plane
// A coarse height field (not volume: no caves out there) from the map's own generator, blended into the map's real edge
// heights over 30 m, rising into a ring of distant hills so the horizon has a skyline. Static geometry: always drawn, never
// edited; walking stops at the map edge. Its border row meets the map's real surface; one row 1 m inside drops 1.5 m under it.
export const BACKDROP = { reach: 360, seam: 30, tuck: 1.5 };
export function backdropMesh(b, map) {
  const R = BACKDROP.reach, E = map.max[0], g = map.doc.generator, P = g.params || {}, seed = g.seed | 0;
  if (map.min[0] !== -E || map.min[2] !== -E || map.max[2] !== E) return null; // the grid assumes a square map centred on the origin
  const st = 6, n = Math.round(2 * (R + 12) / st) + 1, x0 = -(R + 12);
  const G = generateHeight({ x0, z0: x0, step: st, nx: n, nz: n }, { ...P, seed, erosion: 0.15, water: 0 }, []).H; // coarse: little erosion
  const far = (x, z) => { const fx = Math.min(n - 1.001, Math.max(0, (x - x0) / st)), fz = Math.min(n - 1.001, Math.max(0, (z - x0) / st)), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    return (G[j * n + i] * (1 - u) + G[j * n + i + 1] * u) * (1 - v) + (G[(j + 1) * n + i] * (1 - u) + G[(j + 1) * n + i + 1] * u) * v; };
  const rim = ridged2(noise2(seed + 41), 4), roll = fbm2(noise2(seed + 43), 3);
  const sst = (a, c, x) => { const t = Math.min(1, Math.max(0, (x - a) / (c - a))); return t * t * (3 - 2 * t); };
  // the map's real top surface right at its border (the volume's zero level, so features are included), every 0.5 m
  const es = 0.5, en = Math.round(2 * E / es) + 1, rim4 = [0, 1, 2, 3].map(() => new Float32Array(en)); // sides: z = -E, z = +E, x = -E, x = +E
  for (let k = 0; k < en; k++) { const c = -E + k * es, cc = Math.max(-E + 0.05, Math.min(E - 0.05, c));
    [[cc, -E + 0.05], [cc, E - 0.05], [-E + 0.05, cc], [E - 0.05, cc]].forEach(([x, z], sd) => { rim4[sd][k] = map.ground(x, 60, z, 0, 90) ?? map.heightAt(x, z); }); }
  const rimAt = (sd, c) => { const f = Math.max(0, Math.min(en - 1.001, (c + E) / es)), k = f | 0, u = f - k; return rim4[sd][k] * (1 - u) + rim4[sd][k + 1] * u; };
  const edgeH = (qx, qz) => { // nearest border side(s); corners average the two
    const w = []; if (qz <= -E + 1e-6) w.push(rimAt(0, qx)); if (qz >= E - 1e-6) w.push(rimAt(1, qx)); if (qx <= -E + 1e-6) w.push(rimAt(2, qz)); if (qx >= E - 1e-6) w.push(rimAt(3, qz));
    return w.length ? w.reduce((a, v) => a + v, 0) / w.length : map.heightAt(qx, qz); };
  const H = (x, z) => {
    const qx = Math.max(-E, Math.min(E, x)), qz = Math.max(-E, Math.min(E, z)), d = Math.hypot(x - qx, z - qz), r = Math.hypot(x, z);
    const ax = Math.abs(x), az = Math.abs(z), inside = ax < E - 1e-6 && az < E - 1e-6;
    // the inner row (1 m inside the edge) hides under the map; the border row meets the map's surface exactly
    const edge = inside ? edgeH(ax >= az ? Math.sign(x) * E : x, az > ax ? Math.sign(z) * E : z) : edgeH(qx, qz), w = sst(0, BACKDROP.seam, d);
    const hills = far(x, z) + sst(90, 300, r) * (14 + 26 * (rim(x * 0.006, z * 0.006) * 0.5 + 0.5) + 8 * roll(x * 0.02, z * 0.02)); // distant ring of hills
    if (inside) { const top = map.ground(x, 60, z, 0, 90); return Math.min(edge, top ?? edge, map.heightAt(x, z)) - BACKDROP.tuck; }
    return edge + (hills - edge) * w;
  };
  map.backdropH = H; // (tests)
  // one grid with uneven spacing per axis (no T-junctions): 2 m across the map's edge band, widening to ~30 m far out
  const ax = []; for (let c = -E + 1; c <= E - 1 + 1e-6; c += 2) ax.push(c);
  const out = []; let c = E, sp = 2; while (c < R) { c = Math.min(R, c + sp); out.push(c); sp = Math.min(30, sp * 1.22); }
  const A = [...out.map((q) => -q).reverse(), -E, ...ax, E, ...out];
  const inner = E - 1;
  const nrm = (x, z, e) => { const nx = H(x - e, z) - H(x + e, z), nz = H(x, z - e) - H(x, z + e), l = Math.hypot(nx, 2 * e, nz); return [nx / l, 2 * e / l, nz / l]; };
  const N = A.length, Y = new Float32Array(N * N), NR = new Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = A[i], z = A[j]; if (Math.abs(x) < inner - 1e-6 && Math.abs(z) < inner - 1e-6) continue;
    Y[j * N + i] = H(x, z); NR[j * N + i] = nrm(x, z, Math.max(1, Math.max(Math.abs(x), Math.abs(z)) * 0.02));
  }
  let tris = 0;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    if (A[i] >= -inner - 1e-6 && A[i + 1] <= inner + 1e-6 && A[j] >= -inner - 1e-6 && A[j + 1] <= inner + 1e-6) continue; // under the map
    const k = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    for (const q of [0, 3, 2, 0, 2, 1]) { const [a, c2] = k[q], x = A[a], z = A[c2], o = c2 * N + a;
      b.v([x, Y[o], z], NR[o], [1, 0, 0], [0, 0, -1], [x, -z], [499, 499], [999, 999], SLOT.TERRAIN, 1, 0.5); }
    tris += 2;
  }
  return { tris, axis: N };
}
// static geometry (never culled or edited): a water plane at the generated water level, and the backdrop
function staticGeom(map, withBackdrop = true) {
  const b = new Builder(), wy = Math.max(map.gen.waterY, map.hmin - 1);
  if (map.gen.waterY > map.hmin) b.quad([map.min[0], wy, map.max[2]], [map.max[0] - map.min[0], 0, 0], [0, 0, -(map.max[2] - map.min[2])], SLOT.WATER, { noEdge: true }); // (the prototype map has none: wide water shades too dark in this path)
  const backdrop = withBackdrop ? backdropMesh(b, map) : null;
  return { sV: new Float32Array(b.d), sI: Uint32Array.from({ length: b.count }, (_, k) => k), backdrop };
}
export function buildTerrainScene(opt = {}) { return runSync(terrainSteps(opt)); }
// the build in steps for the loading bar (yields { stage, p }); weights from measured stage times
export function* terrainSteps(opt = {}) {
  const t0 = performance.now();
  const seed = opt.seed ?? (+new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('tseed') || 7);
  yield { stage: 'Planning the map', p: 0 };
  const { doc, presets: guess } = opt.doc ? { doc: opt.doc, presets: opt.presets } : placePrototype(protoDoc(seed));
  const map = new TerrainMap(doc);
  yield* within(map.updateSteps(), 0.02, 0.2, 'Shaping rock, caves and tunnels');
  const t1 = performance.now(), meshes = new Map(); let tris = 0, mi = 0; const mn = map.dirtyM.size;
  for (const K of map.dirtyM) { if (mi++ % 8 === 0) yield { stage: 'Building the surface', p: 0.2 + 0.12 * mi / mn };
    const [x, y, z] = K.split(',').map(Number), m = meshChunk(map, x, y, z); meshes.set(K, m); tris += m.tris; }
  map.dirtyM.clear();
  yield { stage: 'Mapping light and moisture', p: 0.32 };
  const t2 = performance.now();
  yield { stage: 'Raising the distant hills', p: 0.32 };
  const wy = Math.max(map.gen.waterY, map.hmin - 1), { sV, sI, backdrop } = staticGeom(map, opt.backdrop !== false);
  const buf = new ChunkBuffer(sI.length, sI.length), { data, index } = buf.layout(sV, sI, meshes); buf.sV = sV; buf.sI = sI; buf.backdropOn = opt.backdrop !== false;
  // presets: put the camera on the real floor (outdoors from above, underground from the guessed spot)
  const presets = {};
  for (const [k, p] of Object.entries(guess || {})) {
    let g = null; const [x, y, z] = p.pos;
    if (k === 'over') { presets[k] = { ...p }; continue; }
    if (k === 'chamber' || k === 'tunnel') g = map.ground(x, y - 1.2, z, 0.6, 4); else g = map.ground(x, 40, z, 0, 60);
    presets[k] = { ...p, pos: [x, (g ?? y - 1.7) + 1.7, z] };
  }
  const env = buildSiteEnv({
    height: (x, z) => map.heightAt(x, z), rocks: [], isWater: (x, z, h) => h < wy, isSolid: () => false,
    path: opt.path || [[24, 17], [12, 13], [0, 16], [-6, 8], [-12, 2]], moist: () => 0.05,
  });
  for (let k = 2; k < env.A.length; k += 4) env.A[k] = Math.min(env.A[k], 64); // open water: the shader darkens with distance from shore (made for a moat); keep a lake blue
  // moisture from the terrain's own data layers (drainage, water distance, shade); the site bake assumes a map with water in it
  const layers = new EnvLayers(map), EN = Math.sqrt(env.A.length / 4), ec = (map.max[0] - map.min[0]) / EN;
  for (let j = 0; j < EN; j++) for (let i = 0; i < EN; i++) env.A[(j * EN + i) * 4] = Math.round(Math.min(1, layers.sample('moisture', map.min[0] + (i + 0.5) * ec, 0, map.min[2] + (j + 0.5) * ec) * 0.8 * (opt.moist ?? 1) + 0.1 * (opt.moist ?? 1)) * 255); // opt.moist: a dry map (the ravine) scales it down
  const f = Object.fromEntries((doc.features || []).map((q) => [q.id, q]));
  const emph = bakeEmphasis([f.arch && { a: f.arch.a, b: f.arch.b, r: 7, w: 0.8 }, f.mouth && { a: f.mouth.path[0], b: f.mouth.path[1], r: 5, w: 0.7 }].filter(Boolean).map((e) => ({ ...e, a: [e.a[0], Math.max(1, e.a[1]), e.a[2]], b: [e.b[0], Math.max(1, e.b[1]), e.b[2]] })));
  const st = presets.start || { pos: [0, 10, 0], yaw: 0 };
  map.treeAvoid = Object.entries(presets).map(([k, q]) => [q.pos[0], q.pos[2], k === 'over' ? 9 : 4]); if (opt.path) map.treePath = opt.path;
  const bf = opt.trees === false ? null : yield* within(buildTrees(map, opt), 0.36, 1, 'Growing trees');
  if (bf && opt.stage) bf.stage = opt.stage; // an Arcade Campaign stage on a volume map (src/zombie/campaign.js)
  const T = { map, buf, layers, tris, build: { evalMs: t1 - t0, meshMs: t2 - t1, totalMs: performance.now() - t0, chunks: meshes.size, backdrop } };
  return {
    name: opt.name || 'terrain', data, index, icount: buf.I.end, count: buf.V.end, env, emph, height: (x, z) => T.map.heightAt(x, z), hazeBase: opt.hazeBase ?? 1.2, hour: opt.hour ?? 15.2, roofBare: true, noDirect: true,
    cull: (views) => T.buf.cull(views, T.map),
    presets, slots: { ...(bf ? { BARK: 'oakBark', FOLIAGE: 'oakLeaves' } : {}), ...(opt.slots || {}) }, bf: bf || undefined, player: { pos: [st.pos[0], st.pos[1] - 1.7, st.pos[2]], yaw: st.yaw }, terrain: T,
  };
}

// ---------------------------------------------------------------- runtime (panel, editing, walking)
export function initTerrainLab(o) {
  const { root, R, S, cam, player, keys, scene, open, inVR } = o;
  const L = { active: false, walk: true, brush: 2.2, feet: null, vy: 0, undo: [], redo: [], last: null, view: 'enclosure', vrPrev: null };
  const T = () => (scene() && scene().terrain) || null;
  const $ = (id) => root.querySelector('#' + id);
  root.innerHTML = `
    <h3>Terrain Lab <small>(volumetric prototype)</small></h3>
    <p class="note">One sparse signed-distance volume in 8 m chunks, meshed with surface nets. Caves, arches, overhangs and crossing tunnels are ordinary geometry: walk through them. Edits re-evaluate and re-upload only the chunks they touch. See TERRAIN.md.</p>
    <div class="row"><button class="btn" id="tlOpen" type="button">Open Terrain Lab</button></div>
    <label class="chk"><input type="checkbox" id="tlWalk" checked>Walk: ground and wall collision (T)</label>
    <label class="chk"><input type="checkbox" id="tlCull" checked>Draw only chunks in view (culling)</label>
    <div class="row"><label>Trees <input type="range" id="tlTrees" min="0" max="100" step="5" value="100"></label> <span id="tlTreesV"></span></div>
    <h4>Edit at the crosshair</h4>
    <div class="ctl"><label for="tlBrush">Brush radius <span id="tlBrushV"></span></label><input type="range" id="tlBrush" min="0.8" max="6" step="0.1" value="2.2"></div>
    <div class="row"><button class="btn" id="tlCarve" type="button">Carve (X)</button> <button class="btn" id="tlFill" type="button">Fill (V)</button> <button class="btn" id="tlSmooth" type="button">Smooth (B)</button></div>
    <div class="row"><button class="btn" id="tlUndo" type="button">Undo (Ctrl+Z)</button> <button class="btn" id="tlRedo" type="button">Redo (Ctrl+Y)</button></div>
    <div class="row"><button class="btn" id="tlLock" type="button">Lock 10 m around aim</button> <button class="btn" id="tlUnlock" type="button">Clear locks</button></div>
    <h4>Generate</h4>
    <div class="ctl"><label for="tlSeed">Seed</label><input type="number" id="tlSeed" value="7" style="width:6em"></div>
    <div class="ctl"><label for="tlMount">Mountains <span id="tlMountV"></span></label><input type="range" id="tlMount" min="0" max="1" step="0.05" value="0.4"></div>
    <div class="ctl"><label for="tlRug">Ruggedness <span id="tlRugV"></span></label><input type="range" id="tlRug" min="0" max="1" step="0.05" value="0.55"></div>
    <div class="ctl"><label for="tlEro">Erosion <span id="tlEroV"></span></label><input type="range" id="tlEro" min="0" max="1" step="0.05" value="0.45"></div>
    <div class="row"><button class="btn" id="tlRegen" type="button">Regenerate map</button> <button class="btn" id="tlRegion" type="button">Regenerate 20 m around aim</button></div>
    <div class="row"><button class="btn" id="tlSave" type="button">Save map</button> <label class="btn" style="cursor:pointer">Load map<input type="file" id="tlLoad" accept=".json,application/json" hidden></label></div>
    <h4>Data layers</h4>
    <div class="ctl"><label for="tlView">Show</label><select id="tlView">${Object.keys(ENV_LAYERS).map((k) => `<option value="${k}"${k === 'enclosure' ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
    <canvas id="tlCanvas" width="192" height="192" style="width:192px;height:192px;image-rendering:pixelated;border:1px solid #3a3546;border-radius:4px"></canvas>
    <p class="note" id="tlViewNote"></p>
    <pre id="tlStats" class="note" style="white-space:pre-wrap"></pre>`;
  const setV = (id, v) => { const e = $(id + 'V'); if (e) e.textContent = v; };
  for (const id of ['tlMount', 'tlRug', 'tlEro']) { setV(id, $(id).value); $(id).addEventListener('input', () => setV(id, $(id).value)); }
  setV('tlBrush', L.brush + ' m'); $('tlBrush').addEventListener('input', () => { L.brush = +$('tlBrush').value; setV('tlBrush', L.brush + ' m'); });
  $('tlOpen').addEventListener('click', () => (o.load ? o.load() : open())); // with the loading bar
  $('tlWalk').addEventListener('change', () => setWalk($('tlWalk').checked));
  $('tlCull').addEventListener('change', () => { S.terrainCull = $('tlCull').checked; });
  $('tlTrees').addEventListener('input', () => { const bf = scene() && scene().bf; if (!bf) return; const n = Math.round(bf.trees.length * $('tlTrees').value / 100); o.setPopulation ? o.setPopulation(n) : R.bfSetPopulation(n); $('tlTreesV').textContent = `${n} of ${bf.trees.length}`; });
  $('tlCarve').addEventListener('click', () => edit('carve'));
  $('tlFill').addEventListener('click', () => edit('fill'));
  $('tlSmooth').addEventListener('click', () => edit('smooth'));
  $('tlUndo').addEventListener('click', () => undo());
  $('tlRedo').addEventListener('click', () => redo());
  $('tlLock').addEventListener('click', () => lockAim());
  $('tlUnlock').addEventListener('click', () => { const t = T(); if (!t) return; t.map.locks.length = 0; say('locks cleared'); stats(); });
  $('tlRegen').addEventListener('click', () => regen(false));
  $('tlRegion').addEventListener('click', () => regen(true));
  $('tlSave').addEventListener('click', () => save());
  $('tlLoad').addEventListener('change', (e) => load(e.target.files[0]));
  $('tlView').addEventListener('change', () => { L.view = $('tlView').value; drawLayer(); });

  function say(m) { L.msg = m; stats(); }
  function setWalk(on) { L.walk = on; $('tlWalk').checked = on; if (on) L.feet = null; }
  function aim() { // desktop: camera ray through the screen centre
    const t = T(); if (!t) return null;
    const cp = Math.cos(cam.pitch), d = [-Math.sin(cam.yaw) * cp, Math.sin(cam.pitch), -Math.cos(cam.yaw) * cp];
    const h = t.map.raycast(cam.pos, d, 80); return h ? { ...h, d } : null;
  }
  // bring the GPU up to date with the field: evaluate dirty chunks, re-mesh, re-upload only those slots
  function sync(label, restatic = false) { // restatic: the map's edge changed, so the backdrop is rebuilt (with a full re-layout)
    const t = T(); if (!t) return;
    t.edits = (t.edits || 0) + 1; // the arcade's floor layer is rebuilt from the edited map (src/zombie/lab.js volFloor)
    const m = t.map, e0 = performance.now(), ev = m.stats.evalMs, u = m.update(), e1 = performance.now();
    const keysM = [...m.dirtyM]; m.dirtyM.clear(); const done = [];
    for (const K of keysM) { const [x, y, z] = K.split(',').map(Number); done.push([K, meshChunk(m, x, y, z)]); }
    const e2 = performance.now(); t.buf.bytes = 0;
    for (const [K, mm] of done) t.buf.place(R, K, mm);
    let compacted = t.buf.waste() > 0.35 && t.buf.slots.size > 8;
    if (restatic) { const g = staticGeom(m, t.buf.backdropOn !== false); t.build.backdrop = g.backdrop; t.buf.compact(R, g.sV, g.sI); compacted = true; }
    else if (compacted) t.buf.compact(R, t.buf.sV, t.buf.sI);
    R.geomCount(t.buf.V.end); R.idxCount(t.buf.I.end); const e3 = performance.now();
    const bf = scene() && scene().bf; let tr = null;
    if (bf && keysM.length) { // trees over the re-meshed chunks follow the new surface (before the shadow map is redrawn)
      const s0 = CH * m.v, mn = [Infinity, 0, Infinity], mx = [-Infinity, 0, -Infinity];
      for (const K of keysM) { const [x, , z] = K.split(',').map(Number); mn[0] = Math.min(mn[0], m.min[0] + x * s0 - 1); mn[2] = Math.min(mn[2], m.min[2] + z * s0 - 1); mx[0] = Math.max(mx[0], m.min[0] + (x + 1) * s0 + 1); mx[2] = Math.max(mx[2], m.min[2] + (z + 1) * s0 + 1); }
      tr = regroundTrees(bf, m, mn, mx); R.bfAllKey = null; R.bfUploaded = null;
    }
    R.geomChanged(); const e4 = performance.now();
    t.tris = t.buf.used().i / 3;
    L.last = { label, trees: tr, evaluated: u.evaluated, remeshed: keysM.length, evalMs: e1 - e0, meshMs: e2 - e1, uploadMs: e3 - e2, skyMs: e4 - e3, uploadKB: t.buf.bytes / 1024, compacted, totalMs: e4 - e0 };
    stats();
    return L.last;
  }
  function edit(kind, at) {
    const t = T(); if (!t) return null; const h = at || aim(); if (!h) { say('aim at the ground first'); return null; }
    if (t.map.locked(h.p)) { say('that spot is locked'); return null; }
    const r = L.brush, m = t.map, d = h.d || [0, -1, 0];
    if (kind === 'carve' || kind === 'fill') {
      const s = kind === 'carve' ? 0.35 : -0.35, c = [h.p[0] + d[0] * r * s, h.p[1] + d[1] * r * s, h.p[2] + d[2] * r * s];
      const f = { id: 'e' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), op: 'blob', mode: kind === 'carve' ? 'sub' : 'add', c: c.map((v) => +v.toFixed(3)), r, seed: (Math.random() * 1e6) | 0 };
      m.addFeature(f); push({ undo: () => m.removeFeature(f), redo: () => m.addFeature(f) });
    } else if (kind === 'smooth') {
      const p = h.p, v = m.v, before = snapSculpt(m, p, r + 1);
      m.sculptBox(p.map((q) => q - r - v), p.map((q) => q + r + v), (x, y, z, dd) => {
        const w = 1 - Math.hypot(x - p[0], y - p[1], z - p[2]) / r; if (w <= 0 || Math.abs(dd) > 1.5) return undefined;
        const avg = (m.d(x + v, y, z) + m.d(x - v, y, z) + m.d(x, y + v, z) + m.d(x, y - v, z) + m.d(x, y, z + v) + m.d(x, y, z - v)) / 6;
        return dd + (avg - dd) * 0.8 * w;
      });
      const after = snapSculpt(m, p, r + 1); push({ undo: () => restoreSculpt(m, before), redo: () => restoreSculpt(m, after) });
    }
    return sync(kind);
  }
  // ---- strokes (the builder in the headset): a tool held down over several frames is one undo step
  // dig / fill: a rock blob at the aim (as Carve / Fill), at most one every 0.3 s and only after the aim moved a little
  // raise / lower / smooth / flatten: the sculpt layer under a soft round brush, scaled by the frame time (at most +-2 m in all)
  const TOOLS = ['dig', 'fill', 'raise', 'lower', 'smooth', 'flatten'];
  function stroke(phase, kind, h, dt = 1 / 72) {
    const t = T(); if (!t) return null; const m = t.map;
    if (phase === 'begin') { L.stroke = { kind, feats: [], snap: new Map(), y0: h ? h.p[1] : 0, lastP: null, lastT: -9, t: 0, n: 0 }; return L.stroke; }
    const S0 = L.stroke; if (!S0) return null;
    if (phase === 'end') {
      L.stroke = null; if (!S0.n) return null;
      const feats = S0.feats, before = S0.snap, after = new Map(); for (const K of before.keys()) { const a = m.sculpt.get(K); after.set(K, a ? a.slice() : null); }
      push({ undo: () => { for (const f of feats) m.removeFeature(f); restoreSculpt(m, before); }, redo: () => { for (const f of feats) m.addFeature(f); restoreSculpt(m, after); } });
      return S0;
    }
    S0.t += dt; if (!h || m.locked(h.p)) return null;
    const r = L.brush, p = h.p, d = h.d || [0, -1, 0], v = m.v;
    if (kind === 'dig' || kind === 'fill') {
      if (S0.t - S0.lastT < 0.3 || (S0.lastP && Math.hypot(p[0] - S0.lastP[0], p[1] - S0.lastP[1], p[2] - S0.lastP[2]) < r * 0.25 && S0.t - S0.lastT < 0.6)) return null;
      const s = kind === 'dig' ? 0.35 : -0.35, c = [p[0] + d[0] * r * s, p[1] + d[1] * r * s, p[2] + d[2] * r * s];
      const f = { id: 'b' + Date.now().toString(36) + Math.floor(Math.random() * 1e4), op: 'blob', mode: kind === 'dig' ? 'sub' : 'add', c: c.map((q) => +q.toFixed(3)), r, seed: (Math.random() * 1e6) | 0 };
      m.addFeature(f); S0.feats.push(f); S0.lastT = S0.t; S0.lastP = p.slice(); S0.n++;
      return sync(kind);
    }
    if (S0.t - S0.lastT < 0.12) return null; // the sculpt tools: about 8 applications a second, each with the time since the last
    const k = Math.min(0.25, S0.t - S0.lastT); S0.lastT = S0.t;
    for (const [K, a] of snapSculpt(m, p, r + 1)) if (!S0.snap.has(K)) S0.snap.set(K, a);
    const w = (x, y, z) => { const q = 1 - Math.hypot(x - p[0], y - p[1], z - p[2]) / r; return q > 0 ? q * q * (3 - 2 * q) : 0; };
    const fn = kind === 'raise' ? (x, y, z, dd) => { const q = w(x, y, z); return q ? dd - 2.2 * k * q : undefined; }
      : kind === 'lower' ? (x, y, z, dd) => { const q = w(x, y, z); return q ? dd + 2.2 * k * q : undefined; }
      : kind === 'flatten' ? (x, y, z, dd) => { const q = w(x, y, z); if (!q || Math.abs(dd) > 1.6) return undefined; return dd + (Math.max(-2, Math.min(2, y - S0.y0)) - dd) * Math.min(1, 4 * k) * q; }
      : (x, y, z, dd) => { const q = w(x, y, z); if (!q || Math.abs(dd) > 1.5) return undefined;
        const avg = (m.d(x + v, y, z) + m.d(x - v, y, z) + m.d(x, y + v, z) + m.d(x, y - v, z) + m.d(x, y, z + v) + m.d(x, y, z - v)) / 6; return dd + (avg - dd) * Math.min(1, 5 * k) * q; };
    m.sculptBox(p.map((q) => q - r - v), p.map((q) => q + r + v), fn); S0.n++;
    return sync(kind);
  }
  function push(e) { L.undo.push(e); if (L.undo.length > 200) L.undo.shift(); L.redo.length = 0; }
  function undo() { const e = L.undo.pop(); if (!e) { say('nothing to undo'); return; } e.undo(); L.redo.push(e); sync('undo'); }
  function redo() { const e = L.redo.pop(); if (!e) { say('nothing to redo'); return; } e.redo(); L.undo.push(e); sync('redo'); }
  function lockAim() { const t = T(); const h = aim(); if (!t || !h) { say('aim at the ground first'); return; } const p = h.p; t.map.locks.push({ min: [p[0] - 5, p[1] - 5, p[2] - 5], max: [p[0] + 5, p[1] + 5, p[2] + 5] }); say(`locked a 10 m box (${t.map.locks.length} lock${t.map.locks.length > 1 ? 's' : ''})`); }
  function regen(region) {
    const t = T(); if (!t) return null; const m = t.map, g = m.doc.generator;
    const params = { mountains: +$('tlMount').value, ruggedness: +$('tlRug').value, erosion: +$('tlEro').value }, seed = +$('tlSeed').value | 0;
    if (region) { const h = aim(); if (!h) { say('aim at the ground first'); return null; } const p = h.p; m.regenerate({ min: [p[0] - 10, 0, p[2] - 10], max: [p[0] + 10, 0, p[2] + 10], margin: 6, seed, params }); }
    else { g.seed = seed; Object.assign(g.params, params); g.patches = []; m.regenerate(); }
    const r = sync(region ? 'regenerate region' : 'regenerate map', !region); t.layers = null; drawLayer();
    const bf = scene().bf;
    if (bf && !region) { const frac = bf.population / Math.max(1, bf.trees.length), n = restand(bf, m), pop = Math.round(n * Math.min(1, frac));
      R.bfAllKey = null; R.bfUploaded = null; if (o.setPopulation) o.setPopulation(pop); else R.bfSetPopulation(pop); if (r) r.trees = { placed: n, ms: +bf.ms.toFixed(0) }; }
    for (const [k, q] of Object.entries(scene().presets || {})) { if (k === 'over' || k === 'chamber' || k === 'tunnel') continue; const g0 = m.ground(q.pos[0], 40, q.pos[2], 0, 60); if (g0 != null) q.pos[1] = g0 + 1.7; } // outdoor spots stay on the new ground
    return r;
  }
  function save() {
    const t = T(); if (!t) return; const js = JSON.stringify(t.map.toJSON());
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([js], { type: 'application/json' })); a.download = 'pixtura-map.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    say(`saved ${(js.length / 1024).toFixed(1)} KB`);
  }
  async function load(file) {
    if (!file) return; const t = T(); if (!t) return;
    try { const doc = JSON.parse(await file.text()); if (doc.format !== 'pixtura.map') throw new Error('not a pixtura.map file'); const av = t.map.treeAvoid; t.map = new TerrainMap(doc); t.map.treeAvoid = av; L.undo.length = 0; L.redo.length = 0; sync('load', true); const bf = scene().bf; if (bf) { const n = restand(bf, t.map); R.bfAllKey = null; R.bfUploaded = null; if (o.setPopulation) o.setPopulation(n); else R.bfSetPopulation(n); } t.layers = null; drawLayer(); }
    catch (e) { say('load failed: ' + e.message); }
  }
  // ---- layer preview (top-down) through the common env interface
  function drawLayer() {
    const t = T(), cv = $('tlCanvas'); if (!t || !cv || root.hidden) return;
    if (!t.layers) t.layers = new EnvLayers(t.map);
    const E = t.layers, ctx = cv.getContext('2d'), N = 192, img = ctx.createImageData(N, N), M = t.map;
    let lo = Infinity, hi = -Infinity; const vals = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = M.min[0] + (i + 0.5) * (M.max[0] - M.min[0]) / N, z = M.min[2] + (j + 0.5) * (M.max[2] - M.min[2]) / N;
      let v;
      if (L.view === 'enclosure') { // cover over the walkable floor nearest the generated surface (caves show through)
        v = 0; for (let y = M.hmin - 1; y < M.heightAt(x, z) + 1; y += 1.5) { if (M.d(x, y, z) > 0.3 && M.d(x, y - 0.6, z) < 0) { v = Math.max(v, M.d(x, y + 2.5, z) < 0.5 ? 1 : 0); } }
      } else v = E.sample(L.view, x, 0, z);
      vals[j * N + i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    for (let k = 0; k < N * N; k++) { const q = (vals[k] - lo) / (hi - lo || 1), c = ramp(q); img.data[k * 4] = c[0]; img.data[k * 4 + 1] = c[1]; img.data[k * 4 + 2] = c[2]; img.data[k * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const p = L.feet || cam.pos; ctx.fillStyle = '#fff'; ctx.fillRect(((p[0] - M.min[0]) / (M.max[0] - M.min[0])) * N - 2, ((p[2] - M.min[2]) / (M.max[2] - M.min[2])) * N - 2, 4, 4);
    $('tlViewNote').textContent = `${ENV_LAYERS[L.view]} (${lo.toFixed(2)} … ${hi.toFixed(2)})${L.view === 'enclosure' ? ' — covered floor (caves, arch) in bright' : ''}`;
  }
  function stats() {
    const t = T(), el = $('tlStats'); if (!el) return;
    if (!t) { el.textContent = 'Open the Terrain Lab to see the volume.'; return; }
    const m = t.map, mem = m.memory(), b = t.build, l = L.last;
    el.textContent = [
      `world ${m.max[0] - m.min[0]}×${m.max[1] - m.min[1]}×${m.max[2] - m.min[2]} m, voxel ${m.v} m, ${m.nc.join('×')} chunks of ${CH}³`,
      `chunks: ${mem.dense} stored, ${mem.uniform} solid/empty (1 value each), ${(mem.bytes / 1024).toFixed(0)} KB of samples`,
      R.drawRanges ? `culling: ${R.drawRanges.chunks} of ${R.drawRanges.of} chunks in view, ${Math.round(R.drawRanges.total / 3).toLocaleString()} triangles in ${R.drawRanges.n} ranges` : 'culling off: every chunk drawn',
      `mesh: ${Math.round(t.tris).toLocaleString()} triangles, ${t.buf.used().v.toLocaleString()} shared vertices in ${t.buf.slots.size} chunk slots; GPU ${((t.buf.V.end * FLOATS * 4 + t.buf.I.end * 4) / 1048576).toFixed(1)} MB`,
      `first build: ${b.evalMs.toFixed(0)} ms field + ${b.meshMs.toFixed(0)} ms meshing (this machine, not the Quest)`,
      scene().bf ? `trees: ${scene().bf.trees.filter((q) => !q.hidden).length} standing (${scene().bf.protos.length} prototypes, placed in ${scene().bf.ms.toFixed(0)} ms)${l && l.trees ? `; last edit moved ${l.trees.moved}, hid ${l.trees.hidden}` : ''}` : '',
      `features ${m.doc.features.length}, locks ${m.locks.length}, sculpt chunks ${m.sculpt.size}, generator patches ${(m.doc.generator.patches || []).length}`,
      l ? `last ${l.label}: ${l.evaluated} chunks evaluated, ${l.remeshed} re-meshed, ${l.uploadKB.toFixed(0)} KB uploaded; ${l.evalMs.toFixed(1)} + ${l.meshMs.toFixed(1)} + ${l.uploadMs.toFixed(1)} ms (+ ${l.skyMs.toFixed(1)} ms sky/shadow)` : 'no edits yet: aim at the ground and press X',
      L.msg ? '· ' + L.msg : '',
    ].filter(Boolean).join('\n');
  }
  // ---- walking: the floor under you and push-out from walls, queried from the same field as the mesh
  function walkStep(feet, mx, mz, dt, jump) {
    const m = T().map, nx = feet[0] + mx, nz = feet[2] + mz;
    let g = m.ground(nx, feet[1], nz, 0.6, 30), ok = g !== null && g <= feet[1] + 0.6;
    if (ok && m.d(nx, Math.max(g, feet[1]) + 1.62, nz) < 0.12) ok = false; // no headroom
    if (ok && g > feet[1] + 0.02 && m.grad(nx, g + 0.05, nz)[1] < 0.55) ok = false; // too steep to climb (walls, tunnel sides)
    if (ok) { feet[0] = nx; feet[2] = nz; } else g = m.ground(feet[0], feet[1], feet[2], 0.6, 30);
    if (jump && L.vy === 0 && g !== null && feet[1] - g < 0.05) L.vy = 4.2;
    if (L.vy > 0 || g === null || g < feet[1] - 0.4) { // airborne
      L.vy -= 9.8 * dt; feet[1] += L.vy * dt;
      if (L.vy > 0 && m.d(feet[0], feet[1] + 1.75, feet[2]) < 0.1) L.vy = 0;
      if (g !== null && feet[1] <= g) { feet[1] = g; L.vy = 0; }
    } else { feet[1] = g; L.vy = 0; }
    m.collide(feet, 0.3, 1.7);
    const bf = scene().bf; // tree trunks: a soft circle per trunk
    if (bf) for (const t of bf.trees) { if (t.hidden || t.log) continue; const dx = feet[0] - t.pos[0], dz = feet[2] - t.pos[2], rr = 0.3 + 0.28 * t.scale, d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-8 && feet[1] > t.pos[1] - 1 && feet[1] < t.pos[1] + 6) { const d = Math.sqrt(d2); feet[0] = t.pos[0] + dx / d * rr; feet[2] = t.pos[2] + dz / d * rr; } }
    if (feet[1] < m.min[1] + 1) { const p = scene().presets.start; feet[0] = p.pos[0]; feet[1] = p.pos[1] - 1.7; feet[2] = p.pos[2]; L.vy = 0; }
  }
  function deskStep(dt, stepDesktop) {
    if (!L.walk) { stepDesktop(dt); L.feet = null; return; }
    const m = T().map;
    if (!L.feet) { const g = m.ground(cam.pos[0], cam.pos[1] - 1.0, cam.pos[2], 0.9, 60); L.feet = [cam.pos[0], g ?? cam.pos[1] - 1.7, cam.pos[2]]; L.vy = 0; }
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const sp = S.speed * 0.8 * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2 : 1) * dt, c = Math.cos(cam.yaw), sn = Math.sin(cam.yaw);
    let mx = -sn * f + c * s, mz = -c * f - sn * s; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    walkStep(L.feet, mx * sp, mz * sp, dt, keys.has('Space'));
    cam.pos[0] = L.feet[0]; cam.pos[1] = L.feet[1] + 1.7; cam.pos[2] = L.feet[2];
  }
  function xrStep(dt) { // after the stick locomotion moved player.pos: follow the floor, refuse walls (no turning, no automatic motion)
    if (!L.walk || !T()) { L.vrPrev = null; return; }
    const p = player.pos, prev = L.vrPrev || [...p], mx = p[0] - prev[0], mz = p[2] - prev[2];
    const feet = [prev[0], prev[1], prev[2]]; walkStep(feet, mx, mz, dt, false);
    p[0] = feet[0]; p[1] = feet[1]; p[2] = feet[2]; L.vrPrev = [...p];
  }
  addEventListener('keydown', (e) => {
    if (!L.active || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) return;
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); if (e.code === 'KeyY' || e.shiftKey) redo(); else undo(); return; }
    if (e.code === 'KeyX') edit('carve'); else if (e.code === 'KeyV') edit('fill'); else if (e.code === 'KeyB') edit('smooth'); else if (e.code === 'KeyT') setWalk(!L.walk);
  });
  setInterval(() => { if (L.active && !root.hidden) drawLayer(); }, 1500);
  return {
    get active() { return L.active; },
    enter() { L.active = true; L.feet = null; L.vrPrev = null; L.undo.length = 0; L.redo.length = 0; L.last = null; L.msg = ''; const t = T(); if (t) t.layers = null; stats(); drawLayer(); },
    leave() { L.active = false; L.feet = null; },
    deskStep, xrStep, edit, undo, redo, regen, sync, aim, setWalk, stats, drawLayer, stroke, TOOLS, map: () => (T() ? T().map : null),
    lock: (min, max) => T().map.locks.push({ min, max }), state: L, walkTest: (feet, mx, mz) => walkStep(feet, mx, mz, 1 / 72, false),
    hudLines: () => { const r = R.drawRanges; return inVR() ? [`Terrain Lab · ${L.walk ? 'walking' : 'flying'}${r ? ` · chunks ${r.chunks}/${r.of} in ${r.n} ranges` : ' · no culling'}`] : []; },
  };
}

function snapSculpt(m, p, r) { // copies of the sculpt chunks a brush at p (radius r) can touch, for undo
  const out = new Map(), s = CH * m.v;
  for (let cz = Math.floor((p[2] - r - m.min[2]) / s); cz <= Math.floor((p[2] + r - m.min[2]) / s); cz++)
    for (let cy = Math.floor((p[1] - r - m.min[1]) / s); cy <= Math.floor((p[1] + r - m.min[1]) / s); cy++)
      for (let cx = Math.floor((p[0] - r - m.min[0]) / s); cx <= Math.floor((p[0] + r - m.min[0]) / s); cx++) { const K = m.key(cx, cy, cz), a = m.sculpt.get(K); out.set(K, a ? a.slice() : null); }
  return out;
}
function restoreSculpt(m, snap) { for (const [K, a] of snap) { if (a) m.sculpt.set(K, a.slice()); else m.sculpt.delete(K); m.dirtyS.add(K); } }
function ramp(q) { // dark violet -> teal -> pale yellow
  const s = [[22, 16, 40], [40, 70, 120], [40, 150, 140], [170, 210, 110], [250, 245, 190]], f = Math.min(0.9999, Math.max(0, q)) * (s.length - 1), i = Math.floor(f), t = f - i;
  return [0, 1, 2].map((k) => s[i][k] + (s[i + 1][k] - s[i][k]) * t);
}
