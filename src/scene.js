// Procedural medieval castle scene + environmental maps.
// Every vertex carries the surface frame (N,T,B) and a surface UV in METRES so the
// pixel-art layer can anchor details to the surface instead of to the screen.
import { v3, rng, vnoise, clamp, smooth } from './math.js';

// Material slots: a scene element points at a slot; a slot is bound to an artistic material.
export const SLOT = {
  SKY: 0, WALL: 1, TOWER: 2, STAIRS: 3, ROCK: 4, GRASS: 5, DIRT: 6, SAND: 7, TIMBER: 8, GATE: 9,
  BARK: 10, FOLIAGE: 11, IRON: 12, BRONZE: 13, GOLD: 14, WATER: 15, ROOF: 16, FIRE: 17, TERRAIN: 18, STEEL: 19, CLIFF: 20, PLINTH: 21, FRIEZE: 22, SPARE: 23,
};
export const SLOT_NAMES = ['Sky', 'Curtain walls', 'Towers', 'Stairs & arch trim', 'Exposed rock', 'Grass', 'Dirt & paths',
  'Shore sand', 'Timber (bridge, crates)', 'Gate & doors', 'Tree bark', 'Foliage', 'Wrought iron', 'Bronze', 'Gold',
  'Water', 'Roof shingles', 'Fire', 'Terrain (auto)', 'Steel', 'Cliffs (terrain rock)', 'Plinth / footing', 'String-course frieze', 'Spare'];
export const NSLOT = 24;
export const FLOATS = 21; // pos3 n3 t3 b3 uv2 face4 slot ao seed

export const WATER_Y = 0.0;
// Authored importance masks for the compositional grammar: capsules from a to b with a radius.
export const EMPHASIS = [
  { name: 'Gate entrance', a: [0, 3.5, 11.5], b: [0, 3.5, 9], r: 6.5, w: 1 },
  { name: 'Staircase', a: [-11.2, 2, 4.5], b: [-11.2, 7.5, -3], r: 2.8, w: 0.9 },
  { name: 'Ramparts', a: [-14, 8, -9.5], b: [14, 8, -9.5], r: 1.8, w: 0.6 },
  { name: 'Gatehouse battlements', a: [-4.2, 10, 12.2], b: [4.2, 10, 12.2], r: 2.2, w: 0.8 },
  { name: 'Tower door', a: [10.3, 2.8, -6.3], b: [10.3, 2.8, -6.3], r: 3.2, w: 0.9 },
  { name: 'Tower crown', a: [13.5, 15.5, -9.5], b: [13.5, 17.5, -9.5], r: 6, w: 0.7 },
  { name: 'Bridge & brazier', a: [-5.2, 2.5, 13.3], b: [0, 1.5, 20], r: 4, w: 0.7 },
];
export const PLATEAU = 1.5;
export const WORLD = 48; // half extent

export function terrainHeight(x, z) {
  let h = 1.2 + 2.6 * vnoise(x / 17 + 3.1, z / 17 + 7.7) + 0.9 * vnoise(x / 6.5, z / 6.5) - 0.9;
  // northern ridge -> steep slopes -> exposed rock
  if (z < -18) h += Math.pow((-z - 18) * 0.42, 1.35) * (0.7 + 0.6 * vnoise(x / 9, z / 9));
  // plateau for the castle
  const w = smooth(0, 1, Math.max(Math.abs(x) - 17, Math.abs(z) - 12.5) / 6);
  h = PLATEAU + (h - PLATEAU) * w;
  // stream south of the castle
  const zs = 18.5 + 2.2 * Math.sin(x / 9);
  const d = Math.abs(z - zs);
  h = -1.3 + (h + 1.3) * smooth(1.2, 5.0, d);
  return h;
}
export const streamZ = (x) => 18.5 + 2.2 * Math.sin(x / 9);

// STRUCTURAL COORDINATES generated with the geometry: on vertical faces, u runs continuously around an
// authored footprint loop (rectangle centre c, half extents w, d), so stones, courses and ornament wrap
// around architectural corners instead of restarting on every face. One seam per loop, placed at the
// north-west corner (hidden by a tower on the castle).
function loopU(q, T, faceC, loops) {
  let best = null, bd = 1e9;
  for (const L of loops) {
    const dx = faceC[0] - L.c[0], dz = faceC[2] - L.c[1];
    const d = Math.min(Math.abs(Math.abs(dx) - L.w), Math.abs(Math.abs(dz) - L.d));
    if (d < bd) { bd = d; best = L; }
  }
  const L = best, dx = faceC[0] - L.c[0], dz = faceC[2] - L.c[1];
  const x = q[0] - L.c[0], z = q[2] - L.c[1], w = L.w, d = L.d;
  let sv, tan;
  if (Math.abs(dx) / w > Math.abs(dz) / d) {
    if (dx > 0) { sv = 2 * w + (z + d); tan = [0, 0, 1]; } else { sv = 4 * w + 2 * d + (d - z); tan = [0, 0, -1]; }
  } else if (dz < 0) { sv = x + w; tan = [1, 0, 0]; } else { sv = 2 * w + 2 * d + (w - x); tan = [-1, 0, 0]; }
  return v3.dot(T, tan) >= 0 ? sv : -sv;
}
export const rectLoop = (x0, z0, x1, z1) => ({ c: [(x0 + x1) / 2, (z0 + z1) / 2], w: (x1 - x0) / 2, d: (z1 - z0) / 2 });

