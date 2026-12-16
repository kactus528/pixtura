// Surface nets (dual contouring without the QEF) over one chunk of the sparse field.
// Seams: a chunk owns the sign-changing edges whose start sample lies inside it; the cells around those edges may belong
// to a neighbour, but both chunks build those cell vertices from the same stored samples (map.qAt), so they agree exactly.
// Normals come from the field gradient, ambient occlusion and overhead enclosure from field probes.
import { CH, QS } from './field.js';
import { FLOATS, SLOT } from '../scene.js';

const P = CH + 2; // padded samples per axis: local -1 .. CH
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const CORNER = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const AO_DIRS = [[0, 1, 0], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]];

export function meshChunk(map, cx, cy, cz, opt = {}) {
  const v = map.v, I0 = cx * CH - 1, J0 = cy * CH - 1, K0 = cz * CH - 1, m0 = map.min;
  const S = new Float32Array(P * P * P);
  let neg = false, pos = false;
  for (let k = 0; k < P; k++) for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const q = map.qAt(I0 + i, J0 + j, K0 + k); S[(k * P + j) * P + i] = q; if (q < 0) neg = true; else pos = true;
  }
  if (!neg || !pos) return { data: new Float32Array(0), verts: 0, idx: new Uint32Array(0), tris: 0 };
  const C = P - 1, vid = new Int32Array(C * C * C).fill(-1), vp = [], vn = [], va = [];
  for (let k = 0; k < C; k++) for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
    let mask = 0; const c = [];
    for (let n = 0; n < 8; n++) { const o = CORNER[n], s = S[((k + o[2]) * P + j + o[1]) * P + i + o[0]]; c.push(s); if (s < 0) mask |= 1 << n; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, cnt = 0;
    for (const [a, b] of EDGES) {
      if ((c[a] < 0) === (c[b] < 0)) continue;
      const t = c[a] / (c[a] - c[b]), A = CORNER[a], B = CORNER[b];
      x += A[0] + (B[0] - A[0]) * t; y += A[1] + (B[1] - A[1]) * t; z += A[2] + (B[2] - A[2]) * t; cnt++;
    }
    const wx = m0[0] + (I0 + i + x / cnt) * v, wy = m0[1] + (J0 + j + y / cnt) * v, wz = m0[2] + (K0 + k + z / cnt) * v;
    vid[(k * C + j) * C + i] = vp.length / 3; vp.push(wx, wy, wz);
  }
  // normals, occlusion and enclosure per vertex (only vertices that a quad of this chunk will use are needed, but the count is small)
  const used = new Uint8Array(vp.length / 3), quads = [];
  const cell = (i, j, k) => vid[(k * C + j) * C + i];
  for (let k = 1; k <= CH; k++) for (let j = 1; j <= CH; j++) for (let i = 1; i <= CH; i++) {
    const s0 = S[(k * P + j) * P + i];
    for (let ax = 0; ax < 3; ax++) {
      const s1 = ax === 0 ? S[(k * P + j) * P + i + 1] : ax === 1 ? S[(k * P + j + 1) * P + i] : S[((k + 1) * P + j) * P + i];
      if ((s0 < 0) === (s1 < 0)) continue;
      let q;
      if (ax === 0) q = [cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k)];
      else if (ax === 1) q = [cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1)];
      else q = [cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k)];
      if (q.some((x) => x < 0)) continue; // cannot happen with a valid field; guards the world edge
      if (s0 >= 0) q.reverse(); // rock at the far end: flip so the face looks out of the rock
      quads.push(q); for (const x of q) used[x] = 1;
    }
  }
  const nV = vp.length / 3, N = new Float32Array(nV * 3), AO = new Float32Array(nV).fill(1);
  for (let n = 0; n < nV; n++) {
    if (!used[n]) continue;
    const x = vp[n * 3], y = vp[n * 3 + 1], z = vp[n * 3 + 2], g = map.grad(x, y, z);
    N[n * 3] = g[0]; N[n * 3 + 1] = g[1]; N[n * 3 + 2] = g[2];
    if (opt.ao === false) continue;
    let occ = 0; // near-field occlusion: probes along the normal
    for (const h of [0.35, 0.8, 1.6]) occ += Math.max(0, h - map.d(x + g[0] * h, y + g[1] * h, z + g[2] * h)) / h;
    let enc = 0; // overhead enclosure: how much of the upper hemisphere is rock within 7 m (caves, arch undersides, overhangs)
    for (const d of AO_DIRS) {
      let t = 0.6, hit = 0;
      while (t < 7) { const s = map.d(x + g[0] * 0.3 + d[0] * t, y + g[1] * 0.3 + d[1] * t, z + g[2] * 0.3 + d[2] * t); if (s < 0.05) { hit = 1 - t / 9; break; } t += Math.max(0.4, s); }
      enc += hit;
    }
    enc /= AO_DIRS.length;
    AO[n] = Math.max(0.25, (1 - occ * 0.2) * (1 - 0.7 * enc)); // caves dark but readable
  }
  // shared vertices (only those a quad of this chunk uses) + local triangle indices
  const remap = new Int32Array(nV).fill(-1); let nu = 0; for (let n = 0; n < nV; n++) if (used[n]) remap[n] = nu++;
  const out = new Float32Array(nu * FLOATS);
  for (let n = 0; n < nV; n++) {
    if (remap[n] < 0) continue; let o = remap[n] * FLOATS;
    out[o++] = vp[n * 3]; out[o++] = vp[n * 3 + 1]; out[o++] = vp[n * 3 + 2];
    out[o++] = N[n * 3]; out[o++] = N[n * 3 + 1]; out[o++] = N[n * 3 + 2];
    out[o++] = 1; out[o++] = 0; out[o++] = 0; out[o++] = 0; out[o++] = 0; out[o++] = -1;
    out[o++] = vp[n * 3]; out[o++] = -vp[n * 3 + 2];
    out[o++] = 499; out[o++] = 499; out[o++] = 999; out[o++] = 999;
    out[o++] = SLOT.TERRAIN; out[o++] = AO[n]; out[o++] = 0.5;
  }
  const idx = new Uint32Array(quads.length * 6); let k = 0;
  const d2 = (a, b) => { const dx = vp[a * 3] - vp[b * 3], dy = vp[a * 3 + 1] - vp[b * 3 + 1], dz = vp[a * 3 + 2] - vp[b * 3 + 2]; return dx * dx + dy * dy + dz * dz; };
  for (const [a, b, c, d] of quads) { // split along the shorter diagonal
    const A = remap[a], B = remap[b], C2 = remap[c], D = remap[d];
    if (d2(a, c) <= d2(b, d)) { idx[k++] = A; idx[k++] = B; idx[k++] = C2; idx[k++] = A; idx[k++] = C2; idx[k++] = D; }
    else { idx[k++] = A; idx[k++] = B; idx[k++] = D; idx[k++] = B; idx[k++] = C2; idx[k++] = D; }
  }
  return { data: out, verts: nu, idx, tris: quads.length * 2 };
}
export { QS };
