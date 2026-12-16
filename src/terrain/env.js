// Environmental data layers: one interface for every grammar (trees, understory, scatter, sound, AI) to read.
// sample(name, x, y, z) -> number; grid(name) -> { data, n, step, x0, z0 } for 2D layers. Derived from the volume and generator,
// recomputed per region when the map changes (the grammars themselves are out of scope for the prototype).
import { noise2 } from './noise.js';

export const ENV_LAYERS = {
  elevation: 'Height of the generated surface (m)',
  slope: 'Steepness, 0 flat .. 1 vertical',
  curvature: 'Convex ridges > 0, concave hollows < 0',
  moisture: 'Wetness 0..1 from drainage, water distance and shade',
  drainage: 'Upstream area, log-scaled 0..1 (streams > 0.6)',
  sun: 'Direct sun exposure 0..1 (key light, from the surface normal)',
  wind: 'Exposure to the prevailing wind 0..1',
  geology: 'Stratum index (layered rock), fractional',
  soil: 'Soil depth 0..1 (thin on steep and exposed ground)',
  waterDist: 'Distance to water (m)',
  enclosure: 'Overhead cover 0..1 from the volume (caves, arches, overhangs): 3D',
};

export class EnvLayers {
  constructor(map, opt = {}) {
    this.map = map; this.step = opt.step ?? 1; this.sunDir = opt.sunDir ?? norm([0.45, 0.75, 0.35]); this.windDir = opt.wind ?? norm([1, 0, 0.3]);
    this.compute();
  }
  compute(region) {
    const t0 = performance.now(), M = this.map, s = this.step, x0 = M.min[0], z0 = M.min[2];
    const n = Math.round((M.max[0] - M.min[0]) / s) + 1, N = n * n;
    if (!this.g || this.n !== n) { this.n = n; this.x0 = x0; this.z0 = z0; this.g = {}; for (const k of Object.keys(ENV_LAYERS)) if (k !== 'enclosure') this.g[k] = new Float32Array(N); }
    const G = this.g, wy = M.gen.waterY, geo = noise2(((M.doc.generator.seed | 0) * 31) + 9);
    const i0 = region ? Math.max(0, Math.floor((region.min[0] - x0) / s)) : 0, i1 = region ? Math.min(n - 1, Math.ceil((region.max[0] - x0) / s)) : n - 1;
    const j0 = region ? Math.max(0, Math.floor((region.min[2] - z0) / s)) : 0, j1 = region ? Math.min(n - 1, Math.ceil((region.max[2] - z0) / s)) : n - 1;
    const h = (x, z) => M.heightAt(x, z);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + i * s, z = z0 + j * s, k = j * n + i, e = h(x, z);
      const gx = (h(x + s, z) - h(x - s, z)) / (2 * s), gz = (h(x, z + s) - h(x, z - s)) / (2 * s), nrm = norm([-gx, 1, -gz]);
      G.elevation[k] = e; G.slope[k] = 1 - nrm[1];
      G.curvature[k] = (4 * e - h(x + s, z) - h(x - s, z) - h(x, z + s) - h(x, z - s)) / (s * s) * 0.25;
      G.sun[k] = Math.max(0, dot(nrm, this.sunDir));
      let up = 0; for (let t = 4; t <= 20; t += 4) up = Math.max(up, h(x - this.windDir[0] * t, z - this.windDir[2] * t) - e - t * 0.15);
      G.wind[k] = clamp(0.6 - up * 0.08 + G.curvature[k] * 0.4, 0, 1);
      G.drainage[k] = clamp(Math.log2(1 + this.acc(x, z)) / 12, 0, 1);
      G.geology[k] = e / 2.5 + geo(x * 0.05, z * 0.05) * 0.8;
      G.soil[k] = clamp(1 - G.slope[k] * 2.2 - G.wind[k] * 0.3 + G.drainage[k] * 0.3, 0, 1);
    }
    // distance to water: two-pass chamfer over the whole grid (cheap at 1 m)
    const D = G.waterDist; for (let k = 0; k < N; k++) D[k] = G.elevation[k] <= wy ? 0 : 1e9;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; if (i) D[k] = Math.min(D[k], D[k - 1] + s); if (j) D[k] = Math.min(D[k], D[k - n] + s); if (i && j) D[k] = Math.min(D[k], D[k - n - 1] + s * 1.414); }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; if (i < n - 1) D[k] = Math.min(D[k], D[k + 1] + s); if (j < n - 1) D[k] = Math.min(D[k], D[k + n] + s); if (i < n - 1 && j < n - 1) D[k] = Math.min(D[k], D[k + n + 1] + s * 1.414); }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * n + i; G.moisture[k] = clamp(G.drainage[k] * 0.7 + Math.exp(-Math.min(D[k], 1e3) / 9) * 0.5 + (1 - G.sun[k]) * 0.15 - G.wind[k] * 0.1, 0, 1); }
    this.ms = performance.now() - t0; return this.ms;
  }
  acc(x, z) { const M = this.map, g = M.gen, nx = M.n[0] + 1, i = clamp(Math.round((x - M.min[0]) / M.v), 0, nx - 1), j = clamp(Math.round((z - M.min[2]) / M.v), 0, M.n[2]); return g.acc[j * nx + i]; }
  grid(name) { return { data: this.g[name], n: this.n, step: this.step, x0: this.x0, z0: this.z0 }; }
  sample(name, x, y, z) {
    if (name === 'enclosure') return this.enclosure(x, y, z);
    const a = this.g[name]; if (!a) throw new Error('unknown layer ' + name);
    const n = this.n, fx = clamp((x - this.x0) / this.step, 0, n - 1.001), fz = clamp((z - this.z0) / this.step, 0, n - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, k = j * n + i;
    return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - tz) + (a[k + n] * (1 - tx) + a[k + n + 1] * tx) * tz;
  }
  enclosure(x, y, z) { // fraction of upward rays that meet rock within 12 m
    const M = this.map, dirs = [[0, 1, 0], [0.5, 0.85, 0], [-0.5, 0.85, 0], [0, 0.85, 0.5], [0, 0.85, -0.5]]; let hit = 0;
    for (const d of dirs) { const r = M.raycast([x, y + 0.2, z], d, 12); if (r) hit += 1 - r.t / 14; }
    return hit / dirs.length;
  }
}
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
