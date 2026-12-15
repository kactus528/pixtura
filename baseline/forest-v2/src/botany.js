// Pixtura botanical grammar: hierarchical growth of a single broadleaf tree.
//   roots -> trunk -> primary limbs -> secondary branches -> twigs
//   -> foliage MASSES (one per primary limb) -> CLUMPS (per twig) -> TUFTS (leaf clusters)
// Every level is derived from the one above it: limbs inherit the trunk's lean and gnarl, twig tips
// decide where clumps grow, clumps belong to the mass of their primary limb and tufts carry that
// mass's normal so the shader can light the MASS first and the cluster second.
// The generator is species-agnostic data -> geometry; the "oak" is only a parameter set.
import { v3, rng, vnoise, smooth } from './math.js';
import { Builder, SLOT, WORLD, buildSiteEnv, bakeEmphasis } from './scene.js';
import { growConifer, growConiferFoliage, emitSprays, growLog } from './conifer.js';

export const TREE_PARAMS = {
  seed: 7,
  trunkHeight: 3.4, trunkRadius: 0.42, lean: 0.12, gnarl: 0.4, flare: 0.7, roots: 6,
  primaries: 6, branchAngle: 0.9, levels: 3, lengthRatio: 0.62, droop: 0.3, spread: 4.4,
  canopyDensity: 0.8, clusterSize: 0.36, silhouette: 0.6,
  leafDensity: 0.85, leafSize: 0.4, // approach D: leaf clusters per volume, card size (m)
  approach: 'D', // 'original' | 'A' | 'B' | 'C' | 'D'
};
export const TREE_RANGES = {
  seed: [1, 99, 1], trunkHeight: [2, 5.5, 0.1], trunkRadius: [0.2, 0.7, 0.01], lean: [0, 0.4, 0.01], gnarl: [0, 1, 0.01],
  flare: [0, 1.5, 0.05], roots: [0, 10, 1], primaries: [2, 9, 1], branchAngle: [0.4, 1.4, 0.01], levels: [1, 4, 1],
  lengthRatio: [0.4, 0.85, 0.01], droop: [0, 1, 0.01], spread: [2.5, 6.5, 0.1], canopyDensity: [0.2, 1, 0.01],
  clusterSize: [0.18, 0.7, 0.01], silhouette: [0, 1, 0.01], leafDensity: [0.3, 2.5, 0.05], leafSize: [0.16, 0.6, 0.01],
};

const GOLD = 2.39996;
export function treeGround(x, z) { return 1.0 + 0.14 * vnoise(x / 4.5 + 11.3, z / 4.5 + 4.1) + 0.06 * vnoise(x / 1.7, z / 1.7); }
const n3 = (p, s, o) => [vnoise(p[0] * s + o, p[2] * s + p[1] * 0.7 * s) - 0.5, vnoise(p[1] * s + o + 17, p[0] * s - 3) - 0.5, vnoise(p[2] * s + o + 31, p[1] * s + 9) - 0.5];
function perp(d) { const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; return v3.norm(v3.cross(d, a)); }
function rotAxis(v, k, a) { // Rodrigues
  const c = Math.cos(a), s = Math.sin(a), kv = v3.cross(k, v), kd = v3.dot(k, v);
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
}