export class Builder {
  constructor() { this.d = []; this.r = rng(1234); }
  get count() { return this.d.length / FLOATS; }
  v(p, n, t, b, uv, fuv, fsz, slot, ao, seed) {
    this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], t[2], b[0], b[1], b[2],
      uv[0], uv[1], fuv[0], fuv[1], fsz[0], fsz[1], slot, ao, seed);
  }
  // planar quad: corner p, edge du (along T), edge dv (along B). UV = world projection.
  quad(p, du, dv, slot, o = {}) {
    const lu = v3.len(du), lv = v3.len(dv);
    let T = v3.norm(du), B = v3.norm(dv), N = v3.norm(v3.cross(du, dv));
    const seed = o.seed ?? 0.5, ao = o.ao || [1, 1, 1, 1];
    const pts = [p, v3.add(p, du), v3.add(v3.add(p, du), dv), v3.add(p, dv)];
    const fu = [[0, 0], [lu, 0], [lu, lv], [0, lv]];
    let uvs = pts.map((q) => [v3.dot(q, T), v3.dot(q, B)]);
    if (o.u0 !== undefined && !o.rot90) { // polyline loop: caller supplies the running perimeter coordinate
      uvs = pts.map((q, i) => [o.u0 + fu[i][0], v3.dot(q, B)]);
    } else if (o.loops && !o.rot90 && Math.abs(N[1]) < 0.3) {
      const fc = v3.scale(v3.add(pts[0], pts[2]), 0.5);
      uvs = pts.map((q) => [loopU(q, T, fc, o.loops), v3.dot(q, B)]);
    }
    let fsz = [o.noEdge ? 999 : lu, o.noEdge ? 999 : lv];
    let fuv = o.noEdge ? fu.map(() => [499, 499]) : fu;
    if (o.rot90) { // grain/pattern runs along B instead of T
      const T2 = B, B2 = v3.scale(T, -1);
      uvs = pts.map((q) => [v3.dot(q, T2), v3.dot(q, B2)]);
      fuv = o.noEdge ? fuv : fu.map(([a, b]) => [b, lu - a]);
      fsz = o.noEdge ? fsz : [lv, lu];
      T = T2; B = B2;
    }
    const idx = [0, 1, 2, 0, 2, 3];
    for (const i of idx) this.v(pts[i], o.n ? o.n[i] : N, T, B, uvs[i], fuv[i], fsz, slot, ao[i], seed);
  }
  box(min, max, slot, o = {}) {
    const [x0, y0, z0] = min, [x1, y1, z1] = max, sx = x1 - x0, sy = y1 - y0, sz = z1 - z0;
    const f = o.faces || 'tbnsew';
    const s = o.seed ?? this.r();
    const loops = o.loop === 'self' ? [rectLoop(x0, z0, x1, z1)] : o.loops;
    const q = (p, du, dv, ao) => this.quad(p, du, dv, slot, { seed: s, rot90: o.rot90, ao, noEdge: o.noEdge, loops });
    const aoB = o.aoBottom ?? 1, side = [aoB, aoB, 1, 1];
    if (f.includes('n')) q([x1, y0, z0], [-sx, 0, 0], [0, sy, 0], side); // -z face
    if (f.includes('s')) q([x0, y0, z1], [sx, 0, 0], [0, sy, 0], side); // +z face
    if (f.includes('e')) q([x1, y0, z1], [0, 0, -sz], [0, sy, 0], side); // +x
    if (f.includes('w')) q([x0, y0, z0], [0, 0, sz], [0, sy, 0], side); // -x
    if (f.includes('t')) q([x0, y1, z1], [sx, 0, 0], [0, 0, -sz]); // top
    if (f.includes('b')) q([x0, y0, z0], [sx, 0, 0], [0, 0, sz]); // bottom
  }
  // transform the vertices added since `start`
  xform(start, fnP, fnV) {
    const d = this.d;
    for (let i = start * FLOATS; i < d.length; i += FLOATS) {
      const p = fnP([d[i], d[i + 1], d[i + 2]]);
      d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2];
      for (const o of [3, 6, 9]) { const q = fnV([d[i + o], d[i + o + 1], d[i + o + 2]]); d[i + o] = q[0]; d[i + o + 1] = q[1]; d[i + o + 2] = q[2]; }
    }
  }
  rotY(start, ang, pivot) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const rv = (v) => [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
    this.xform(start, (p) => v3.add(rv(v3.sub(p, pivot)), pivot), rv);
  }
  cylinder(c, r, y0, y1, segs, slot, o = {}) {
    const h = y1 - y0, seed = o.seed ?? this.r(), sgn = o.inward ? -1 : 1;
    const circ = 2 * Math.PI * r;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const P = (a, y) => [c[0] + Math.cos(a) * r, y, c[2] + Math.sin(a) * r];
      const Nn = (a) => [Math.cos(a) * sgn, 0, Math.sin(a) * sgn];
      const Tt = (a) => v3.scale([-Math.sin(a), 0, Math.cos(a)], -sgn);
      const U = (a) => -sgn * a * r;
      const fx = 499;
      const verts = [[a0, y0], [a1, y0], [a1, y1], [a0, y0], [a1, y1], [a0, y1]];
      for (const [a, y] of verts) {
        const hu = o.vertGrain;
        const T = hu ? [0, 1, 0] : Tt(a), B = hu ? v3.scale(Tt(a), -1) : [0, 1, 0];
        const uv = hu ? [y, -U(a)] : [U(a), y];
        const fuv = hu ? [y - y0, fx] : [fx, y - y0];
        const fsz = hu ? [h, 999] : [999, h];
        this.v(P(a, y), Nn(a), T, B, uv, fuv, fsz, slot, 1, seed);
      }
    }
    if (o.capTop) this.disc(c, r, y1, segs, slot, seed, 1);
    if (o.capBottom) this.disc(c, r, y0, segs, slot, seed, -1);
    void circ;
  }
  disc(c, r, y, segs, slot, seed, up) {
    const N = [0, up, 0], T = [1, 0, 0], B = [0, 0, -up];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2 * up, a1 = ((i + 1) / segs) * Math.PI * 2 * up;
      const ps = [[c[0], y, c[2]], [c[0] + Math.cos(a1) * r, y, c[2] - Math.sin(a1) * r], [c[0] + Math.cos(a0) * r, y, c[2] - Math.sin(a0) * r]];
      for (const p of ps) {
        const rr = Math.hypot(p[0] - c[0], p[2] - c[2]);
        this.v(p, N, T, B, [v3.dot(p, T), v3.dot(p, B)], [r - rr, 499], [999, 999], slot, 1, seed);
      }
    }
  }
  // faceted cone (roof): each facet planar, shingle rows horizontal
  cone(c, r, y0, h, segs, slot, seed = 0.5) {
    const apex = [c[0], y0 + h, c[2]];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const p0 = [c[0] + Math.cos(a0) * r, y0, c[2] + Math.sin(a0) * r];
      const p1 = [c[0] + Math.cos(a1) * r, y0, c[2] + Math.sin(a1) * r];
      const T = v3.norm(v3.sub(p0, p1));
      const mid = v3.lerp(p0, p1, 0.5);
      const B = v3.norm(v3.sub(apex, mid));
      const N = v3.norm(v3.cross(T, B));
      const slant = v3.len(v3.sub(apex, mid));
      for (const p of [p1, p0, apex]) {
        const fv = v3.dot(v3.sub(p, mid), B);
        this.v(p, N, T, B, [v3.dot(p, T), v3.dot(p, B)], [499, fv], [999, slant], slot, 1, seed);
      }
    }
  }
  // displaced icosphere (rocks / foliage blobs); flat per-face UV frames
  blob(c, rad, slot, o = {}) {
    const t = (1 + Math.sqrt(5)) / 2;
    let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3.norm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < (o.subdiv ?? 1); s++) {
      const nf = [], cache = new Map();
      const mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (!cache.has(k)) { cache.set(k, verts.length); verts.push(v3.norm(v3.lerp(verts[a], verts[b], 0.5))); } return cache.get(k); };
      for (const [a, b, cc] of faces) { const ab = mid(a, b), bc = mid(b, cc), ca = mid(cc, a); nf.push([a, ab, ca], [b, bc, ab], [cc, ca, bc], [ab, bc, ca]); }
      faces = nf;
    }
    const r = rng(o.seedInt ?? 7), sc = o.scale || [1, 1, 1], jit = o.jitter ?? 0.25;
    const disp = verts.map((v) => 1 + (r() - 0.5) * 2 * jit);
    const P = verts.map((v, i) => [c[0] + v[0] * rad * sc[0] * disp[i], c[1] + v[1] * rad * sc[1] * disp[i], c[2] + v[2] * rad * sc[2] * disp[i]]);
    // smooth normals for foliage, flat for rocks
    const vn = verts.map(() => [0, 0, 0]);
    for (const [a, b, cc] of faces) { const n = v3.cross(v3.sub(P[b], P[a]), v3.sub(P[cc], P[a])); for (const i of [a, b, cc]) vn[i] = v3.add(vn[i], n); }
    const seed = o.seed ?? r();
    for (const [a, b, cc] of faces) {
      const fn = v3.norm(v3.cross(v3.sub(P[b], P[a]), v3.sub(P[cc], P[a])));
      if (o.cullBelow !== undefined && (P[a][1] + P[b][1] + P[cc][1]) / 3 < o.cullBelow) continue;
      // tangent frame: T horizontal-ish on face
      let T = v3.cross([0, 1, 0], fn); if (v3.len(T) < 0.2) T = [1, 0, 0]; T = v3.norm(T);
      const B = v3.norm(v3.cross(fn, T));
      // wrapUV: cylindrical structural coordinates around the blob, so fractures and beds continue
      // across facets (one seam at the back); otherwise flat per-face projection
      let ang = null;
      if (o.wrapUV) {
        ang = [a, b, cc].map((i) => Math.atan2(P[i][2] - c[2], P[i][0] - c[0]));
        if (Math.max(...ang) - Math.min(...ang) > Math.PI) ang = ang.map((x) => (x < 0 ? x + 2 * Math.PI : x));
      }
      const R = rad * (sc[0] + sc[2]) * 0.5;
      [a, b, cc].forEach((i, k) => {
        const n = o.smooth ? v3.norm(vn[i]) : fn;
        const uv = ang ? [-ang[k] * R, P[i][1]] : [v3.dot(P[i], T), v3.dot(P[i], B)];
        this.v(P[i], n, T, B, uv, [499, 499], [999, 999], slot, 1, seed);
      });
    }
  }
}

