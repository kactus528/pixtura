import { runSync } from '../loading.js';
// The volume: a signed distance field (negative = rock) built from layers, stored sparsely in chunks.
// Layers (in order): generated height field -> parametric features (caves, tunnels, arches, strokes) -> sculpt delta.
// Locked boxes keep their cached samples through regeneration and refuse edits. Samples are a cache: always rebuildable.
import { generateHeight } from './generate.js';
import { noise3 } from './noise.js';

export const CH = 16; // cells per chunk edge
export const QS = 32; // quantisation: one voxel = 32 units, Int8 clamps at ±127 (≈ ±4 voxels)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h); };
const smax = (a, b, k) => -smin(-a, -b, k);

// ---------------------------------------------------------------- features (each: bounds + signed distance)
function catmull(pts, per = 4) { // a smooth path through the control points
  if (pts.length < 3) return pts.map((p) => [...p]);
  const out = [], P = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < per; s++) {
    const t = s / per, a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2), t2 = t * t, t3 = t2 * t;
    out.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3)));
  }
  out.push([...pts[pts.length - 1]]); return out;
}
export function compileFeature(f) {
  const F = { ...f, src: f };
  const n3 = noise3((f.seed ?? 1) * 97 + 5);
  if (f.op === 'tunnel' || f.op === 'stroke') {
    const path = f.op === 'tunnel' ? catmull(f.path, 5) : f.path.map((p) => [...p]);
    const rr = (i) => (Array.isArray(f.radius) ? f.radius[0] + (f.radius[1] - f.radius[0]) * (0.5 + 0.5 * Math.sin(i * 1.7 + (f.seed || 0))) : f.radius);
    F.segs = []; for (let i = 0; i < Math.max(1, path.length - 1); i++) { const a = path[i], b = path[Math.min(i + 1, path.length - 1)]; F.segs.push([a, b, rr(i), rr(i + 1)]); }
    const R = Math.max(...F.segs.map((s) => Math.max(s[2], s[3]))) + 1.5;
    F.min = [0, 1, 2].map((k) => Math.min(...path.map((p) => p[k])) - R); F.max = [0, 1, 2].map((k) => Math.max(...path.map((p) => p[k])) + R);
    const flat = f.floor ?? (f.op === 'tunnel' ? 0.55 : 0), rough = f.rough ?? (f.op === 'tunnel' ? 0.35 : 0);
    F.sign = f.op === 'stroke' && f.mode === 'add' ? 1 : -1;
    F.d = (x, y, z) => {
      let best = 1e9;
      for (const [a, b, ra, rb] of F.segs) {
        const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], L2 = abx * abx + aby * aby + abz * abz || 1e-6;
        const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / L2, 0, 1);
        const cx = a[0] + abx * t, cy = a[1] + aby * t, cz = a[2] + abz * t, r = ra + (rb - ra) * t;
        let d = Math.hypot(x - cx, y - cy, z - cz) - r;
        if (flat) d = Math.max(d, cy - r * flat - y); // a walkable floor
        if (d < best) best = d;
      }
      return rough && best < 1.5 ? best + rough * n3(x * 0.6, y * 0.6, z * 0.6) : best;
    };
  } else if (f.op === 'canyon') { // a channel cut down from the sky to a walkable floor: path [x, floor y, z, half width], walls in strata
    // flare: how much the half width grows per metre above the floor (negative: walls lean in, a slot); bands: ledge strength
    const pts = f.path, sm = [];
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < 5; s++) { const t = s / 5, P = (k) => pts[Math.max(0, Math.min(pts.length - 1, k))], a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2), t2 = t * t, t3 = t2 * t;
      sm.push([0, 1, 2, 3].map((k) => 0.5 * (2 * b[k] + (-a[k] + c[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t3))); }
    sm.push([...pts[pts.length - 1]]);
    const flare = f.flare ?? 0.12, bands = f.bands ?? 0.45, top = f.top ?? 40, W = Math.max(...sm.map((p) => p[3])) + Math.max(0, flare) * 30 + 2;
    F.segs = []; for (let i = 0; i < sm.length - 1; i++) { const a = sm[i], b = sm[i + 1]; F.segs.push([a, b, Math.min(a[0], b[0]) - W, Math.max(a[0], b[0]) + W, Math.min(a[2], b[2]) - W, Math.max(a[2], b[2]) + W]); }
    F.min = [Math.min(...sm.map((p) => p[0])) - W, Math.min(...sm.map((p) => p[1])) - 2, Math.min(...sm.map((p) => p[2])) - W]; F.max = [Math.max(...sm.map((p) => p[0])) + W, top, Math.max(...sm.map((p) => p[2])) + W];
    F.sign = -1;
    F.d = (x, y, z) => {
      // the nearest point of the path (horizontally) sets the floor height and the width: continuous along the path. (Taking
      // the segment that carves deepest let a lower segment within its half width undercut the floor: steps of 1-2 m.)
      let bh = 1e9, bw = 0, bf = 0;
      for (const [a, b, x0, x1, z0, z1] of F.segs) {
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        const abx = b[0] - a[0], abz = b[2] - a[2], L2 = abx * abx + abz * abz || 1e-6, t = clamp(((x - a[0]) * abx + (z - a[2]) * abz) / L2, 0, 1);
        const h = Math.hypot(x - a[0] - abx * t, z - a[2] - abz * t); if (h >= bh) continue;
        const fy = a[1] + (b[1] - a[1]) * t, w = a[3] + (b[3] - a[3]) * t, up = Math.max(0, y - fy);
        bh = h; bw = h - Math.max(0.6, w + flare * up); bf = fy - y;
      }
      const best = Math.max(bw, bf); if (bh > 1e8 || best > 3) return bh > 1e8 ? 1e9 : best;
      const wall = bw + bands * (0.55 * Math.sin(y * 1.35 + 0.8 * n3(x * 0.05, 0, z * 0.05)) + n3(x * 0.16, y * 0.6, z * 0.16)) + 0.25 * n3(x * 0.7, y * 0.7, z * 0.7); // strata: ledges and recesses in bands
      return Math.max(wall, bf + 0.08 * n3(x * 0.9, 0, z * 0.9)); // the floor stays walkable
    };
  } else if (f.op === 'cave') { // a chamber: noisy ellipsoid with a flat floor
    const [rx, ry, rz] = f.r, c = f.c, fl = c[1] - ry * (f.floor ?? 0.6);
    F.min = [c[0] - rx - 2, c[1] - ry - 2, c[2] - rz - 2]; F.max = [c[0] + rx + 2, c[1] + ry + 2, c[2] + rz + 2];
    F.sign = -1; const m = Math.min(rx, ry, rz);
    F.d = (x, y, z) => {
      const qx = (x - c[0]) / rx, qy = (y - c[1]) / ry, qz = (z - c[2]) / rz;
      let d = (Math.hypot(qx, qy, qz) - 1) * m;
      d = Math.max(d, fl - y);
      return d < 2 ? d + 0.7 * n3(x * 0.35, y * 0.35, z * 0.35) + 0.25 * n3(x * 1.1, y * 1.1, z * 1.1) : d;
    };
  } else if (f.op === 'arch') { // a natural arch: a curved span (half torus in the vertical plane a-b) on thick, flaring legs
    const a = f.a, b = f.b, L = Math.hypot(b[0] - a[0], b[2] - a[2]), ux = (b[0] - a[0]) / L, uz = (b[2] - a[2]) / L;
    const yb = Math.min(a[1], b[1]) - 1.2, Rm = L / 2 - (f.thick ?? 3) * 0.35, rTop = (f.thick ?? 3) * 0.42, rBase = (f.thick ?? 3) * 0.95;
    const H = f.height ?? 9, sy = (H - rTop) / Rm; // vertical stretch: the crown sits at height H
    const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, R = L / 2 + rBase + 3;
    F.min = [mx - R, yb - 3, mz - R]; F.max = [mx + R, yb + H + rTop + 3, mz + R];
    F.sign = 1;
    F.d = (x, y, z) => {
      const dx = x - mx, dz = z - mz; let u = dx * ux + dz * uz, v = -dx * uz + dz * ux, hy = y - yb;
      const w1 = n3(x * 0.12, y * 0.12, z * 0.12), w2 = n3(x * 0.12 + 7, y * 0.12, z * 0.12 - 3);
      u += w1 * 1.1; hy += w2 * 0.9; // warp: no straight lines
      const ey = Math.max(hy, -2) / sy, ang = Math.atan2(Math.max(ey, 0), Math.abs(u)), t = Math.sin(ang); // 0 at the feet, 1 at the crown
      const r = rBase + (rTop - rBase) * Math.pow(t, 0.7) + 0.35 * n3(x * 0.3, y * 0.3, z * 0.3);
      const ring = Math.hypot(Math.hypot(u, ey) - Rm, v * (1 - 0.25 * t)) - r;
      let d = ring * Math.min(1, sy);
      if (hy < 0) d = Math.max(d, -1.5); // the legs go into the ground
      return d < 2.5 ? d + 0.35 * n3(x * 0.55, y * 0.55, z * 0.55) + 0.15 * n3(x * 1.4, y * 1.4, z * 1.4) : d;
    };
  } else if (f.op === 'blob') {
    const c = f.c, r = f.r; F.min = c.map((v) => v - r - 2); F.max = c.map((v) => v + r + 2); F.sign = f.mode === 'sub' ? -1 : 1;
    F.d = (x, y, z) => { const d = Math.hypot(x - c[0], y - c[1], z - c[2]) - r; return d < 2 ? d + 0.5 * n3(x * 0.5, y * 0.5, z * 0.5) : d; };
  } else throw new Error('unknown feature ' + f.op);
  F.k = f.k ?? (f.op === 'stroke' ? 0.35 : 0.9);
  return F;
}
const boxHit = (a0, a1, b0, b1) => a0[0] <= b1[0] && a1[0] >= b0[0] && a0[1] <= b1[1] && a1[1] >= b0[1] && a0[2] <= b1[2] && a1[2] >= b0[2];