// ------------------------------------------------------------------ 1. skeleton
// A branch is a polyline with radii. Growth integrates direction with gnarl noise, phototropism
// (up + outward toward the crown envelope) and gravity droop that grows with distance from the trunk.
export function growSkeleton(p, origin = [0, 0, 0]) {
  if (p.form === 'conifer') return growConifer(p, origin);
  if (p.form === 'log') return growLog(p, origin);
  const r = rng(p.seed * 7919 + 13);
  const g0 = treeGround(origin[0], origin[2]);
  const branches = [];
  const crownC = [origin[0], g0 + p.trunkHeight + p.spread * 0.55, origin[2]];
  const step = 0.3;
  function grow(start, dir, len, r0, level, primary, parent, rEnd = 0.25) {
    const pts = [start], rad = [r0];
    let d = v3.norm(dir), pos = start;
    const n = Math.max(2, Math.ceil(len / step));
    const off = r() * 100;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const nz = n3(pos, 0.55, off);
      const out = v3.sub(pos, crownC); out[1] = 0;
      const outN = v3.len(out) > 0.01 ? v3.norm(out) : [0, 0, 0];
      const trop = level === 0 ? 0.05 : 0.06 * (1 - t);
      d = v3.norm(v3.add(d, v3.add(v3.scale(nz, p.gnarl * (level === 0 ? 0.35 : 0.7)),
        v3.add([0, trop - p.droop * 0.09 * level * t, 0], v3.scale(outN, level > 0 ? 0.04 : 0)))));
      pos = v3.add(pos, v3.scale(d, len / n));
      pts.push(pos); rad.push(r0 * (1 - (1 - rEnd) * Math.pow(t, 0.8)));
    }
    const b = { pts, rad, level, primary, parent, len };
    branches.push(b);
    return b;
  }
  // trunk with lean; base flare added in the mesh (radius profile) so it stays a single smooth surface
  const leanA = r() * Math.PI * 2;
  const tDir = v3.norm([Math.cos(leanA) * p.lean, 1, Math.sin(leanA) * p.lean]);
  const trunk = grow([origin[0], g0 - 0.35, origin[2]], tDir, p.trunkHeight + 0.35, p.trunkRadius, 0, -1, -1, 0.62);
  trunk.flare = p.flare;
  const children = (b, count, tMin, tMax, angle, lenK, level) => {
    const az0 = r() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      const t = tMin + (tMax - tMin) * (count === 1 ? 0.5 : k / (count - 1)) + (r() - 0.5) * 0.08;
      const fi = Math.min(b.pts.length - 2, Math.floor(t * (b.pts.length - 1)));
      const ft = t * (b.pts.length - 1) - fi;
      const base = v3.lerp(b.pts[fi], b.pts[fi + 1], ft);
      const bd = v3.norm(v3.sub(b.pts[fi + 1], b.pts[fi]));
      const pr = b.rad[fi] * (1 - ft) + b.rad[fi + 1] * ft;
      let d = rotAxis(bd, perp(bd), angle * (0.8 + r() * 0.4));
      d = rotAxis(d, bd, az0 + k * GOLD + (r() - 0.5) * 0.4);
      if (level === 1) { // primary limbs: spread outward and up (oak: wide, low-angled limbs)
        const hz = v3.norm([d[0], 0, d[2]]);
        d = v3.norm(v3.add(v3.scale(hz, Math.sin(angle)), [0, Math.cos(angle) + 0.15, 0]));
      }
      const L = (level === 1 ? p.spread * (0.85 + 0.3 * r()) * (1.05 - 0.35 * t) : b.len * lenK * (1.1 - 0.5 * t) * (0.8 + 0.4 * r()));
      const r0 = Math.max(0.025, pr * (level === 1 ? 0.62 : 0.66));
      const c = grow(base, d, L, r0, level, level === 1 ? branches.length : b.primary, b, 0.3);
      if (level === 1) c.primary = branches.indexOf(c);
      if (level < p.levels) children(c, level === 1 ? 4 : 3, 0.35, 0.95, p.branchAngle * 0.75, p.lengthRatio, level + 1);
    }
  };
  // primaries: from the upper trunk; the trunk's own top continues as one more limb (leader)
  children(trunk, p.primaries, 0.62, 0.97, p.branchAngle, 1, 1);
  // leader: the trunk's own continuation fills the top of the crown
  {
    const top = trunk.pts[trunk.pts.length - 1];
    const lead = grow(top, v3.norm(v3.add(tDir, [(r() - 0.5) * 0.4, 0.5, (r() - 0.5) * 0.4])), p.spread * 0.7, trunk.rad[trunk.rad.length - 1] * 0.85, 1, -1, trunk, 0.3);
    lead.primary = branches.indexOf(lead);
    if (p.levels > 1) children(lead, 4, 0.3, 0.95, p.branchAngle * 0.75, p.lengthRatio, 2);
  }
  // roots: radial, hugging then diving into the ground (they read as flare + surface roots)
  for (let k = 0; k < p.roots; k++) {
    const a = k * (Math.PI * 2 / p.roots) + r() * 0.5;
    const d = [Math.cos(a), 0, Math.sin(a)];
    const pts = [], rad = [];
    const L = 1.0 + r() * 1.1, n = 8, rr = p.trunkRadius * (0.45 + r() * 0.2);
    for (let i = 0; i <= n; i++) {
      const t = i / n, s = p.trunkRadius * 0.4 + t * L;
      const x = origin[0] + d[0] * s + (vnoise(a * 3 + t * 2, 5) - 0.5) * 0.3 * t, z = origin[2] + d[2] * s + (vnoise(a * 3 + t * 2, 9) - 0.5) * 0.3 * t;
      const rad_ = rr * (1 - 0.8 * t);
      pts.push([x, treeGround(x, z) + rad_ * (0.55 - 1.4 * t * t) + (1 - t) * 0.12, z]); rad.push(rad_);
    }
    branches.push({ pts, rad, level: 0, primary: -1, parent: trunk, len: L, root: true });
  }
  return { branches, crownC, g0, origin };
}