function buildTerrain(b) {
  const N = 96, S = WORLD * 2 / N;
  const H = (x, z) => terrainHeight(x, z);
  const nrm = (x, z) => v3.norm([H(x - 0.5, z) - H(x + 0.5, z), 1, H(x, z - 0.5) - H(x, z + 0.5)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -WORLD + i * S, z0 = -WORLD + j * S, x1 = x0 + S, z1 = z0 + S;
    const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, H(x, z), z]);
    const ns = p.map((q) => nrm(q[0], q[2]));
    const T = [1, 0, 0], B = [0, 0, -1];
    for (const k of [0, 3, 2, 0, 2, 1]) b.v(p[k], ns[k], T, B, [p[k][0], -p[k][2]], [499, 499], [999, 999], SLOT.TERRAIN, 1, 0.5);
  }
}

export function crenellate(b, x0, z0, x1, z1, yTop, outward, slot) {
  // parapet along the outer edge of a straight wall segment with merlons
  const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L;
  const n = Math.floor(L / 2);
  for (let i = 0; i < n; i++) {
    const s0 = i * (L / n), m0 = s0 + 0.15, m1 = s0 + (L / n) * 0.55;
    const ax = x0 + dx * m0, az = z0 + dz * m0, bx = x0 + dx * m1, bz = z0 + dz * m1;
    const ox = outward[0] * 0.55, oz = outward[2] * 0.55;
    const mnx = Math.min(ax, bx, ax - ox, bx - ox), mxx = Math.max(ax, bx, ax - ox, bx - ox);
    const mnz = Math.min(az, bz, az - oz, bz - oz), mxz = Math.max(az, bz, az - oz, bz - oz);
    b.box([mnx, yTop, mnz], [mxx, yTop + 1.0, mxz], slot, { faces: 'tnsew', seed: 0.3 + i * 0.01, loop: 'self' });
  }
}