// ---------------------------------------------------------------- the map
export class TerrainMap {
  constructor(doc) {
    this.doc = doc; this.v = doc.voxel; this.min = doc.bounds.min; this.max = doc.bounds.max;
    this.n = [0, 1, 2].map((k) => Math.round((this.max[k] - this.min[k]) / this.v)); // cells per axis
    this.nc = this.n.map((c) => Math.ceil(c / CH)); // chunks per axis
    this.chunks = new Map(); // key -> { q: Int8Array | null, u: uniform value, ver }
    this.ca = new Array(this.nc[0] * this.nc[1] * this.nc[2]).fill(null); // the same chunks by number (fast sample access)
    this.sculpt = new Map(); // key -> Int8Array delta (quantised units)
    for (const [k, b64] of Object.entries((doc.sculpt && doc.sculpt.chunks) || {})) this.sculpt.set(k, b64ToI8(b64));
    this.locks = (doc.constraints && doc.constraints.locks) || [];
    this.frozen = new Map(); // samples of locked chunks as saved (a lock keeps the shape it had, even after the parameters change)
    for (const [k, e] of Object.entries(doc.frozen || {})) this.frozen.set(k, typeof e === 'string' ? { q: b64ToI8(e), u: 0 } : { q: null, u: e });
    this.dirtyS = new Set(); this.dirtyM = new Set(); this.stats = { evals: 0, evalMs: 0, genMs: 0 };
    this.regenerate();
  }
  key(cx, cy, cz) { return cx + ',' + cy + ',' + cz; }
  chunkMin(cx, cy, cz) { return [this.min[0] + cx * CH * this.v, this.min[1] + cy * CH * this.v, this.min[2] + cz * CH * this.v]; }
  // rebuild the generated base layer and recompile features; every chunk becomes dirty (locked samples are kept)
  // region (optional): { min, max, margin, seed, params } -> stored as a generator patch, so the map file reproduces it
  regenerate(region) {
    const v = this.v;
    if (region && (region.seed !== undefined || region.params)) {
      const g = this.doc.generator; (g.patches = g.patches || []).push({ min: region.min, max: region.max, margin: region.margin ?? 6, seed: region.seed ?? g.seed, params: { ...g.params, ...(region.params || {}) } });
    }
    this.gen = this.buildGen(); this.stats.genMs = this.gen.ms; this.slopeInv();
    if (region) { const m = region.margin ?? 6; region = { min: [region.min[0] - m, -1e9, region.min[2] - m], max: [region.max[0] + m, 1e9, region.max[2] + m] }; }
    this.compile();
    for (let cz = 0; cz < this.nc[2]; cz++) for (let cy = 0; cy < this.nc[1]; cy++) for (let cx = 0; cx < this.nc[0]; cx++) {
      if (region) { const m0 = this.chunkMin(cx, cy, cz), m1 = m0.map((q) => q + CH * v); if (!boxHit(m0, m1, region.min, region.max)) continue; }
      this.dirtyS.add(this.key(cx, cy, cz));
    }
  }
  buildGen() { // base field, then each regional patch blended in with a soft border (in order)
    const g = this.doc.generator, v = this.v, paint = (this.doc.constraints && this.doc.constraints.paint) || [];
    const grid = { x0: this.min[0], z0: this.min[2], step: v, nx: this.n[0] + 1, nz: this.n[2] + 1 };
    const out = generateHeight(grid, { ...g.params, seed: g.seed }, paint); let ms = out.ms;
    for (const P of g.patches || []) {
      const f = generateHeight(grid, { ...P.params, seed: P.seed }, paint), m = P.margin; ms += f.ms;
      for (let j = 0; j < grid.nz; j++) for (let i = 0; i < grid.nx; i++) {
        const x = grid.x0 + i * v, z = grid.z0 + j * v, k = j * grid.nx + i;
        const e = Math.hypot(Math.max(P.min[0] - x, x - P.max[0], 0), Math.max(P.min[2] - z, z - P.max[2], 0));
        if (e < m) { const t = e / m; out.H[k] += (f.H[k] - out.H[k]) * (1 - t * t * (3 - 2 * t)); }
      }
    }
    out.ms = ms; return out;
  }
  slopeInv() { // column factor that turns (y - h) into an approximate distance: 1 / sqrt(1 + |grad h|^2)
    const { H } = this.gen, nx = this.n[0] + 1, nz = this.n[2] + 1, v = this.v; this.inv = new Float32Array(nx * nz); this.hmin = Infinity; this.hmax = -Infinity;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, gx = (H[j * nx + Math.min(nx - 1, i + 1)] - H[j * nx + Math.max(0, i - 1)]) / (2 * v), gz = (H[Math.min(nz - 1, j + 1) * nx + i] - H[Math.max(0, j - 1) * nx + i]) / (2 * v);
      this.inv[k] = 1 / Math.sqrt(1 + gx * gx + gz * gz); this.hmin = Math.min(this.hmin, H[k]); this.hmax = Math.max(this.hmax, H[k]);
    }
    this.rough = noise3((this.doc.generator.seed | 0) * 13 + 3);
  }
  compile() { this.feats = (this.doc.features || []).filter((f) => !f.hidden).map(compileFeature); }
  heightAt(x, z) { // generated surface height (bilinear), the "top" used by 2D consumers
    const nx = this.n[0] + 1, fx = clamp((x - this.min[0]) / this.v, 0, this.n[0] - 1e-4), fz = clamp((z - this.min[2]) / this.v, 0, this.n[2] - 1e-4);
    const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, H = this.gen.H, k = j * nx + i;
    return (H[k] * (1 - tx) + H[k + 1] * tx) * (1 - tz) + (H[k + nx] * (1 - tx) + H[k + nx + 1] * tx) * tz;
  }
  // ---- evaluate one chunk's samples from the layers (the expensive part; only for dirty chunks)
  evalChunk(cx, cy, cz) {
    const t0 = performance.now(), v = this.v, m0 = this.chunkMin(cx, cy, cz), m1 = m0.map((q) => q + CH * v), K = this.key(cx, cy, cz);
    const nx = this.n[0] + 1, H = this.gen.H, inv = this.inv, sc = this.sculpt.get(K);
    const feats = this.feats.filter((F) => boxHit(F.min, F.max, [m0[0] - 1, m0[1] - 1, m0[2] - 1], [m1[0] + 1, m1[1] + 1, m1[2] + 1]));
    const lock = this.locks.filter((L) => boxHit(L.min, L.max, m0, m1)), old = this.chunks.get(K) || this.frozen.get(K);
    // quick out: chunk far above / below the height field with no features or sculpt -> uniform
    let lo = Infinity, hi = -Infinity;
    const i0 = cx * CH, k0 = cz * CH;
    for (let k = 0; k <= CH; k++) for (let i = 0; i <= CH; i++) { const ii = Math.min(i0 + i, nx - 1), kk = Math.min(k0 + k, this.n[2]); const h = H[kk * nx + ii]; if (h < lo) lo = h; if (h > hi) hi = h; }
    const pad = 4 * v + 3;
    if (!feats.length && !sc && !lock.length && (m0[1] > hi + pad || m1[1] < lo - pad)) {
      const u = m0[1] > hi ? 127 : -127, ch = { q: null, u, ver: (old ? old.ver : 0) + 1 };
      this.put(cx, cy, cz, K, ch); this.stats.evalMs += performance.now() - t0; return ch;
    }
    const q = new Int8Array(CH * CH * CH), rough = this.rough, rg = (this.doc.generator.params.ruggedness ?? 0.5) * 0.9, s = QS / v;
    let mn = 127, mx = -127;
    for (let k = 0; k < CH; k++) for (let i = 0; i < CH; i++) {
      const x = m0[0] + i * v, z = m0[2] + k * v, ci = Math.min(nx - 1, i0 + i) + Math.min(this.n[2], k0 + k) * nx, h = H[ci], iv = inv[ci], steep = 1 - iv;
      for (let j = 0; j < CH; j++) {
        const y = m0[1] + j * v, idx = (k * CH + j) * CH + i;
        let d = (y - h) * iv;
        if (steep > 0.25 && d > -3 && d < 3) d += rg * steep * 1.6 * rough(x * 0.32, y * 0.32, z * 0.32); // ruggedness: small overhangs on steep ground
        for (const F of feats) { const e = F.d(x, y, z); d = F.sign > 0 ? smin(d, e, F.k) : smax(d, -e, F.k); }
        let qv = Math.round(d * s); if (sc) qv += sc[idx];
        qv = qv < -127 ? -127 : qv > 127 ? 127 : qv;
        if (lock.length && old) for (const L of lock) if (x >= L.min[0] && x <= L.max[0] && y >= L.min[1] && y <= L.max[1] && z >= L.min[2] && z <= L.max[2]) { qv = old.q ? old.q[idx] : old.u; break; }
        q[idx] = qv; if (qv < mn) mn = qv; if (qv > mx) mx = qv;
      }
    }
    this.stats.evals += CH * CH * CH;
    const ch = mn === mx && (mn === 127 || mn === -127) ? { q: null, u: mn, ver: (old ? old.ver : 0) + 1 } : { q, u: 0, ver: (old ? old.ver : 0) + 1 };
    this.put(cx, cy, cz, K, ch); this.stats.evalMs += performance.now() - t0; return ch;
  }
  put(cx, cy, cz, K, ch) { this.chunks.set(K, ch); this.ca[cx + this.nc[0] * (cy + this.nc[1] * cz)] = ch; }
  // bring dirty chunks up to date; returns the chunk keys whose MESH must be rebuilt (changed chunks + neighbours across changed borders)
  update() { return runSync(this.updateSteps()); }
  *updateSteps() { // yields { p } after each chunk (loading progress)
    const meshes = new Set(), n = this.dirtyS.size; let i = 0;
    for (const K of this.dirtyS) {
      if (i++) yield { p: i / n };
      const [cx, cy, cz] = K.split(',').map(Number), old = this.chunks.get(K), ch = this.evalChunk(cx, cy, cz);
      if (old && sameChunk(old, ch)) continue; // nothing changed here (e.g. regenerated identically)
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = cx + a, Y = cy + b, Z = cz + c; if (X < 0 || Y < 0 || Z < 0 || X >= this.nc[0] || Y >= this.nc[1] || Z >= this.nc[2]) continue;
        if (a || b || c) { if (!old || borderChanged(old, ch, a, b, c)) meshes.add(this.key(X, Y, Z)); } else meshes.add(K);
      }
    }
    this.dirtyS.clear();
    for (const K of meshes) this.dirtyM.add(K);
    return { evaluated: n, remesh: meshes.size };
  }
  // ---- raw sample access (global sample index), shared by meshing and queries so neighbours agree exactly
  qAt(I, J, K) {
    if (J < 0) return -127; if (J >= this.nc[1] * CH) return 127;
    I = I < 0 ? 0 : I >= this.n[0] ? this.n[0] - 1 : I; K = K < 0 ? 0 : K >= this.n[2] ? this.n[2] - 1 : K; // world edge: repeat the last sample
    const cx = (I / CH) | 0, cy = (J / CH) | 0, cz = (K / CH) | 0;
    const ch = this.ca[cx + this.nc[0] * (cy + this.nc[1] * cz)]; if (!ch) return 127;
    return ch.q ? ch.q[((K - cz * CH) * CH + (J - cy * CH)) * CH + (I - cx * CH)] : ch.u;
  }
  // distance in metres at a world point (trilinear over stored samples)
  d(x, y, z) {
    const v = this.v, fx = (x - this.min[0]) / v, fy = (y - this.min[1]) / v, fz = (z - this.min[2]) / v;
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k, q = (a, b, c) => this.qAt(i + a, j + b, k + c);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(q(0, 0, 0), q(1, 0, 0), tx), l(q(0, 1, 0), q(1, 1, 0), tx), ty), l(l(q(0, 0, 1), q(1, 0, 1), tx), l(q(0, 1, 1), q(1, 1, 1), tx), ty), tz) * v / QS;
  }
  grad(x, y, z, e = 0.25) {
    const gx = this.d(x + e, y, z) - this.d(x - e, y, z), gy = this.d(x, y + e, z) - this.d(x, y - e, z), gz = this.d(x, y, z + e) - this.d(x, y, z - e);
    const L = Math.hypot(gx, gy, gz) || 1; return [gx / L, gy / L, gz / L];
  }
  // ---- gameplay queries: the floor under a point (works in caves and under arches), push-out collision, ray hits
  ground(x, yFeet, z, up = 0.7, down = 6) {
    const st = 0.2; let prev = this.d(x, yFeet + up, z);
    if (prev < 0) return null; // head of the search is inside rock
    for (let y = yFeet + up - st; y >= yFeet - down; y -= st) {
      const d = this.d(x, y, z);
      if (d < 0) { let a = y, b = y + st; for (let n = 0; n < 6; n++) { const m = (a + b) / 2; if (this.d(x, m, z) < 0) a = m; else b = m; } return b; }
      prev = d;
    }
    return null;
  }
  collide(p, r = 0.3, hgt = 1.7) { // p = feet position, pushed out of walls horizontally; returns true when it moved
    let moved = false;
    for (const hy of [0.55, 1.1, hgt - 0.1]) {
      const y = p[1] + hy, d = this.d(p[0], y, p[2]);
      if (d < r) { const g = this.grad(p[0], y, p[2]), L = Math.hypot(g[0], g[2]); if (L < 0.2) continue; p[0] += (g[0] / L) * (r - d); p[2] += (g[2] / L) * (r - d); moved = true; }
    }
    return moved;
  }
  raycast(o, dir, maxT = 120) { // sphere-trace the stored field (clamped near ±2 m, so steps are at most 1.5 m)
    let t = 0;
    for (let n = 0; n < 400 && t < maxT; n++) {
      const x = o[0] + dir[0] * t, y = o[1] + dir[1] * t, z = o[2] + dir[2] * t, d = this.d(x, y, z);
      if (d < 0.02) return { t, p: [x, y, z] };
      t += Math.max(0.05, Math.min(d * 0.9, 1.5));
    }
    return null;
  }
  // ---- edits: everything goes through layers, then marks only the chunks it touches
  addFeature(f) { (this.doc.features = this.doc.features || []).push(f); this.compile(); const F = this.feats.find((q) => q.src === f); this.markBox(F.min, F.max); return f; }
  removeFeature(f) { const F = this.feats.find((q) => q.src === f); this.doc.features = this.doc.features.filter((q) => q !== f); this.compile(); if (F) this.markBox(F.min, F.max); }
  markBox(a, b) {
    const v = this.v, s = CH * v, apron = v * 1.5;
    for (let cz = Math.max(0, Math.floor((a[2] - apron - this.min[2]) / s)); cz <= Math.min(this.nc[2] - 1, Math.floor((b[2] + apron - this.min[2]) / s)); cz++)
      for (let cy = Math.max(0, Math.floor((a[1] - apron - this.min[1]) / s)); cy <= Math.min(this.nc[1] - 1, Math.floor((b[1] + apron - this.min[1]) / s)); cy++)
        for (let cx = Math.max(0, Math.floor((a[0] - apron - this.min[0]) / s)); cx <= Math.min(this.nc[0] - 1, Math.floor((b[0] + apron - this.min[0]) / s)); cx++) this.dirtyS.add(this.key(cx, cy, cz));
  }
  locked(p) { return this.locks.some((L) => p[0] >= L.min[0] && p[0] <= L.max[0] && p[1] >= L.min[1] && p[1] <= L.max[1] && p[2] >= L.min[2] && p[2] <= L.max[2]); }
  // sculpt layer: fn(x, y, z, current d in metres) -> new d; stored as a per-chunk quantised delta (so it survives regeneration)
  sculptBox(a, b, fn) {
    const v = this.v, s = CH * v, I0 = Math.floor((a[0] - this.min[0]) / v), I1 = Math.ceil((b[0] - this.min[0]) / v);
    const J0 = Math.floor((a[1] - this.min[1]) / v), J1 = Math.ceil((b[1] - this.min[1]) / v), K0 = Math.floor((a[2] - this.min[2]) / v), K1 = Math.ceil((b[2] - this.min[2]) / v);
    const cur = new Map();
    for (let K = Math.max(0, K0); K <= Math.min(this.n[2] - 1, K1); K++) for (let J = Math.max(0, J0); J <= Math.min(this.nc[1] * CH - 1, J1); J++) for (let I = Math.max(0, I0); I <= Math.min(this.n[0] - 1, I1); I++) {
      const x = this.min[0] + I * v, y = this.min[1] + J * v, z = this.min[2] + K * v; if (this.locked([x, y, z])) continue;
      const q0 = this.qAt(I, J, K), nd = fn(x, y, z, (q0 * v) / QS); if (nd === undefined) continue;
      const dq = Math.round((clamp(nd, -4 * v, 4 * v) * QS) / v) - q0; if (!dq) continue;
      cur.set(I + ',' + J + ',' + K, dq);
    }
    for (const [ijk, dq] of cur) {
      const [I, J, K] = ijk.split(',').map(Number), cx = (I / CH) | 0, cy = (J / CH) | 0, cz = (K / CH) | 0, key = this.key(cx, cy, cz);
      let sc = this.sculpt.get(key); if (!sc) this.sculpt.set(key, (sc = new Int8Array(CH * CH * CH)));
      const idx = ((K - cz * CH) * CH + (J - cy * CH)) * CH + (I - cx * CH); sc[idx] = clamp(sc[idx] + dq, -127, 127); this.dirtyS.add(key);
    }
    return cur.size;
  }
  // ---- save: only the source layers (caches are rebuilt on load)
  toJSON() {
    const chunks = {}; for (const [k, a] of this.sculpt) if (a.some((x) => x)) chunks[k] = i8ToB64(a);
    const frozen = {};
    for (const [k, c] of this.chunks) { const [cx, cy, cz] = k.split(',').map(Number), m0 = this.chunkMin(cx, cy, cz), m1 = m0.map((q) => q + CH * this.v); if (this.locks.some((L) => boxHit(L.min, L.max, m0, m1))) frozen[k] = c.q ? i8ToB64(c.q) : c.u; }
    return { ...this.doc, sculpt: { encoding: 'int8-delta-b64', scale: this.v / QS, chunks }, frozen };
  }
  memory() { let dense = 0, uni = 0; for (const c of this.chunks.values()) c.q ? dense++ : uni++; return { dense, uniform: uni, bytes: dense * CH * CH * CH + uni + this.sculpt.size * CH * CH * CH }; }
}
function sameChunk(a, b) { if (!a.q && !b.q) return a.u === b.u; if (!a.q || !b.q) return false; for (let i = 0; i < a.q.length; i++) if (a.q[i] !== b.q[i]) return false; return true; }
// did the samples a neighbour at offset (a,b,c) reads (the one-sample apron) change?
function borderChanged(o, n, a, b, c) {
  if (!o.q && !n.q) return o.u !== n.u;
  const g = (ch, i, j, k) => (ch.q ? ch.q[(k * CH + j) * CH + i] : ch.u);
  const rng = (s) => (s < 0 ? [0, 0] : s > 0 ? [CH - 1, CH - 1] : [0, CH - 1]);
  const [i0, i1] = rng(a), [j0, j1] = rng(b), [k0, k1] = rng(c);
  for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (g(o, i, j, k) !== g(n, i, j, k)) return true;
  return false;
}
function i8ToB64(a) { let s = ''; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
function b64ToI8(b) { const s = atob(b), a = new Int8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) << 24 >> 24; return a; }