// ------------------------------------------------------------------ 2. bark mesh
// generalized cylinders with parallel-transport frames. u = arc length (grain runs along growth),
// v = angle * radius (world-scale texels around), so bark fissures follow the limb and never stretch.
export function barkMesh(b, br, slot, sidesK = 1) { // sidesK < 1: fewer sides for distant geometry (same texture mapping)
  const sides = Math.max(3, Math.round((br.sides ?? ([10, 8, 6, 5, 4][Math.min(br.level, 4)] + (br.root ? -2 : 0))) * sidesK));
  const P = br.pts, n = P.length;
  let T0 = v3.norm(v3.sub(P[1], P[0])), Nf = perp(T0);
  const rings = [];
  let u = 0;
  for (let i = 0; i < n; i++) {
    const T = v3.norm(v3.sub(P[Math.min(i + 1, n - 1)], P[Math.max(i - 1, 0)]));
    Nf = v3.norm(v3.sub(Nf, v3.scale(T, v3.dot(Nf, T)))); // parallel transport
    const Bf = v3.cross(T, Nf);
    if (i > 0) u += v3.len(v3.sub(P[i], P[i - 1]));
    let rad = br.rad[i];
    if (br.flare) { const h = u; rad *= 1 + br.flare * Math.exp(-Math.max(h - 0.35, 0) / 0.45); }
    const ring = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      // buttress lobes on the flared trunk base; slight irregular cross-section elsewhere
      let rr = rad * (1 + 0.08 * Math.sin(a * 3 + i * 0.4) * (br.level <= 1 ? 1 : 0));
      if (br.flare) rr *= 1 + 0.22 * Math.max(0, Math.cos(a * 5)) * Math.exp(-Math.max(u - 0.35, 0) / 0.6);
      const dir = v3.add(v3.scale(Nf, Math.cos(a)), v3.scale(Bf, Math.sin(a)));
      ring.push({ p: v3.add(P[i], v3.scale(dir, rr)), n: dir, t: T, b: v3.norm(v3.cross(dir, T)), uv: [u, a * Math.max(rad, 0.05)] });
    }
    rings.push(ring);
  }
  const seed = (br.pts[0][0] * 7.13 + br.pts[0][2] * 3.7) % 1;
  // fixed surface-texture extent (baked experiment): u spans [0, length], v spans [0, 2*pi*max radius]
  let vmax = 0; for (const rg of rings) vmax = Math.max(vmax, rg[rg.length - 1].uv[1]);
  if (b.surf) b.surf.push({ start: b.count, end: b.count + (n - 1) * sides * 6, umax: u, vmax });
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const q = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
    for (const j of [0, 1, 2, 0, 2, 3]) {
      const v = q[j];
      // T = growth direction, B = around: the art-texel grid aligns with the grain
      b.v(v.p, v.n, v.t, v.b, v.uv, [499, 499], [999, 999], slot, 1, Math.abs(seed));
    }
  }
}