function buildCastle(b) {
  const W = 14, D = 10, T = 2, base = 0.4, top = PLATEAU + 6;
  // curtain walls (south wall split for the gatehouse)
  const wl = [rectLoop(-W, -D, W, D), rectLoop(-W + T, -D + T, W - T, D - T)]; // outer + courtyard footprints
  b.box([-W, base, -D], [W, top, -D + T], SLOT.WALL, { faces: 'tnsew', loops: wl }); // north
  b.box([-W, base, -D + T], [-W + T, top, D - T], SLOT.WALL, { faces: 'tew', loops: wl }); // west
  b.box([W - T, base, -D + T], [W, top, D - T], SLOT.WALL, { faces: 'tew', loops: wl }); // east
  b.box([-W, base, D - T], [-4, top, D], SLOT.WALL, { faces: 'tnsw', loops: wl }); // south-west
  b.box([4, base, D - T], [W, top, D], SLOT.WALL, { faces: 'tnse', loops: wl }); // south-east
  // parapets with merlons on outer edges
  crenellate(b, -W + 0.55, -D, W - 0.55, -D, top, [0, 0, -1], SLOT.WALL);
  crenellate(b, -W, -D + 2, -W, D - 0.6, top, [-1, 0, 0], SLOT.WALL);
  crenellate(b, W, -D + 2, W, D - 0.6, top, [1, 0, 0], SLOT.WALL);
  crenellate(b, -W + 1, D, -4.6, D, top, [0, 0, 1], SLOT.WALL);
  crenellate(b, 4.6, D, W - 1, D, top, [0, 0, 1], SLOT.WALL);

  // battered plinth (polygonal masonry) and string-course frieze (carved ornament) on outer faces
  const pl = PLATEAU + 1.3, fr0 = top - 0.6, fr1 = top - 0.25;
  let plL = rectLoop(-W - 0.3, -D - 0.3, W + 0.3, D + 0.3), frL = rectLoop(-W - 0.12, -D - 0.12, W + 0.12, D + 0.12);
  b.box([-W - 0.3, base, -D - 0.3], [W + 0.3, pl, -D], SLOT.PLINTH, { faces: 'tnew', loops: [plL] });
  b.box([-W - 0.3, base, -D], [-W, pl, D + 0.3], SLOT.PLINTH, { faces: 'tw', loops: [plL] });
  b.box([W, base, -D], [W + 0.3, pl, D + 0.3], SLOT.PLINTH, { faces: 'te', loops: [plL] });
  b.box([-W, base, D], [-4.2, pl, D + 0.3], SLOT.PLINTH, { faces: 'ts', loops: [plL] });
  b.box([4.2, base, D], [W, pl, D + 0.3], SLOT.PLINTH, { faces: 'ts', loops: [plL] });
  b.box([-W - 0.12, fr0, -D - 0.12], [W + 0.12, fr1, -D], SLOT.FRIEZE, { faces: 'tbnew', loops: [frL] });
  b.box([-W - 0.12, fr0, -D], [-W, fr1, D + 0.12], SLOT.FRIEZE, { faces: 'tbw', loops: [frL] });
  b.box([W, fr0, -D], [W + 0.12, fr1, D + 0.12], SLOT.FRIEZE, { faces: 'tbe', loops: [frL] });
  b.box([-W, fr0, D], [-4.2, fr1, D + 0.12], SLOT.FRIEZE, { faces: 'tbs', loops: [frL] });
  b.box([4.2, fr0, D], [W, fr1, D + 0.12], SLOT.FRIEZE, { faces: 'tbs', loops: [frL] });
  // gatehouse with arched passage (x in [-2,2], spring line 4.6, radius 2)
  const gx0 = -4.2, gx1 = 4.2, gz0 = D - 2.6, gz1 = D + 2.2, gTop = top + 2.0, spring = PLATEAU + 2.6, R = 2;
  const gl0 = [rectLoop(gx0, gz0, gx1, gz1), rectLoop(-R, gz0, R, gz1)]; // gatehouse block + passage
  b.box([gx0, base, gz0], [-R, gTop, gz1], SLOT.TOWER, { faces: 'tnswe', loops: gl0 });
  b.box([R, base, gz0], [gx1, gTop, gz1], SLOT.TOWER, { faces: 'tnswe', loops: gl0 });
  b.box([-R, spring + R, gz0], [R, gTop, gz1], SLOT.TOWER, { faces: 't' });
  // arch faces (front and back) + intrados
  const segs = 10;
  for (const [z, sgn] of [[gz1, 1], [gz0, -1]]) {
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * (i / segs), a1 = Math.PI * ((i + 1) / segs);
      const x0 = Math.cos(a0) * R, x1 = Math.cos(a1) * R, y0 = spring + Math.sin(a0) * R, y1 = spring + Math.sin(a1) * R;
      const yt = gTop;
      // quad from arc up to top: (x0,y0)->(x1,y1)->(x1,yt)->(x0,yt); world-planar UVs
      const P = [[x0, y0, z], [x1, y1, z], [x1, yt, z], [x0, yt, z]];
      const Tv = [sgn > 0 ? 1 : -1, 0, 0], Bv = [0, 1, 0], Nn = [0, 0, sgn];
      const ord = sgn > 0 ? [1, 0, 3, 1, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const k of ord) b.v(P[k], Nn, Tv, Bv, [v3.dot(P[k], Tv), P[k][1]], [499, P[k][1] - spring], [999, yt - spring], SLOT.TOWER, 1, 0.4);
      // keystone/voussoir trim ring: carved stone
      const P2 = [[x0, y0, z + 0.02 * sgn], [x1, y1, z + 0.02 * sgn], [x1 * 1.22, spring + Math.sin(a1) * R * 1.22, z + 0.02 * sgn], [x0 * 1.22, spring + Math.sin(a0) * R * 1.22, z + 0.02 * sgn]];
      for (const k of ord) b.v(P2[k], Nn, Tv, Bv, [v3.dot(P2[k], Tv), P2[k][1]], [k === 0 || k === 3 ? 0 : 0.5, k < 2 ? 0 : 0.44], [0.5, 0.44], SLOT.STAIRS, 1, 0.6 + i * 0.03);
      // intrados strip
      const Q = [[x0, y0, gz0], [x1, y1, gz0], [x1, y1, gz1], [x0, y0, gz1]];
      if (sgn > 0) {
        const Ni = v3.norm([-Math.cos((a0 + a1) / 2), -Math.sin((a0 + a1) / 2), 0]);
        const Ti = [0, 0, 1], Bi = v3.norm(v3.cross(Ni, Ti));
        for (const k of [0, 2, 1, 0, 3, 2]) b.v(Q[k], Ni, Ti, Bi, [Q[k][2], v3.dot(Q[k], Bi) + i * 0.63], [499, 499], [999, 999], SLOT.TOWER, 0.65, 0.4);
      }
    }
  }
  // passage side walls
  b.quad([-R, PLATEAU - 0.2, gz0], [0, 0, gz1 - gz0], [0, spring - PLATEAU + 0.2, 0], SLOT.TOWER, { ao: [0.6, 0.6, 0.8, 0.8] });
  b.quad([R, PLATEAU - 0.2, gz1], [0, 0, gz0 - gz1], [0, spring - PLATEAU + 0.2, 0], SLOT.TOWER, { ao: [0.6, 0.6, 0.8, 0.8] });
  crenellate(b, gx0, gz1, gx1, gz1, gTop, [0, 0, 1], SLOT.TOWER);
  plL = rectLoop(gx0, gz0, gx1, gz1 + 0.3); frL = rectLoop(gx0 - 0.12, gz0, gx1 + 0.12, gz1 + 0.12);
  b.box([gx0, base, gz1], [-R - 0.05, PLATEAU + 1.3, gz1 + 0.3], SLOT.PLINTH, { faces: 'tswe', loops: [plL] });
  b.box([R + 0.05, base, gz1], [gx1, PLATEAU + 1.3, gz1 + 0.3], SLOT.PLINTH, { faces: 'tswe', loops: [plL] });
  b.box([gx0 - 0.12, gTop - 0.6, gz1], [gx1 + 0.12, gTop - 0.25, gz1 + 0.12], SLOT.FRIEZE, { faces: 'tbswe', loops: [frL] });
  crenellate(b, gx0, gz0, gx1, gz0, gTop, [0, 0, -1], SLOT.TOWER);

  // portcullis (steel), raised
  for (let i = -3; i <= 3; i++) b.box([i * 0.55 - 0.05, spring + 0.9, gz1 - 0.55], [i * 0.55 + 0.05, spring + 2.2, gz1 - 0.45], SLOT.STEEL, { seed: 0.2 });
  for (let k = 0; k < 2; k++) b.box([-1.9, spring + 1.2 + k * 0.6, gz1 - 0.56], [1.9, spring + 1.3 + k * 0.6, gz1 - 0.44], SLOT.STEEL, { seed: 0.3 });

  // gate leaves, opened inward, with iron bands and bronze knockers
  for (const s of [-1, 1]) {
    const st = b.count;
    const lx0 = s < 0 ? -R : 0, lx1 = s < 0 ? 0 : R;
    b.box([lx0, PLATEAU, gz0 - 0.12], [lx1, spring + 0.9, gz0], SLOT.GATE, { rot90: true, seed: 0.5 + s * 0.2 });
    for (const y of [PLATEAU + 0.6, PLATEAU + 1.8, PLATEAU + 3.0]) b.box([lx0 + 0.05, y, gz0 - 0.15], [lx1 - 0.05, y + 0.14, gz0 - 0.1], SLOT.IRON, { seed: 0.4 });
    b.box([(lx0 + lx1) / 2 - 0.12, PLATEAU + 1.5, gz0 - 0.19], [(lx0 + lx1) / 2 + 0.12, PLATEAU + 1.74, gz0 - 0.14], SLOT.BRONZE, { seed: 0.6 });
    b.rotY(st, s * -1.75, [s * R, 0, gz0 - 0.06]);
  }

  // NE round tower with conical roof + gold finial
  const tc = [W - 0.5, 0, -D + 0.5];
  b.cylinder(tc, 4.6, base, PLATEAU + 14, 28, SLOT.TOWER, { seed: 0.7 });
  b.disc(tc, 4.6, PLATEAU + 14, 28, SLOT.TOWER, 0.7, -1);
  b.cone(tc, 5.4, PLATEAU + 14, 7.5, 14, SLOT.ROOF, 0.5);
  b.cylinder(tc, 4.9, base, PLATEAU + 1.3, 28, SLOT.PLINTH, { seed: 0.7, capTop: true });
  b.cylinder(tc, 4.72, PLATEAU + 13.2, PLATEAU + 13.6, 28, SLOT.FRIEZE, { seed: 0.7, capTop: true, capBottom: true });
  b.cylinder([tc[0], 0, tc[2]], 0.08, PLATEAU + 21.3, PLATEAU + 23.2, 6, SLOT.GOLD, { seed: 0.5 });
  b.blob([tc[0], PLATEAU + 22.0, tc[2]], 0.28, SLOT.GOLD, { subdiv: 1, jitter: 0, smooth: true, seed: 0.5 });
  // tower door facing the courtyard (south-west)
  {
    const st = b.count;
    b.box([-0.75, PLATEAU, -0.1], [0.75, PLATEAU + 2.4, 0.1], SLOT.GATE, { rot90: true, seed: 0.8 });
    for (const y of [PLATEAU + 0.5, PLATEAU + 1.7]) b.box([-0.7, y, 0.09], [0.7, y + 0.12, 0.15], SLOT.IRON);
    b.rotY(st, -Math.PI / 4, [0, 0, 0]);
    const dir = v3.norm([-1, 0, 1]);
    b.xform(st, (p) => v3.add(p, v3.add(tc, v3.scale(dir, 4.55))), (v) => v);
  }
  // slit windows on the round tower: dark iron frames
  for (let k = 0; k < 3; k++) {
    const st = b.count, a = 0.15 - k * 0.55, y = PLATEAU + 5 + k * 3.2;
    b.box([-0.18, y, -0.05], [0.18, y + 1.1, 0.12], SLOT.IRON, { seed: 0.1 });
    b.rotY(st, Math.PI / 2 - a, [0, 0, 0]);
    b.xform(st, (p) => v3.add(p, [tc[0] + Math.cos(a) * 4.56, 0, tc[2] + Math.sin(a) * 4.56]), (v) => v);
  }

  // NW smaller crenellated tower
  const tc2 = [-W + 0.5, 0, -D + 0.5];
  b.cylinder(tc2, 3.4, base, PLATEAU + 10, 22, SLOT.TOWER, { seed: 0.75, capTop: true });
  b.cylinder(tc2, 3.7, base, PLATEAU + 1.3, 22, SLOT.PLINTH, { seed: 0.75, capTop: true });
  for (let i = 0; i < 10; i++) {
    const st = b.count, a = (i / 10) * Math.PI * 2;
    b.box([-0.5, PLATEAU + 10, -0.3], [0.5, PLATEAU + 11, 0.3], SLOT.TOWER, { seed: 0.3 + i * 0.05 });
    b.rotY(st, Math.PI / 2 - a, [0, 0, 0]);
    b.xform(st, (p) => v3.add(p, [tc2[0] + Math.cos(a) * 3.05, 0, tc2[2] + Math.sin(a) * 3.05]), (v) => v);
  }

  // stairs up the inside of the west wall
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const z1 = 5 - i * 0.62, z0 = z1 - 0.62;
    b.box([-W + T, PLATEAU - 0.2, z0], [-W + T + 1.6, PLATEAU + (i + 1) * 0.5, z1], SLOT.STAIRS, { faces: 'tse', seed: 0.2 + i * 0.05 });
  }

  // courtyard props: crates, barrels, well, bell frame
  const crate = (x, z, s, y = PLATEAU, rot = 0) => { const st = b.count; b.box([-s / 2, y, -s / 2], [s / 2, y + s, s / 2], SLOT.TIMBER, { seed: b.r() }); b.rotY(st, rot, [0, 0, 0]); b.xform(st, (p) => v3.add(p, [x, 0, z]), (v) => v); };
  crate(-8, 6.5, 1.1, PLATEAU, 0.2); crate(-6.8, 6.6, 1.0, PLATEAU, -0.15); crate(-7.5, 6.4, 0.9, PLATEAU + 1.1, 0.5);
  crate(8.5, 5.5, 1.2, PLATEAU, 0.1);
  const barrel = (x, z) => {
    b.cylinder([x, 0, z], 0.45, PLATEAU, PLATEAU + 1.1, 12, SLOT.TIMBER, { vertGrain: true, capTop: true });
    for (const y of [0.15, 0.85]) b.cylinder([x, 0, z], 0.47, PLATEAU + y, PLATEAU + y + 0.1, 12, SLOT.IRON, { seed: 0.3 });
  };
  barrel(9.8, 5.6); barrel(10.3, 4.6); barrel(-9.5, 5.2);
  // well
  b.cylinder([4, 0, -2], 1.3, PLATEAU, PLATEAU + 0.9, 18, SLOT.STAIRS, { seed: 0.5 });
  b.cylinder([4, 0, -2], 1.0, PLATEAU, PLATEAU + 0.9, 18, SLOT.STAIRS, { inward: true, seed: 0.5 });
  b.disc([4, 0, -2], 1.3, PLATEAU + 0.9, 18, SLOT.STAIRS, 0.5, 1);
  b.disc([4, 0, -2], 1.0, PLATEAU + 0.3, 18, SLOT.WATER, 0.5, 1);
  for (const s of [-1, 1]) b.box([4 + s * 1.15 - 0.1, PLATEAU + 0.9, -2.1], [4 + s * 1.15 + 0.1, PLATEAU + 3.0, -1.9], SLOT.TIMBER, { rot90: true });
  b.box([2.6, PLATEAU + 2.9, -2.08], [5.4, PLATEAU + 3.05, -1.92], SLOT.TIMBER);
  b.cylinder([4, 0, -2], 0.18, PLATEAU + 1.6, PLATEAU + 2.0, 8, SLOT.IRON, { capTop: true, capBottom: true });
  // bell frame with bronze bell
  b.box([-3.2, PLATEAU, -6.2], [-3.0, PLATEAU + 3, -6.0], SLOT.TIMBER, { rot90: true });
  b.box([-1.0, PLATEAU, -6.2], [-0.8, PLATEAU + 3, -6.0], SLOT.TIMBER, { rot90: true });
  b.box([-3.3, PLATEAU + 3, -6.25], [-0.7, PLATEAU + 3.25, -5.95], SLOT.TIMBER);
  b.blob([-1.9, PLATEAU + 2.45, -6.1], 0.42, SLOT.BRONZE, { subdiv: 1, jitter: 0, smooth: true, scale: [1, 1.25, 1], cullBelow: PLATEAU + 2.15 });
  b.cylinder([-1.9, 0, -6.1], 0.5, PLATEAU + 1.95, PLATEAU + 2.2, 14, SLOT.BRONZE, { seed: 0.5 });

  // brazier outside the gate (soot source)
  b.cylinder([-5.2, 0, 13.3], 0.12, PLATEAU, PLATEAU + 1.0, 6, SLOT.IRON);
  b.cylinder([-5.2, 0, 13.3], 0.55, PLATEAU + 1.0, PLATEAU + 1.35, 12, SLOT.IRON, { capBottom: true });
  b.cylinder([-5.2, 0, 13.3], 0.5, PLATEAU + 1.0, PLATEAU + 1.35, 12, SLOT.IRON, { inward: true });
  b.blob([-5.2, PLATEAU + 1.55, 13.3], 0.42, SLOT.FIRE, { subdiv: 1, jitter: 0.2, smooth: true, scale: [1, 1.6, 1], seedInt: 9 });
}

