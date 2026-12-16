// Seeded height-field generator: the base layer of the volume (ordinary terrain), plus 2D data the
// environmental layers reuse (drainage, moisture, water level). Deterministic: same seed + params = same field.
import { noise2, fbm2, ridged2, warp2, rng } from './noise.js';

export const GEN_DEFAULTS = {
  seed: 7, elevation: [0, 20], mountains: 0.5, ruggedness: 0.5, water: 0.1, erosion: 0.4, caves: 0.3, geology: 'layered', biome: 'temperate',
};
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// grid: { x0, z0, step, nx, nz } — samples at x0 + i*step
export function generateHeight(grid, P = {}, paint = []) {
  const p = { ...GEN_DEFAULTS, ...P }, { x0, z0, step, nx, nz } = grid, N = nx * nz, seed = p.seed | 0;
  const t0 = performance.now();
  const base = warp2(fbm2(noise2(seed + 1), 5), noise2(seed + 2), noise2(seed + 3), 18);
  const ridge = warp2(ridged2(noise2(seed + 4), 5), noise2(seed + 5), noise2(seed + 6), 9);
  const mask = fbm2(noise2(seed + 7), 3), detail = fbm2(noise2(seed + 8), 4);
  const [e0, e1] = p.elevation, span = e1 - e0;
  const H = new Float32Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    const hills = base(x * 0.011, z * 0.011) * 0.5 + 0.5; // [0,1] rolling land
    const m = sstep(0.55 - p.mountains * 0.6, 0.85 - p.mountains * 0.5, mask(x * 0.008, z * 0.008) * 0.5 + 0.5); // where mountains rise
    const r = ridge(x * 0.018, z * 0.018);
    const d = detail(x * 0.09, z * 0.09) * p.ruggedness;
    H[j * nx + i] = e0 + span * (0.38 * hills + 0.62 * m * r) + d * 1.4;
  }
  // constraint painting: intents that bias the generator (soft, so the result still looks generated)
  for (const c of paint) {
    const r2 = c.r * c.r;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const dx = x0 + i * step - c.p[0], dz = z0 + j * step - c.p[1], q = (dx * dx + dz * dz) / r2; if (q >= 1) continue;
      const w = (1 - q) * (1 - q), k = j * nx + i;
      if (c.kind === 'mountain') H[k] += (c.h ?? 10) * w * (0.75 + 0.25 * ridge(x0 + i * step, z0 + j * step));
      else if (c.kind === 'clearing' || c.kind === 'road') H[k] += ((c.y ?? H[k]) - H[k]) * Math.min(1, w * 2.2);
      else if (c.kind === 'river' || c.kind === 'lake') H[k] -= (c.depth ?? 2.5) * w;
    }
  }
  // erosion: thermal (talus slump) then drainage carving from flow accumulation (D8)
  const it = Math.round(p.erosion * 24), talus = step * 0.9;
  const T = new Float32Array(N);
  for (let n = 0; n < it; n++) {
    T.fill(0);
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i, h = H[k];
      for (const o of [1, -1, nx, -nx]) { const dh = h - H[k + o]; if (dh > talus) { const m = (dh - talus) * 0.12; T[k] -= m; T[k + o] += m; } }
    }
    for (let k = 0; k < N; k++) H[k] += T[k];
  }
  const { acc, down } = drainage(H, nx, nz);
  const carve = p.erosion * 0.9;
  for (let k = 0; k < N; k++) H[k] -= carve * Math.min(2.5, Math.log2(1 + acc[k]) * 0.18);
  // water level from the coverage parameter (fraction of the map under water)
  const sorted = Float32Array.from(H).sort();
  const waterY = p.water > 0 ? sorted[Math.floor(clamp(p.water, 0, 0.9) * (N - 1))] : -1e9;
  return { H, acc, down, waterY, grid, ms: performance.now() - t0, params: p };
}

// D8 flow accumulation: each cell drains to its steepest lower neighbour; acc = number of upstream cells
export function drainage(H, nx, nz) {
  const N = nx * nz, down = new Int32Array(N).fill(-1), order = new Uint32Array(N), acc = new Float32Array(N).fill(1);
  for (let k = 0; k < N; k++) order[k] = k;
  order.sort((a, b) => H[b] - H[a]);
  for (let k = 0; k < N; k++) {
    const i = k % nx, j = (k / nx) | 0; let best = 0, bk = -1;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue; const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const kk = jj * nx + ii, s = (H[k] - H[kk]) / Math.hypot(a, b); if (s > best) { best = s; bk = kk; }
    }
    down[k] = bk;
  }
  for (const k of order) if (down[k] >= 0) acc[down[k]] += acc[k];
  return { acc, down };
}

export { rng };