// ------------------------------------------------------------------ 3. foliage hierarchy
// masses (per primary limb) -> clumps (per twig tip) -> tufts (leaf clusters)
export function growFoliage(p, sk) {
  if (p.form === 'conifer') return growConiferFoliage(p, sk);
  if (p.form === 'log') return { tips: [], masses: [], clumps: [], tufts: [], sprays: [] };
  const r = rng(p.seed * 104729 + 3);
  const tips = [];
  for (const br of sk.branches) {
    if (br.root || br.level === 0) continue;
    const terminal = br.level >= p.levels;
    if (!terminal && br.level < p.levels - 1) continue;
    // twigs: the outer part of last-level branches and the tips of the level above
    const n = br.pts.length;
    for (let i = Math.floor(n * (terminal ? 0.35 : 0.8)); i < n; i += terminal ? 2 : 3) {
      const d = v3.norm(v3.sub(br.pts[Math.min(i + 1, n - 1)], br.pts[Math.max(i - 1, 0)]));
      tips.push({ p: br.pts[i], d, primary: br.primary });
    }
  }
  // masses: centroid of each primary limb's tips, pushed outward so the mass reads as a dome
  const massMap = new Map();
  for (const t of tips) { const m = massMap.get(t.primary) || { c: [0, 0, 0], k: 0 }; m.c = v3.add(m.c, t.p); m.k++; massMap.set(t.primary, m); }
  for (const m of massMap.values()) m.c = v3.scale(m.c, 1 / m.k);
  const cc = sk.crownC;
  const clumps = [], tufts = [];
  const cs = p.clusterSize;
  for (const t of tips) {
    const m = massMap.get(t.primary);
    const cpos = v3.add(t.p, v3.scale(t.d, cs * 0.8));
    // coherent negative space: low-frequency 3D noise carves whole holes through the canopy
    const hole = vnoise(cpos[0] * 0.42 + cpos[1] * 0.3 + 5.1, cpos[2] * 0.42 - cpos[1] * 0.21 + 2.3);
    if (hole < (1 - p.canopyDensity) * 0.75) continue;
    const massN = v3.norm(v3.add(v3.scale(v3.norm(v3.sub(cpos, m.c)), 0.62), v3.scale(v3.norm(v3.sub(cpos, cc)), 0.38)));
    const out = v3.norm(v3.add(massN, v3.scale(t.d, 0.5)));
    const clump = { c: cpos, massN, out, r: cs * 2.0, primary: t.primary };
    clumps.push(clump);
    const k = 2 + Math.round(p.canopyDensity * 4 + r() * 1.5);
    for (let i = 0; i < k; i++) {
      let o = [r() - 0.5, r() - 0.5, r() - 0.5];
      if (v3.dot(o, out) < -0.1) o = v3.sub(o, v3.scale(out, 2 * v3.dot(o, out))); // outward hemisphere
      const rad = cs * (0.7 + r() * 0.55);
      const pos = v3.add(cpos, v3.add(v3.scale(o, cs * 2.2), v3.scale(out, cs * 0.35)));
      tufts.push({ p: pos, r: rad, massN, clump, seed: r() });
    }
    // silhouette complexity: stray tufts poke beyond the clump on the outward side (broken outline)
    if (r() < p.silhouette * 0.85) {
      const e = v3.norm(v3.add(out, [r() - 0.5, (r() - 0.3) * 0.8, r() - 0.5]));
      tufts.push({ p: v3.add(cpos, v3.scale(e, cs * (2.2 + r() * 1.6 * p.silhouette))), r: cs * (0.45 + r() * 0.3), massN, clump, seed: r(), stray: true });
    }
  }
  // occlusion per tuft: neighbours in its outward/up half-space shade it (dark core, lit fringe)
  const R2 = (cs * 4.5) ** 2;
  for (const a of tufts) {
    let occ = 0;
    const up = v3.norm(v3.add(a.massN, [0, 0.6, 0]));
    for (const b of tufts) {
      if (a === b) continue;
      const d = v3.sub(b.p, a.p), dd = v3.dot(d, d);
      if (dd > R2) continue;
      const f = v3.dot(d, up) / Math.sqrt(dd + 1e-6);
      if (f > 0.1) occ += f * (1 - dd / R2);
    }
    const depth = v3.len(v3.sub(a.p, cc)) / (p.spread * 0.95);
    a.occ = 0.4 + 0.6 * Math.max(0, Math.min(1, 1.05 - occ * 0.12)) * (0.5 + 0.5 * smooth(0.3, 0.95, depth));
  }
  return { tips, masses: [...massMap.values()], clumps, tufts };
}