function buildBridge(b) {
  const zs = streamZ(0), z0 = zs - 6.2, z1 = zs + 6.2, y = PLATEAU - 0.1;
  // deck planks run across the bridge -> grain along x
  b.box([-1.9, y - 0.18, z0], [1.9, y, z1], SLOT.TIMBER, { seed: 0.33 });
  for (let z = z0 + 0.6; z < z1; z += 2.6) for (const s of [-1, 1]) {
    b.box([s * 1.95 - 0.12, -1.4, z - 0.12], [s * 1.95 + 0.12, y + 1.1, z + 0.12], SLOT.TIMBER, { rot90: true, seed: b.r() });
  }
  for (const s of [-1, 1]) b.box([s * 1.95 - 0.07, y + 0.9, z0], [s * 1.95 + 0.07, y + 1.05, z1], SLOT.TIMBER, { seed: 0.7 });
}

function buildNature(b) {
  const r = rng(99);
  const trees = [[-23, 12, 1.0], [25, 5, 1.2], [-27, -5, 0.9], [21, 27, 1.1], [-12, 30, 0.8], [33, -14, 1.0]];
  for (const [x, z, s] of trees) {
    const y = terrainHeight(x, z);
    b.cylinder([x, 0, z], 0.45 * s, y - 0.3, y + 4.2 * s, 9, SLOT.BARK, { vertGrain: true, seed: r() });
    const n = 3 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = i === 0 ? 0 : 1.6 * s;
      b.blob([x + Math.cos(a) * d, y + 4.6 * s + (i === 0 ? 0.8 : r() * 0.8), z + Math.sin(a) * d], (2.1 + r() * 0.7) * s, SLOT.FOLIAGE, { subdiv: 1, jitter: 0.18, smooth: true, seedInt: Math.floor(r() * 1e6), scale: [1, 0.8, 1] });
    }
  }
  const rocks = [[-9, 17.5, 1.5], [7, 19.5, 1.2], [-17, 19, 1.9], [15, 21, 1.4], [-30, -22, 3.5], [8, -26, 3.0], [-6, -31, 4.0], [26, -24, 3.2], [30, 16, 1.6], [-34, 24, 2.2]];
  for (const [x, z, s] of rocks) {
    const y = terrainHeight(x, z);
    b.blob([x, y + s * 0.15, z], s, SLOT.ROCK, { subdiv: 1, jitter: 0.3, wrapUV: true, seedInt: Math.floor(r() * 1e6), scale: [1.25, 0.75, 1] });
  }
  return { rocks };
}

