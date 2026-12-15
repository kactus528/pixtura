// Atmospheric sound (experiment): the forest's static acoustics, baked once when the system starts (and again when the
// population changes). Built from the same ecology the understory grows from, so sound follows the visible world:
//
//   2 m cells over the 96 m map (48 x 48):
//     h        ground height
//     canopy   crown cover overhead (0..1)
//     fol      excess attenuation at ear height, dB per metre (crowns, trunks, ferns and herbs in the way)
//     veg      understory cover (grass, fern, broadleaf)
//     zone     0 clearing, 1 trail, 2 forest, 3 dense forest (cave and structure reserved for scenes that have them)
//     wet/damp reverb send and its brightness from the surrounding stand (more trunks: a longer, darker tail)
//     sectors  for each cell, 8 world directions: how much canopy and low vegetation lies that way within 30 m
//              (wind in the trees and rustle come from where the trees are; in the glade, from its edges)
//     trees    the trees standing near each cell (creaks, perches)
//
// Runtime queries are lookups and one short march through these cells (propagate): no continuous ray casting.
// propagate() is only called when a sound starts, when a creature hears an event, and a few times a second for the
// handful of voices that are playing.
import { WIND_DIR } from '../ecology.js';

export const AC = { cell: 2, half: 48, sectors: 8, sectorR: 30, maxExcess: 24 };
export const ZONES = ['clearing', 'trail', 'forest', 'dense forest', 'cave', 'structure'];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// bilinear lookup on a 0.5 m ecology grid (n x n, origin -half)
function grid(F, arr) {
  const n = F.n, st = F.step, hf = F.half;
  return (x, z) => {
    const fx = clamp((x + hf) / st, 0, n - 1.001), fz = clamp((z + hf) / st, 0, n - 1.001), i = fx | 0, j = fz | 0, u = fx - i, w = fz - j;
    return (arr[j * n + i] * (1 - u) + arr[j * n + i + 1] * u) * (1 - w) + (arr[(j + 1) * n + i] * (1 - u) + arr[(j + 1) * n + i + 1] * u) * w;
  };
}

export function bakeAcoustics(bf, ug, population) {
  const t0 = performance.now(), F = ug.fields, G = ug.ground, n = Math.round(AC.half * 2 / AC.cell), N = n * n, cs = AC.cell;
  const sum = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] + (b ? b[i] : 0); return o; };
  const vegArr = sum(G.dens.grass, G.dens.fern); for (let i = 0; i < vegArr.length; i++) vegArr[i] += G.dens.herb[i] + (G.dens.mgrass ? G.dens.mgrass[i] : 0) + (G.dens.kinnick ? G.dens.kinnick[i] : 0);
  const s = { canopy: grid(F, F.canopy), light: grid(F, F.light), wear: grid(F, F.wear), moist: grid(F, F.moist), litter: grid(F, G.litter), moss: grid(F, G.moss),
    needles: grid(F, G.needles || new Float32Array(F.n * F.n)), grass: grid(F, sum(G.dens.grass, G.dens.mgrass)), fern: grid(F, G.dens.fern), herb: grid(F, sum(G.dens.herb, G.dens.kinnick)), veg: grid(F, vegArr) };
  const A = { n, N, cs, half: AC.half, H: bf.H, s, h: new Float32Array(N), canopy: new Float32Array(N), fol: new Float32Array(N), veg: new Float32Array(N), wear: new Float32Array(N),
    zone: new Uint8Array(N), wet: new Float32Array(N), damp: new Float32Array(N), secCan: new Float32Array(N * 8), secVeg: new Float32Array(N * 8), trees: [], near: [], insect: new Float32Array(N), hopper: new Float32Array(N) };
  const X = (i) => -AC.half + (i + 0.5) * cs;
  // trees of the current population: trunk positions, heights, crown radii
  const list = bf.trees.slice(0, Math.min(population, bf.trees.length));
  const trunks = new Float32Array(N);
  for (const t of list) {
    const pr = bf.protos[t.variant]; if (!pr) continue;
    const T = { x: t.pos[0], y: t.pos[1], z: t.pos[2], h: pr.height * t.scale, r: Math.max(0.6, (pr.radius - 0.6) * 0.8 * t.scale), log: !!t.log, conifer: pr.form === 'conifer' };
    A.trees.push(T); if (T.log) continue;
    const i = clamp(Math.floor((T.x + AC.half) / cs), 0, n - 1), j = clamp(Math.floor((T.z + AC.half) / cs), 0, n - 1); trunks[j * n + i] += 1;
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = X(i), z = X(j); let c = 0, v = 0, w = 0;
    for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) { c += s.canopy(x + dx, z + dz) / 4; v += s.veg(x + dx, z + dz) / 4; w += s.wear(x + dx, z + dz) / 4; }
    A.h[k] = bf.H(x, z); A.canopy[k] = c; A.veg[k] = clamp(v, 0, 1); A.wear[k] = w;
    // ISO 9613-2 puts dense foliage at roughly 0.02-0.12 dB/m in the mid and high bands; trunks and the understory add to it
    A.fol[k] = 0.012 + 0.07 * c + 0.05 * A.veg[k] + 0.025 * Math.min(1, trunks[k] / 2);
    // insect habitat: crickets in grass and herbs with some light; grasshoppers in sunlit grass
    A.insect[k] = clamp(1.4 * s.grass(x, z) + 0.6 * s.herb(x, z), 0, 1) * clamp(s.light(x, z) * 1.3, 0, 1) * (1 - clamp(w * 1.5, 0, 1));
    A.hopper[k] = clamp(1.6 * s.grass(x, z), 0, 1) * clamp((s.light(x, z) - 0.45) * 2.2, 0, 1) * (1 - clamp(w * 1.5, 0, 1));
  }
  // zones and reverb from the neighbourhood (radius 3 cells = 6 m for openness, 5 cells = 10 m for the reverb)
  const avg = (arr, i, j, R) => { let a = 0, c = 0; for (let b = -R; b <= R; b++) for (let q = -R; q <= R; q++) { const ii = i + q, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n || q * q + b * b > R * R) continue; a += arr[jj * n + ii]; c++; } return a / Math.max(1, c); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, open = 1 - avg(A.canopy, i, j, 3), dens = avg(A.canopy, i, j, 5), tr = avg(trunks, i, j, 5);
    A.zone[k] = open > 0.7 ? 0 : A.wear[k] > 0.4 ? 1 : dens > 0.62 ? 3 : 2;
    A.wet[k] = clamp(0.06 + 0.26 * dens + 0.12 * Math.min(1, tr / 1.2), 0, 0.5); // more stems: more scattering
    A.damp[k] = 7000 - 3600 * dens; // the tail darkens under a closed canopy
  }
  // sectors: canopy and low vegetation in each of 8 directions within 30 m, nearer counting more
  const dirs = [...Array(8)].map((_, d) => [Math.sin(d * Math.PI / 4), -Math.cos(d * Math.PI / 4)]); // 0 = -z (north), clockwise seen from above
  A.dirs = dirs;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = X(i), z = X(j);
    for (let d = 0; d < 8; d++) {
      let c = 0, v = 0, ws = 0;
      for (let r = 3; r <= AC.sectorR; r += 3) for (const sp of [-0.3, 0, 0.3]) {
        const ca = Math.cos(sp), sa = Math.sin(sp), dx = dirs[d][0] * ca - dirs[d][1] * sa, dz = dirs[d][0] * sa + dirs[d][1] * ca, wgt = 1 / (1 + r / 8);
        c += s.canopy(x + dx * r, z + dz * r) * wgt; v += s.veg(x + dx * r, z + dz * r) * wgt; ws += wgt;
      }
      A.secCan[k * 8 + d] = c / ws; A.secVeg[k * 8 + d] = v / ws;
    }
  }
  // trees within 25 m of each cell (indices), for creaks
  const big = A.trees.map((t, i) => [t, i]).filter(([t]) => !t.log && t.h > 6);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = X(i), z = X(j), L = [];
    for (const [t, ti] of big) { const d = Math.hypot(t.x - x, t.z - z); if (d < 25 && d > 3) L.push(ti); }
    A.near.push(L);
  }
  A.ms = performance.now() - t0;
  A.windDir = WIND_DIR;
  return A;
}