const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3.norm);
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return { V, F };
})();

// C: volumetric tufts. Smooth-normal icosahedra; face.xyz carries the MASS normal so the shader can
// light the mass first and let the tuft's own roundness through only as much as `relief` allows.
function emitTuftsC(b, fol, slot) {
  for (const tf of fol.tufts) {
    const r = rng(Math.floor(tf.seed * 1e6) + 1);
    const P = ICO.V.map((v) => { const j = 1 + (r() - 0.5) * 0.35; return v3.add(tf.p, [v[0] * tf.r * j, v[1] * tf.r * j * 0.8, v[2] * tf.r * j]); });
    for (const f of ICO.F) {
      const fn = v3.norm(v3.cross(v3.sub(P[f[1]], P[f[0]]), v3.sub(P[f[2]], P[f[0]])));
      let T = v3.cross([0, 1, 0], fn); if (v3.len(T) < 0.2) T = [1, 0, 0]; T = v3.norm(T);
      const B = v3.norm(v3.cross(fn, T));
      for (const i of f) b.v(P[i], ICO.V[i], T, B, [v3.dot(P[i], T), v3.dot(P[i], B)], [tf.massN[0], tf.massN[1]], [tf.massN[2], 2.0], slot, tf.occ, tf.seed);
    }
  }
}
// B: crossed cards per clump, each carrying an authored leaf-cluster mask (alpha-tested texel by
// texel, including in the shadow pass). face = (centre, -radius) flags a card for every pass.
function emitCardsB(b, fol, slot) {
  for (const c of fol.clumps) {
    const r = rng(Math.floor((c.c[0] * 31.7 + c.c[2] * 17.3 + c.c[1] * 5.1) * 1000) >>> 0);
    const rad = c.r * 1.05;
    const n0 = c.out, a0 = perp(n0), a1 = v3.cross(n0, a0);
    const normals = [n0, v3.norm(v3.add(a0, v3.scale(n0, 0.3))), v3.norm(v3.add(a1, v3.scale(n0, 0.3)))];
    for (const nrm of normals) {
      const T = perp(nrm), B = v3.cross(nrm, T);
      const rot = r() * Math.PI;
      const Tr = v3.add(v3.scale(T, Math.cos(rot)), v3.scale(B, Math.sin(rot))), Br = v3.cross(nrm, Tr);
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => v3.add(c.c, v3.add(v3.scale(Tr, x * rad), v3.scale(Br, y * rad))));
      const occ = Math.max(0.3, Math.min(1, 0.5 + 0.5 * v3.dot(c.massN, [0, 1, 0]) + 0.25));
      for (const j of [0, 1, 2, 0, 2, 3]) {
        const uv = [v3.dot(v3.sub(q[j], c.c), Tr), v3.dot(v3.sub(q[j], c.c), Br)];
        b.v(q[j], c.massN, Tr, Br, uv, [c.c[0], c.c[1]], [c.c[2], -rad], slot, occ, r());
      }
    }
  }
}
// A: the existing foliage grammar on the improved structure: one jittered blob per clump
function emitBlobsA(b, fol, slot) {
  for (const c of fol.clumps) b.blob(c.c, c.r * 0.95, slot, { subdiv: 1, jitter: 0.2, smooth: true, scale: [1, 0.8, 1], seedInt: Math.floor(c.c[0] * 1000 + c.c[2] * 37) >>> 0 });
}
// Original: the castle scene's tree recipe (trunk cylinder + 3-4 foliage ellipsoids)
function emitOriginal(b, x, z) {
  const y = treeGround(x, z), s = 1.25, r = rng(99);
  b.cylinder([x, 0, z], 0.45 * s, y - 0.3, y + 4.2 * s, 9, SLOT.BARK, { vertGrain: true });
  const n = 3 + (r() > 0.5 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const a = k * 2.1 + r(), rr = (2.1 + r() * 0.7) * s;
    b.blob([x + Math.cos(a) * 0.9 * s, y + 4.6 * s + (k % 2) * 0.8, z + Math.sin(a) * 0.9 * s], rr, SLOT.FOLIAGE, { subdiv: 1, jitter: 0.18, smooth: true, scale: [1, 0.8, 1], seedInt: 11 + k });
  }
}