function buildWater(b) {
  b.quad([-WORLD, WATER_Y, 28], [WORLD * 2, 0, 0], [0, 0, -20], SLOT.WATER, { noEdge: true });
}

// ---------- environmental maps (deterministic, world anchored) ----------
export const ENV_N = 128;
function distField(mask, N) { // chamfer distance in cells
  const INF = 1e9, d = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) d[i] = mask[i] ? 0 : INF;
  const pass = (xs, ys, dx, dy) => {
    for (const y of ys) for (const x of xs) {
      const i = y * N + x;
      for (const [ox, oy, w] of [[dx, 0, 1], [0, dy, 1], [dx, dy, 1.414], [-dx, dy, 1.414]]) {
        const X = x + ox, Y = y + oy;
        if (X >= 0 && Y >= 0 && X < N && Y < N) d[i] = Math.min(d[i], d[Y * N + X] + w);
      }
    }
  };
  const f = [...Array(N).keys()], b = [...f].reverse();
  pass(f, f, -1, -1); pass(b, b, 1, 1);
  return d;
}
function segDist(px, pz, a, b) {
  const vx = b[0] - a[0], vz = b[1] - a[1], wx = px - a[0], wz = pz - a[1];
  const t = clamp((vx * wx + vz * wz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
}
// Authored importance masks baked into a 3D field (64 x 16 x 64 voxels over +-48 m, 0..24 m high).
// One trilinear fetch at the texel centre replaces a per-fragment loop, however many masks are authored;
// a terrain editor can paint into the same volume.
export const EMPH_DIM = [64, 16, 64];
export function bakeEmphasis(list = EMPHASIS) {
  const [nx, ny, nz] = EMPH_DIM, out = new Uint8Array(nx * ny * nz);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = [((i + 0.5) / nx) * 96 - 48, ((j + 0.5) / ny) * 24, ((k + 0.5) / nz) * 96 - 48];
    let v = 0;
    for (const e of list) {
      const ab = v3.sub(e.b, e.a), L2 = Math.max(v3.dot(ab, ab), 1e-4);
      const t = Math.min(1, Math.max(0, v3.dot(v3.sub(p, e.a), ab) / L2));
      const d = v3.len(v3.sub(p, v3.add(e.a, v3.scale(ab, t))));
      v = Math.max(v, e.w * ss(e.r, e.r * 0.3, d));
    }
    out[(k * ny + j) * nx + i] = Math.round(v * 255);
  }
  return out;
}
// Environment maps from a site description, so any scene (castle, Spire, ...) gets moisture, wear, shore,
// soot, ground height and contact AO from the same code:
// site = { height(x,z), rocks:[[x,z,s]], isWater(x,z,h), isSolid(x,z), path:[[x,z]...], fire:[x,y,z], moist(x,z) }
export function buildSiteEnv(site) {
  const N = ENV_N, cell = WORLD * 2 / N;
  const A = new Uint8Array(N * N * 4), Bm = new Uint8Array(N * N * 4);
  const water = new Uint8Array(N * N), land = new Uint8Array(N * N), solid = new Uint8Array(N * N);
  const P = (i) => -WORLD + (i + 0.5) * cell;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = P(i), z = P(j), h = site.height(x, z);
    let rockHere = false;
    for (const [rx, rz, s] of site.rocks) if (Math.hypot((x - rx) / 1.25, z - rz) < s * 0.9) rockHere = true;
    const wet = site.isWater(x, z, h);
    water[j * N + i] = wet && !rockHere ? 1 : 0;
    land[j * N + i] = wet && !rockHere ? 0 : 1;
    solid[j * N + i] = site.isSolid(x, z) ? 1 : 0;
  }
  const dWater = distField(water, N), dLand = distField(land, N), dSolid = distField(solid, N);
  const path = site.path;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = P(i), z = P(j);
    const moist = clamp(1 - dWater[k] * cell / 7, 0, 1) * 0.85 + vnoise(x / 5, z / 5) * 0.25 + site.moist(x, z);
    let dp = 1e9; for (let s = 0; s < path.length - 1; s++) dp = Math.min(dp, segDist(x, z, path[s], path[s + 1]));
    const wear = 1 - smooth(0.6, 2.4 + vnoise(x / 3, z / 3) * 0.8, dp);
    const shore = water[k] ? clamp(dLand[k] * cell / 4, 0, 1) : 0;
    const soot = site.fire ? clamp(1 - Math.hypot(x - site.fire[0], z - site.fire[2]) / 3.2, 0, 1) : 0;
    A[k * 4] = clamp(moist, 0, 1) * 255; A[k * 4 + 1] = clamp(wear + (site.wear ? site.wear(x, z) : 0), 0, 1) * 255; A[k * 4 + 2] = shore * 255; A[k * 4 + 3] = soot * 255;
    Bm[k * 4] = clamp((site.height(x, z) + 4) / 32, 0, 1) * 255;
    Bm[k * 4 + 1] = clamp(1 - dSolid[k] * cell / 2.2, 0, 1) * 255; // contact AO next to walls
    Bm[k * 4 + 2] = 0; Bm[k * 4 + 3] = 255;
  }
  return { A, B: Bm, N };
}
function buildEnv(rocks) {
  const N = ENV_N, cell = WORLD * 2 / N;
  const A = new Uint8Array(N * N * 4), Bm = new Uint8Array(N * N * 4);
  const water = new Uint8Array(N * N), land = new Uint8Array(N * N), solid = new Uint8Array(N * N);
  const P = (i) => -WORLD + (i + 0.5) * cell;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = P(i), z = P(j), h = terrainHeight(x, z);
    let rockHere = false;
    for (const [rx, rz, s] of rocks) if (Math.hypot((x - rx) / 1.25, z - rz) < s * 0.9) rockHere = true;
    const wet = h < WATER_Y && z > 8 && z < 28;
    water[j * N + i] = wet && !rockHere ? 1 : 0;
    land[j * N + i] = wet && !rockHere ? 0 : 1;
    const inCastle = (Math.abs(x) < 14.2 && Math.abs(z) < 10.2 && !(Math.abs(x) < 12 && Math.abs(z) < 8)) || (Math.abs(x) < 4.4 && z > 7 && z < 12.4);
    const inTower = Math.hypot(x - 13.5, z + 9.5) < 4.8 || Math.hypot(x + 13.5, z + 9.5) < 3.6;
    solid[j * N + i] = inCastle || inTower ? 1 : 0;
  }
  const dWater = distField(water, N), dLand = distField(land, N), dSolid = distField(solid, N);
  const path = [[0, 50], [0.5, 30], [0, 22], [0, 12], [0, 6], [2, 1], [6, -3], [9.6, -6.4]];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = P(i), z = P(j);
    const moist = clamp(1 - dWater[k] * cell / 7, 0, 1) * 0.85 + vnoise(x / 5, z / 5) * 0.25 + (z < -14 ? 0.15 : 0);
    let dp = 1e9; for (let s = 0; s < path.length - 1; s++) dp = Math.min(dp, segDist(x, z, path[s], path[s + 1]));
    let wear = 1 - smooth(0.6, 2.4 + vnoise(x / 3, z / 3) * 0.8, dp);
    const yard = Math.abs(x) < 11.5 && Math.abs(z) < 7.6 ? 0.45 * (1 - smooth(3, 9, Math.hypot(x * 0.9, z * 1.3))) : 0;
    wear = Math.max(wear, yard);
    const shore = water[k] ? clamp(dLand[k] * cell / 4, 0, 1) : 0;
    const soot = clamp(1 - Math.hypot(x + 5.2, z - 13.3) / 3.2, 0, 1);
    A[k * 4] = clamp(moist, 0, 1) * 255; A[k * 4 + 1] = wear * 255; A[k * 4 + 2] = shore * 255; A[k * 4 + 3] = soot * 255;
    const h = terrainHeight(x, z);
    Bm[k * 4] = clamp((h + 4) / 32, 0, 1) * 255;
    Bm[k * 4 + 1] = clamp(1 - dSolid[k] * cell / 2.2, 0, 1) * 255; // contact AO next to walls
    Bm[k * 4 + 2] = 0; Bm[k * 4 + 3] = 255;
  }
  return { A, B: Bm, N };
}

export function buildScene() {
  const b = new Builder();
  buildTerrain(b);
  buildWater(b);
  buildCastle(b);
  buildBridge(b);
  const { rocks } = buildNature(b);
  const env = buildEnv(rocks);
  return {
    name: 'castle', data: new Float32Array(b.d), count: b.count, env, emph: bakeEmphasis(), firePos: [-5.2, 3.0, 13.3],
    height: terrainHeight, hazeBase: 0.4, hour: 15.5,
  };
}
