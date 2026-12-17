// The walking floor of a volumetric map: the one surface people and zombies walk on, as a height field.
//
// The arcade's systems (navigation, hearing, sight, gore, the player's feet) all ask one question, H(x, z): where is the
// ground here? On a volume map a column can hold several surfaces (the ravine floor and the arch over it, a cave floor and
// the hill above). The floor layer answers with the surface you would reach by walking from the start:
//
//   surfaces   per 0.5 m column (the map's own sample lattice: no interpolation across samples sideways), every place
//              where rock below meets air above, with the headroom to the next rock overhead (Infinity under open sky).
//              A surface with less than `head` metres of air is not standable.
//   flood      from the start, over surfaces: a neighbouring column's surface is reached when the step is at most `step`
//              metres (0.5 m apart: a slope of 1.5) and the gap between them has headroom. This walks into caves and
//              tunnels and under arches, and never onto an arch top or a ledge you cannot climb to.
//   choice     a column reached on two levels (a hill over a tunnel) keeps the higher one, unless it lies in one of the
//              `under` boxes ({ min: [x, z], max: [x, z] }), where the stage is played below and the lower one wins.
//   layers     h (the floor; unreached columns keep their top surface, so distant ground still has a height), ceil (the
//              rock over the floor, Infinity in the open), reach (1 where the flood got to).
//
// Sight and bullets use ceil: a line between two points is clear of the rock when it stays between h and ceil along the way,
// which is exact for anything standing on this floor. Walls are left to the volume itself (map.collide).
import { CH } from './field.js';

export function floorLayer(map, seed, opt = {}) {
  const t0 = performance.now(), half = opt.half ?? 48, cs = opt.step ?? 0.5, n = Math.round(half * 2 / cs) + 1, N = n * n;
  const head = opt.head ?? 1.9, step = opt.maxStep ?? 0.75, v = map.v, y0 = map.min[1], J1 = map.nc[1] * CH - 1;
  // surfaces per column, packed: start index per column, then [floor y, ceiling y] pairs (top surface first)
  const S0 = new Int32Array(N + 1), sy = [], cy = [];
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
    const c = k * n + i, x = -half + i * cs, z = -half + k * cs, I = Math.round((x - map.min[0]) / v), K = Math.round((z - map.min[2]) / v);
    S0[c] = sy.length; let ceil = Infinity, qa = map.qAt(I, J1, K);
    for (let J = J1 - 1; J >= 0; J--) {
      const q = map.qAt(I, J, K);
      if (q <= 0 && qa > 0) { const y = y0 + (J + q / (q - qa)) * v; sy.push(y); cy.push(ceil); } // rock below, air above: a floor
      else if (q > 0 && qa <= 0) ceil = y0 + (J + q / (q - qa)) * v; // air below, rock above: the ceiling of the next floor down
      qa = q;
    }
  }
  S0[N] = sy.length;
  const h = new Float32Array(N), ceil = new Float32Array(N).fill(Infinity), reach = new Uint8Array(N), pick = new Int32Array(N).fill(-1);
  for (let c = 0; c < N; c++) h[c] = S0[c + 1] > S0[c] ? sy[S0[c]] : y0; // the top surface until the flood says otherwise
  // the flood runs over surfaces, not columns: a column can be reached on two levels (a hill over a tunnel)
  const at = (x, z) => [Math.max(0, Math.min(n - 1, Math.round((x + half) / cs))), Math.max(0, Math.min(n - 1, Math.round((z + half) / cs)))];
  const ok = (s) => cy[s] - sy[s] >= head, M = sy.length, got = new Uint8Array(M), queue = new Int32Array(M), col = new Int32Array(M);
  for (let c = 0; c < N; c++) for (let s = S0[c]; s < S0[c + 1]; s++) col[s] = c;
  let qh = 0, qt = 0;
  for (const p of opt.seeds || [seed]) {
    const [i, k] = at(p[0], p[2]), c = k * n + i; let b = -1, bd = Infinity;
    for (let s = S0[c]; s < S0[c + 1]; s++) if (ok(s) && Math.abs(sy[s] - p[1]) < bd) { bd = Math.abs(sy[s] - p[1]); b = s; }
    if (b >= 0 && !got[b]) { got[b] = 1; queue[qt++] = b; }
  }
  while (qh < qt) {
    const s0 = queue[qh++], c = col[s0], i = c % n, k = (c / n) | 0, y = sy[s0];
    for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, kk = k + dk; if (ii < 0 || kk < 0 || ii >= n || kk >= n) continue;
      const q = kk * n + ii;
      for (let s = S0[q]; s < S0[q + 1]; s++) if (!got[s] && ok(s) && Math.abs(sy[s] - y) <= step && Math.min(cy[s], cy[s0]) - Math.max(sy[s], y) >= head) { got[s] = 1; queue[qt++] = s; }
    }
  }
  // one surface per column: the highest one reached, or the lowest inside an `under` box (where the stage is played below)
  const under = opt.under || [];
  for (let c = 0; c < N; c++) {
    const x = -half + (c % n) * cs, z = -half + ((c / n) | 0) * cs, low = under.some((b) => x >= b.min[0] && x <= b.max[0] && z >= b.min[1] && z <= b.max[1]);
    for (let s = S0[c]; s < S0[c + 1]; s++) if (got[s]) { pick[c] = s; reach[c] = 1; if (!low) break; }
  }
  let reached = 0, covered = 0;
  for (let c = 0; c < N; c++) if (reach[c]) { reached++; h[c] = sy[pick[c]]; ceil[c] = cy[pick[c]]; if (isFinite(ceil[c])) covered++; }
  const samp = (A) => (x, z) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x + half) / cs)), fz = Math.max(0, Math.min(n - 1.001, (z + half) / cs)), i = fx | 0, k = fz | 0, tx = fx - i, tz = fz - k, c = k * n + i;
    const a = A[c], b = A[c + 1], d = A[c + n], e = A[c + n + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (d * (1 - tx) + e * tx) * tz;
  };
  const H = samp(h);
  // the ceiling: nearest column (Infinity does not interpolate), the lowest of the four around the point (conservative)
  const C = (x, z) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x + half) / cs)), fz = Math.max(0, Math.min(n - 1.001, (z + half) / cs)), c = (fz | 0) * n + (fx | 0);
    return Math.min(ceil[c], ceil[c + 1], ceil[c + n], ceil[c + n + 1]);
  };
  const R = (x, z) => { const [i, k] = at(x, z); return reach[k * n + i]; };
  return { n, cs, half, h, ceil, reach, H, C, R, reached, covered, surfaces: sy.length, ms: performance.now() - t0 };
}