// D: the tufts become INVISIBLE VOLUMES; leaf clusters grow inside them as instanced cards carrying
// authored pixel-art sprites. Cards are irregularly oriented, stems point back into the volume, and they
// thin toward the inside so light and background pass through. Shading uses a baked mass-coherent normal.
// Instance layout (16 floats): centre.xyz, size | T.xyz, uvOffset | B.xyz, occlusion | N.xyz, sprite + seed
export function emitLeavesD(fol, p, out) {
  if (p.form === 'conifer') return emitSprays(fol, p, out);
  if (p.form === 'log') return;
  const r = rng(p.seed * 7907 + 5);
  const area = (rad) => 4 * Math.PI * rad * rad;
  for (const tf of fol.tufts) {
    const n = Math.max(1, Math.round(p.leafDensity * 0.6 * area(tf.r) / (p.leafSize * p.leafSize)));
    const out0 = tf.clump.out;
    for (let i = 0; i < n; i++) {
      let d = v3.norm([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]);
      if (v3.dot(d, out0) < -0.3 && r() < 0.6) d = v3.sub(d, v3.scale(out0, 2 * v3.dot(d, out0))); // mostly on the outer shell
      const rr = tf.r * (0.45 + 0.55 * Math.sqrt(r()));
      const c = v3.add(tf.p, [d[0] * rr, d[1] * rr * 0.85, d[2] * rr]);
      const nrm = v3.norm(v3.add(v3.add(v3.scale(d, 0.5), v3.scale(tf.massN, 0.3)), [r() * 1.8 - 0.9, r() * 1.8 - 0.9, r() * 1.8 - 0.9]));
      // the sprite's stem (bottom) points back into the volume: leaves grow outward from their twig
      let up = v3.sub(d, v3.scale(nrm, v3.dot(d, nrm)));
      up = v3.len(up) < 0.1 ? perp(nrm) : v3.norm(up);
      const tw = (r() - 0.5) * 1.4; let B = v3.norm(v3.add(v3.scale(up, Math.cos(tw)), v3.scale(v3.cross(nrm, up), Math.sin(tw))));
      let T = v3.cross(B, nrm); if (r() < 0.5) T = v3.scale(T, -1); // mirrored half of the time
      const sh = v3.norm(v3.add(v3.scale(tf.massN, 0.7), v3.scale(d, 0.3)));
      const occ = Math.min(1, tf.occ * (0.8 + 0.2 * rr / tf.r));
      // stray/silhouette tufts favour single leaves and small pairs; the body favours full clusters
      const spr = tf.stray ? [4, 7, 1, 6][Math.floor(r() * 4)] : [0, 1, 2, 3, 5, 6, 0, 5][Math.floor(r() * 8)];
      const size = p.leafSize * (0.8 + 0.45 * r());
      out.push(c[0], c[1], c[2], size, T[0], T[1], T[2], (out.length / 16 % 256) * 64, B[0], B[1], B[2], occ, sh[0], sh[1], sh[2], spr + r() * 0.99);
    }
  }
}