export const cellOf = (A, x, z) => clamp(Math.floor((z + A.half) / A.cs), 0, A.n - 1) * A.n + clamp(Math.floor((x + A.half) / A.cs), 0, A.n - 1);

// excess attenuation (dB) and a low-pass cutoff between two points: foliage along the way (sampled every 1.5 m), terrain in
// the way (a hill between: diffraction loss), and air absorption of the highs over distance. Distance itself (1/r) is
// applied by the panner, not here.
export function propagate(A, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, by - ay, dz), steps = Math.min(64, Math.max(1, Math.ceil(d / 1.5))), sl = d / steps;
  let ex = 0, block = 0;
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps, x = ax + dx * t, z = az + dz * t, c = cellOf(A, x, z);
    ex += A.fol[c] * sl;
    const lineY = ay + (by - ay) * t, g = A.h[c] + 0.3; if (g > lineY) block = Math.max(block, g - lineY);
  }
  if (block > 0) ex += Math.min(14, 5 + 7 * Math.sqrt(block));
  ex = Math.min(AC.maxExcess, ex);
  const lp = Math.min(18000, 22000 / (1 + ex / 3.5)) / (1 + d / 140);
  return { ex, lp, d };
}

// the ground under a point, as footstep surfaces: weights and the dominant one; veg = what a leg pushes through
export function surfaceAt(A, x, z) {
  const s = A.s, w = { dirt: clamp(s.wear(x, z) * 1.6, 0, 1), litter: s.litter(x, z), moss: s.moss(x, z) * 1.1, grass: clamp(s.grass(x, z) * 1.3, 0, 1), needles: s.needles(x, z) };
  let best = 'litter', bv = -1; for (const [k, v] of Object.entries(w)) if (v > bv) { bv = v; best = k; }
  if (bv < 0.08) best = 'litter';
  return { surf: best, w, veg: clamp(s.fern(x, z) * 1.2 + s.herb(x, z) * 0.8 + s.grass(x, z) * 0.4, 0, 1), dead: clamp(s.litter(x, z) * s.canopy(x, z) * 1.5, 0, 1) };
}