// one tree into a builder (reusable: the lab places one, the scalability test places many)
export function emitTree(b, p, origin = [0, 0, 0], leaves = null) {
  if (p.approach === 'original') { emitOriginal(b, origin[0], origin[2]); return { tufts: 0, clumps: 0 }; }
  const sk = growSkeleton(p, origin);
  for (const br of sk.branches) barkMesh(b, br, SLOT.BARK);
  const fol = growFoliage(p, sk);
  if (p.approach === 'A') emitBlobsA(b, fol, SLOT.FOLIAGE);
  else if (p.approach === 'B') emitCardsB(b, fol, SLOT.FOLIAGE);
  else if (p.approach === 'D') { const n0 = leaves.length; emitLeavesD(fol, p, leaves); fol.leafCards = (leaves.length - n0) / 16; }
  else emitTuftsC(b, fol, SLOT.FOLIAGE);
  return { leafCards: fol.leafCards || 0, tufts: fol.tufts.length, clumps: fol.clumps.length, branches: sk.branches.length, crownC: sk.crownC };
}

// ------------------------------------------------------------------ Tree Lab scene
// Neutral, quiet ground; no water, fire, architecture or other plants. Slot bindings per approach.
export const TREE_SLOTS = {
  original: { BARK: 'bark', FOLIAGE: 'oak', GRASS: 'lawn' },
  A: { BARK: 'bark', FOLIAGE: 'oak', GRASS: 'lawn' },
  B: { BARK: 'oakBark', FOLIAGE: 'oakCards', GRASS: 'lawn' },
  C: { BARK: 'oakBark', FOLIAGE: 'oakTufts', GRASS: 'lawn' },
  D: { BARK: 'oakBark', FOLIAGE: 'oakLeaves', GRASS: 'lawn' },
};
export const TREE_PRESETS = {
  front: { pos: [0, 3.2, 13.5], yaw: 0, pitch: 0.12 },
  side: { pos: [12.5, 2.4, 5.5], yaw: 1.16, pitch: 0.16 },
  under: { pos: [2.6, 1.9, 3.4], yaw: 0.6, pitch: 0.75 },
  high: { pos: [-9.5, 9.5, 9.5], yaw: -0.78, pitch: -0.32 },
};
function buildGround(b, ext = 30) {
  const N = 60, S = ext * 2 / N, H = treeGround;
  const nrm = (x, z) => v3.norm([H(x - 0.5, z) - H(x + 0.5, z), 1, H(x, z - 0.5) - H(x, z + 0.5)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -ext + i * S, z0 = -ext + j * S, x1 = x0 + S, z1 = z0 + S;
    const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, H(x, z), z]);
    const ns = p.map((q) => nrm(q[0], q[2]));
    for (const k of [0, 3, 2, 0, 2, 1]) b.v(p[k], ns[k], [1, 0, 0], [0, 0, -1], [p[k][0], -p[k][2]], [499, 499], [999, 999], SLOT.TERRAIN, 1, 0.5);
  }
}
// ------------------------------------------------------------------ fixed surface-texture layout (baked experiment)
// One mipmapped atlas; mip level k holds art level L = k - 2 (bark, 64 texels/m at mip 0) or leaf sprite level k.
// Leaf card i owns the 16x16 cell (i % LEAF_COLS, i / LEAF_COLS) at mip 0 (its address IS its instance index);
// each branch owns a rectangle aligned to 32 texels (so it stays aligned down to mip 5), assigned here at build time.
export const SURF = { size: 2048, leafCols: 128, barkTpm: 64, align: 32 };
export function layoutSurfaces(surf, count, leafCount) {
  const { size, leafCols, barkTpm, align } = SURF;
  const leafRows = Math.ceil(leafCount / leafCols), y0 = Math.ceil(leafRows * 16 / align) * align;
  const rects = surf.map((r, i) => ({ i, w: Math.ceil((Math.floor(r.umax * barkTpm) + 2) / align) * align, h: Math.ceil((Math.floor(r.vmax * barkTpm) + 2) / align) * align }));
  const order = rects.slice().sort((a, c) => c.h - a.h);
  let x = 0, y = y0, rowH = 0, ok = true, used = leafCount * 256;
  for (const r of order) { // shelf packing
    if (x + r.w > size) { x = 0; y += rowH; rowH = 0; }
    r.x = x; r.y = y; x += r.w; rowH = Math.max(rowH, r.h); used += r.w * r.h;
    if (r.w > size || y + r.h > size) ok = false;
  }
  const vert = new Float32Array(count * 4); // per vertex: rect origin (mip 0) and size; zero = not a branch
  for (const r of rects) { const s = surf[r.i]; for (let v = s.start; v < s.end; v++) vert.set([r.x, r.y, r.w, r.h], v * 4); }
  return { vert, size, leafCols, ok, used, top: y + rowH, branches: rects.length, leafCards: leafCount };
}
export function buildTreeScene(params = {}, opt = {}) {
  const p = { ...TREE_PARAMS, ...params };
  const b = new Builder(); b.surf = [];
  buildGround(b, opt.copies > 1 ? 46 : 30);
  const places = [[0, 0, 0]];
  if (opt.copies > 1) { // scalability test: a grid of seeded variants (no new species)
    const r = rng(5); places.length = 0;
    const n = Math.ceil(Math.sqrt(opt.copies));
    for (let i = 0; i < opt.copies; i++) places.push([((i % n) - (n - 1) / 2) * 11 + (r() - 0.5) * 3, 0, (Math.floor(i / n) - (n - 1) / 2) * 11 + (r() - 0.5) * 3]);
  }
  let info = null; const leaves = [];
  places.forEach((o, i) => { const inf = emitTree(b, i === 0 ? p : { ...p, seed: p.seed + i * 13 }, o, leaves); if (!info) info = inf; });
  const site = {
    height: treeGround, rocks: [], isWater: () => false, isSolid: () => false, path: [[60, 60], [61, 61]], fire: null,
    moist: () => 0.25,
    wear: (x, z) => 0.35 * (1 - smooth(1.0, 2.6, Math.hypot(x, z))) * (opt.copies > 1 ? 0 : 1), // packed soil at the foot
  };
  const env = buildSiteEnv(site);
  const g = treeGround(0, 0);
  return {
    name: 'tree', data: new Float32Array(b.d), count: b.count, env, emph: bakeEmphasis([{ a: [0, g, 0], b: [0, g + p.trunkHeight + p.spread, 0], r: p.spread + 1.5, w: 0.75 }]),
    firePos: [0, -100, 0], height: treeGround, hazeBase: -20, hour: 15.0, presets: TREE_PRESETS, slots: TREE_SLOTS[p.approach],
    player: { pos: [0, g, 9], yaw: 0 },
    shadow: { c: [0, g + 4, 0], ext: opt.copies > 1 ? 48 : 13 },
    orbit: { target: [0, g + p.trunkHeight * 0.9 + p.spread * 0.35, 0] },
    leaves: leaves.length ? new Float32Array(leaves) : null,
    surf: p.approach === 'D' && !(opt.copies > 1) ? layoutSurfaces(b.surf, b.count, leaves.length / 16) : null,
    info, params: p,
  };
}
export { WORLD };
