// Spire section showcase: a fortified rock massif above a mist-filled valley.
// Everything here is SCENE DATA built from the same reusable pieces as the castle (Builder primitives,
// structural loops, site environment maps, authored emphasis). The DMT look comes from the material and
// structure libraries bound to the slots (cyclopean / polygonal masonry, strata cliffs, carved friezes),
// not from engine code: no shader knows this scene exists.
import { v3, rng, vnoise, smooth } from './math.js';
import { Builder, SLOT, WORLD, crenellate, rectLoop, buildSiteEnv, bakeEmphasis } from './scene.js';

const C = [-6, -10];          // massif centre (x, z)
const TOP = 12;               // plateau height
const RIM = 14;               // plateau radius (before the rim wobble)
const T0 = [-6, -17];         // spire axis
const ZW = -9;                // inner (gate) wall line

const rimF = (th) => 1 + 0.12 * Math.sin(3 * th + 1) + 0.08 * Math.sin(5 * th);
const riverZ = (x) => 22 + 0.18 * x + 3 * Math.sin(x / 8);

export function spireHeight(x, z) {
  let h = 1.2 + 1.4 * vnoise(x / 14 + 2.3, z / 14 + 5.1) + 0.5 * vnoise(x / 5, z / 5) - 0.4;
  // backdrop range to the north
  if (z < -26) h += Math.pow((-z - 26) * 0.6, 1.3) * (0.6 + 0.6 * vnoise(x / 10, z / 10));
  // the massif: a plateau with cliffs that step down in ledges, exposing the bedding as strata
  const dx = x - C[0], dz = z - C[1], th = Math.atan2(dz, dx);
  const rr = Math.hypot(dx, dz) * rimF(th);
  const t = smooth(RIM + 4.5, RIM, rr);
  if (t > 0) {
    const top = TOP + 0.25 * vnoise(x / 4, z / 4);
    let hm = h + (top - h) * t;
    const band = t * (1 - t) * 4; // strongest mid-cliff
    const q = (hm + 1.6 * vnoise(x / 7 + 4.2, z / 7 + 1.3)) / 2.4; // ledges undulate with the bedding
    hm += ((Math.floor(q) + smooth(0.7, 1.0, q - Math.floor(q))) * 2.4 - (hm + 1.6 * vnoise(x / 7 + 4.2, z / 7 + 1.3))) * 0.65 * band;
    h = Math.max(h, hm);
  }
  // river channel in the valley floor
  const d = Math.abs(z - riverZ(x));
  h = -1.2 + (h + 1.2) * smooth(1.4, 5.5, d);
  return Math.min(h, 27);
}

// raw quad from four points (planar or near-planar), world-projected UVs, optional running u
function poly4(b, P, slot, o = {}) {
  const N = v3.norm(v3.cross(v3.sub(P[1], P[0]), v3.sub(P[3], P[0])));
  let T = o.T || v3.norm(v3.sub(P[1], P[0])); const B = v3.norm(v3.cross(N, T)); T = v3.norm(v3.cross(B, N));
  for (const k of [0, 1, 2, 0, 2, 3]) b.v(P[k], N, T, B, [v3.dot(P[k], T), v3.dot(P[k], B)], [499, 499], [999, 999], slot, o.ao ?? 1, o.seed ?? 0.5);
}

// A wall run along a polyline with mitred corners. Vertical faces get a running perimeter coordinate,
// so courses and stones wrap continuously round every bend (structural continuity).
function wallRun(b, pts, y0, y1, thick, slot, o = {}) {
  const n = pts.length, seg = [], nrm = [];
  for (let i = 0; i < n - 1; i++) {
    const d = v3.norm([pts[i + 1][0] - pts[i][0], 0, pts[i + 1][1] - pts[i][1]]);
    seg.push(d); nrm.push([d[2], 0, -d[0]]); // right-hand normal (outward when walking counter-clockwise)
  }
  const miter = pts.map((_, i) => {
    const a = nrm[Math.max(0, i - 1)], c = nrm[Math.min(n - 2, i)];
    const m = v3.norm(v3.add(a, c)); const k = 1 / Math.max(0.5, v3.dot(m, c));
    return v3.scale(m, k);
  });
  const sgn = o.flip ? -1 : 1;
  const O = pts.map((p, i) => v3.add([p[0], 0, p[1]], v3.scale(miter[i], sgn * thick / 2)));
  const I = pts.map((p, i) => v3.add([p[0], 0, p[1]], v3.scale(miter[i], -sgn * thick / 2)));
  const Y = (p, y) => [p[0], y, p[2]];
  let s = 0;
  const seed = o.seed ?? 0.4;
  for (let i = 0; i < n - 1; i++) {
    const L = v3.len(v3.sub(O[i + 1], O[i]));
    // outer face: running u decreases along the walk so that, seen from outside, u increases left to right
    const du = v3.sub(O[i], O[i + 1]);
    b.quad(Y(O[i + 1], y0), du, [0, y1 - y0, 0], slot, { u0: -(s + L), seed, ao: [o.aoB ?? 1, o.aoB ?? 1, 1, 1] });
    if (!o.noInner) b.quad(Y(I[i], y0), v3.sub(I[i + 1], I[i]), [0, y1 - y0, 0], slot, { u0: s, seed, ao: [0.8, 0.8, 1, 1] });
    if (!o.noTop) poly4(b, [Y(I[i], y1), Y(I[i + 1], y1), Y(O[i + 1], y1), Y(O[i], y1)], slot, { seed });
    s += L;
  }
  if (o.caps) for (const [a, c] of [[0, 0], [n - 1, n - 1]]) {
    const P = a === 0 ? [Y(I[a], y0), Y(O[c], y0), Y(O[c], y1), Y(I[a], y1)] : [Y(O[a], y0), Y(I[c], y0), Y(I[c], y1), Y(O[a], y1)];
    poly4(b, P, slot, { seed });
  }
  return { O, I };
}

// Flat-faced prism (octagonal spire etc.) with a perimeter coordinate continuous across its corners.
function prism(b, c, r, y0, y1, n, slot, o = {}) {
  const P = (k) => { const a = (k / n) * Math.PI * 2 + (o.rot || 0); return [c[0] + Math.cos(a) * r, 0, c[1] + Math.sin(a) * r]; };
  let s = 0;
  for (let k = 0; k < n; k++) {
    const p0 = P(k), p1 = P(k + 1), L = v3.len(v3.sub(p1, p0));
    // walk counter-clockwise seen from above; face normals point outward
    b.quad([p1[0], y0, p1[2]], v3.sub(p0, p1), [0, y1 - y0, 0], slot, { u0: s, seed: o.seed ?? 0.5, ao: [o.aoB ?? 1, o.aoB ?? 1, 1, 1] });
    s += L;
    if (o.capTop) poly4(b, [[c[0], y1, c[1]], [p1[0], y1, p1[2]], [p0[0], y1, p0[2]], [c[0], y1, c[1]]].map((p) => p), slot, { seed: o.seed });
  }
}

function placeBox(b, min, max, slot, ang, at, o = {}) {
  const st = b.count;
  b.box(min, max, slot, o);
  b.rotY(st, -ang, [0, 0, 0]);
  b.xform(st, (p) => v3.add(p, at), (v) => v);
}

function buildSpire(b) {
  const base = TOP - 0.6;
  // cyclopean footing drum, the octagonal spire, a carved string-course, crown and lantern
  prism(b, T0, 5.0, base, TOP + 1.6, 8, SLOT.PLINTH, { rot: Math.PI / 8, seed: 0.31, aoB: 0.7 });
  poly4(b, [[T0[0] - 5, TOP + 1.6, T0[1] + 5], [T0[0] + 5, TOP + 1.6, T0[1] + 5], [T0[0] + 5, TOP + 1.6, T0[1] - 5], [T0[0] - 5, TOP + 1.6, T0[1] - 5]], SLOT.PLINTH, { seed: 0.31 });
  prism(b, T0, 4.4, TOP + 1.6, TOP + 20, 8, SLOT.TOWER, { rot: Math.PI / 8, seed: 0.45, aoB: 0.75 });
  prism(b, T0, 4.58, TOP + 17.2, TOP + 17.9, 8, SLOT.FRIEZE, { rot: Math.PI / 8, seed: 0.6 });
  prism(b, T0, 4.7, TOP + 20, TOP + 20.4, 8, SLOT.FRIEZE, { rot: Math.PI / 8, seed: 0.62, capTop: true });
  for (let i = 0; i < 16; i++) { // crown merlons
    const a = (i / 16) * Math.PI * 2;
    placeBox(b, [3.9, TOP + 20.4, -0.45], [4.6, TOP + 21.5, 0.45], SLOT.TOWER, a, [T0[0], 0, T0[1]], { faces: 'tnsew', seed: 0.4 + i * 0.01, loop: 'self' });
  }
  prism(b, T0, 2.4, TOP + 20.4, TOP + 23.2, 8, SLOT.TOWER, { rot: Math.PI / 8, seed: 0.47 });
  b.cone([T0[0], 0, T0[1]], 3.0, TOP + 23.2, 5.2, 8, SLOT.ROOF, 0.5);
  b.cylinder([T0[0], 0, T0[1]], 0.12, TOP + 28.2, TOP + 29.2, 6, SLOT.GOLD, { capTop: true });
  // slit windows following the stair (dark iron frames)
  for (let i = 0; i < 8; i++) {
    const a = 0.9 + i * 1.45, y = TOP + 3.5 + i * 2.05;
    placeBox(b, [4.02, y, -0.14], [4.12, y + 1.1, 0.14], SLOT.IRON, a, [T0[0], 0, T0[1]], { seed: 0.2 });
  }

  // winding exterior staircase: cantilevered treads on corbels, with an outer parapet
  const steps = 64, turns = 2.15, a0 = 1.2, rise = 0.27, ri = 4.15, ro = 5.9;
  const da = (turns * Math.PI * 2) / steps;
  for (let i = 0; i < steps; i++) {
    const a = a0 + i * da, y = TOP + 1.6 + (i + 1) * rise;
    const w = 2 * Math.sin(da / 2) * ro * 1.04;
    const at = [T0[0], 0, T0[1]];
    placeBox(b, [ri, y - 0.38, -w / 2], [ro, y, w / 2], SLOT.STAIRS, a, at, { faces: 'tnsewb', seed: 0.2 + (i % 7) * 0.05 });
    placeBox(b, [ri, y - 1.05, -w * 0.28], [ri + 1.1, y - 0.38, w * 0.28], SLOT.PLINTH, a, at, { faces: 'nsewb', seed: 0.33 }); // corbel
    if (i % 2 === 0) placeBox(b, [ro - 0.32, y, -w * 1.02], [ro, y + 0.8, w * 0.02], SLOT.WALL, a, at, { faces: 'tnsew', seed: 0.5 + i * 0.01 });
  }
  return { a0, da, steps };
}

// rampart along the cliff rim (follows the wobbly edge, so it reads as built on the rock)
function rimPoint(th, r) { const k = r / rimF(th); return [C[0] + Math.cos(th) * k, C[1] + Math.sin(th) * k]; }

function buildRamparts(b) {
  const pts = [];
  for (let th = -0.42; th <= Math.PI + 0.42 + 1e-6; th += 0.21) pts.push(rimPoint(th, RIM - 1.4));
  const y0 = TOP - 0.4, y1 = TOP + 4.2;
  // massive footing that plunges into the cliff (cyclopean), then the wall, then a carved string-course
  wallRun(b, pts, TOP - 3.2, TOP + 0.9, 2.8, SLOT.PLINTH, { seed: 0.32, noInner: true, aoB: 0.6 });
  const { O } = wallRun(b, pts, y0, y1, 1.8, SLOT.WALL, { seed: 0.42, caps: true });
  wallRun(b, pts, y1 - 0.65, y1 - 0.3, 1.98, SLOT.FRIEZE, { seed: 0.6, noInner: true, noTop: true });
  for (let i = 0; i < O.length - 1; i++) {
    const d = v3.norm(v3.sub(O[i + 1], O[i])), out = [d[2], 0, -d[0]];
    crenellate(b, O[i][0], O[i][2], O[i + 1][0], O[i + 1][2], y1, out, SLOT.WALL);
  }
  // two bastions where the rampart turns, overlooking the drop
  for (const th of [0.35, 2.2]) {
    const p = rimPoint(th, RIM - 1.6);
    prism(b, p, 2.6, TOP - 3.5, TOP + 5.4, 7, SLOT.WALL, { seed: 0.43, rot: th, capTop: true });
    prism(b, p, 2.78, TOP + 4.7, TOP + 5.05, 7, SLOT.FRIEZE, { seed: 0.61, rot: th });
    for (let i = 0; i < 9; i++) placeBox(b, [2.2, TOP + 5.4, -0.4], [2.7, TOP + 6.4, 0.4], SLOT.WALL, (i / 9) * Math.PI * 2 + th, [p[0], 0, p[1]], { faces: 'tnsew', seed: 0.44, loop: 'self' });
  }
  return pts;
}

// Carved gateway in the inner wall: piers, voussoir ring, a deep carved frieze and pilasters.
function buildGate(b) {
  const gx = C[0], z = ZW, R = 1.7, spring = TOP + 2.9, gTop = TOP + 7.6, d0 = z - 1.7, d1 = z + 1.7, gw = 3.6;
  const gl0 = [rectLoop(gx - gw, d0, gx + gw, d1), rectLoop(gx - R, d0, gx + R, d1)];
  b.box([gx - gw, TOP - 0.3, d0], [gx - R, gTop, d1], SLOT.TOWER, { faces: 'tnswe', loops: gl0 });
  b.box([gx + R, TOP - 0.3, d0], [gx + gw, gTop, d1], SLOT.TOWER, { faces: 'tnswe', loops: gl0 });
  b.box([gx - R, spring + R, d0], [gx + R, gTop, d1], SLOT.TOWER, { faces: 't' });
  const segs = 10;
  for (const [zz, sgn] of [[d1, 1], [d0, -1]]) {
    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI * (i / segs), a1 = Math.PI * ((i + 1) / segs);
      const x0 = gx + Math.cos(a0) * R, x1 = gx + Math.cos(a1) * R, y0 = spring + Math.sin(a0) * R, y1 = spring + Math.sin(a1) * R;
      const P = [[x0, y0, zz], [x1, y1, zz], [x1, gTop, zz], [x0, gTop, zz]];
      const Tv = [sgn > 0 ? 1 : -1, 0, 0], Bv = [0, 1, 0], Nn = [0, 0, sgn];
      const ord = sgn > 0 ? [1, 0, 3, 1, 3, 2] : [0, 1, 2, 0, 2, 3];
      for (const k of ord) b.v(P[k], Nn, Tv, Bv, [v3.dot(P[k], Tv), P[k][1]], [499, P[k][1] - spring], [999, gTop - spring], SLOT.TOWER, 1, 0.4);
      const e = 1.3, P2 = [[x0, y0, zz + 0.03 * sgn], [x1, y1, zz + 0.03 * sgn], [gx + (x1 - gx) * e, spring + Math.sin(a1) * R * e, zz + 0.03 * sgn], [gx + (x0 - gx) * e, spring + Math.sin(a0) * R * e, zz + 0.03 * sgn]];
      for (const k of ord) b.v(P2[k], Nn, Tv, Bv, [v3.dot(P2[k], Tv), P2[k][1]], [k === 0 || k === 3 ? 0 : 0.5, k < 2 ? 0 : 0.5], [0.5, 0.5], SLOT.FRIEZE, 1, 0.6 + i * 0.03);
      if (sgn > 0) {
        const Q = [[x0, y0, d0], [x1, y1, d0], [x1, y1, d1], [x0, y0, d1]];
        const Ni = v3.norm([-Math.cos((a0 + a1) / 2), -Math.sin((a0 + a1) / 2), 0]), Ti = [0, 0, 1], Bi = v3.norm(v3.cross(Ni, Ti));
        for (const k of [0, 2, 1, 0, 3, 2]) b.v(Q[k], Ni, Ti, Bi, [Q[k][2], v3.dot(Q[k], Bi) + i * 0.53], [499, 499], [999, 999], SLOT.TOWER, 0.6, 0.4);
      }
    }
  }
  b.quad([gx - R, TOP - 0.2, d0], [0, 0, d1 - d0], [0, spring - TOP + 0.2, 0], SLOT.TOWER, { ao: [0.55, 0.55, 0.8, 0.8] });
  b.quad([gx + R, TOP - 0.2, d1], [0, 0, d0 - d1], [0, spring - TOP + 0.2, 0], SLOT.TOWER, { ao: [0.55, 0.55, 0.8, 0.8] });
  // deep carved frieze over the arch and carved pilasters (ornament runs up the pilasters: rot90)
  b.box([gx - gw - 0.1, spring + R + 0.7, d1], [gx + gw + 0.1, spring + R + 1.6, d1 + 0.16], SLOT.FRIEZE, { faces: 'tbswe', loop: 'self' });
  for (const s of [-1, 1]) b.box([gx + s * (R + 0.75) - 0.38, TOP - 0.2, d1], [gx + s * (R + 0.75) + 0.38, spring + R + 0.6, d1 + 0.14], SLOT.FRIEZE, { faces: 'tswe', rot90: true, seed: 0.66 });
  crenellate(b, gx - gw, d1, gx + gw, d1, gTop, [0, 0, 1], SLOT.TOWER);
  crenellate(b, gx - gw, d0, gx + gw, d0, gTop, [0, 0, -1], SLOT.TOWER);
  // gate leaves standing open
  for (const s of [-1, 1]) {
    const st = b.count, lx0 = s < 0 ? gx - R : gx, lx1 = s < 0 ? gx : gx + R;
    b.box([lx0, TOP, d0 - 0.12], [lx1, spring + 0.8, d0], SLOT.GATE, { rot90: true, seed: 0.5 + s * 0.2 });
    for (const y of [TOP + 0.6, TOP + 1.8, TOP + 3.0]) b.box([lx0 + 0.05, y, d0 - 0.15], [lx1 - 0.05, y + 0.14, d0 - 0.1], SLOT.IRON, { seed: 0.4 });
    b.rotY(st, s * -1.7, [gx + s * R, 0, d0 - 0.06]);
  }
  // inner wall either side of the gatehouse, out to the rampart
  const reach = (dir) => { let x = gx + dir * gw; while (Math.hypot((x - C[0]), z - C[1]) * rimF(Math.atan2(z - C[1], x - C[0])) < RIM - 1.6) x += dir * 0.25; return x; };
  const xl = reach(-1), xr = reach(1);
  b.box([xl, TOP - 0.3, z - 0.8], [gx - gw, TOP + 5.2, z + 0.8], SLOT.WALL, { faces: 'tnsw', loops: [rectLoop(xl, z - 0.8, xr, z + 0.8)] });
  b.box([gx + gw, TOP - 0.3, z - 0.8], [xr, TOP + 5.2, z + 0.8], SLOT.WALL, { faces: 'tnse', loops: [rectLoop(xl, z - 0.8, xr, z + 0.8)] });
  crenellate(b, xl, z + 0.8, gx - gw, z + 0.8, TOP + 5.2, [0, 0, 1], SLOT.WALL);
  crenellate(b, gx + gw, z + 0.8, xr, z + 0.8, TOP + 5.2, [0, 0, 1], SLOT.WALL);
  // brazier beside the gate (fire + soot source, warm accent for dusk)
  const f = [gx + 3.0, TOP, z + 3.1];
  b.cylinder([f[0], 0, f[2]], 0.12, TOP, TOP + 1.0, 6, SLOT.IRON);
  b.cylinder([f[0], 0, f[2]], 0.55, TOP + 1.0, TOP + 1.35, 12, SLOT.IRON, { capBottom: true });
  b.cylinder([f[0], 0, f[2]], 0.5, TOP + 1.0, TOP + 1.35, 12, SLOT.IRON, { inward: true });
  b.blob([f[0], TOP + 1.55, f[2]], 0.42, SLOT.FIRE, { subdiv: 1, jitter: 0.2, smooth: true, scale: [1, 1.6, 1], seedInt: 9 });
  return { fire: [f[0], TOP + 1.5, f[2]], xl, xr };
}

function buildTerrain(b) {
  const N = 96, S = WORLD * 2 / N, H = spireHeight;
  const nrm = (x, z) => v3.norm([H(x - 0.5, z) - H(x + 0.5, z), 1, H(x, z - 0.5) - H(x, z + 0.5)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -WORLD + i * S, z0 = -WORLD + j * S, x1 = x0 + S, z1 = z0 + S;
    const p = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, H(x, z), z]);
    const ns = p.map((q) => nrm(q[0], q[2]));
    for (const k of [0, 3, 2, 0, 2, 1]) b.v(p[k], ns[k], [1, 0, 0], [0, 0, -1], [p[k][0], -p[k][2]], [499, 499], [999, 999], SLOT.TERRAIN, 1, 0.5);
  }
  b.quad([-WORLD, 0, WORLD], [WORLD * 2, 0, 0], [0, 0, -WORLD * 2], SLOT.WATER, { noEdge: true });
}

function buildNature(b) {
  const r = rng(321);
  const trees = [];
  // valley woods (they sit in the mist), a pair of old trees in the forecourt
  for (let i = 0; i < 26; i++) {
    const x = -44 + r() * 88, z = 6 + r() * 38;
    if (Math.abs(z - riverZ(x)) < 4.5) continue;
    const dx = x - C[0], dz = z - C[1];
    if (Math.hypot(dx, dz) * rimF(Math.atan2(dz, dx)) < RIM + 5.5) continue;
    if (Object.values(SPIRE_PRESETS).some((p) => Math.hypot(p.pos[0] - x, p.pos[2] - z) < 8)) continue; // keep camera spots clear
    trees.push([x, z, 0.75 + r() * 0.5]);
  }
  trees.push([-12.5, -3.2, 0.7], [1.5, -2.5, 0.6]);
  for (const [x, z, s] of trees) {
    const y = spireHeight(x, z);
    b.cylinder([x, 0, z], 0.42 * s, y - 0.3, y + 4.0 * s, 8, SLOT.BARK, { vertGrain: true, seed: r() });
    const n = 2 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d = i === 0 ? 0 : 1.4 * s;
      b.blob([x + Math.cos(a) * d, y + 4.4 * s + (i === 0 ? 0.7 : r() * 0.7), z + Math.sin(a) * d], (1.9 + r() * 0.6) * s, SLOT.FOLIAGE, { subdiv: 1, jitter: 0.18, smooth: true, seedInt: Math.floor(r() * 1e6), scale: [1, 0.85, 1] });
    }
  }
  // talus boulders at the cliff foot and in the valley
  const rocks = [];
  for (let i = 0; i < 16; i++) {
    const th = -0.6 + r() * (Math.PI + 1.2), rr = RIM + 5 + r() * 4;
    const p = [C[0] + Math.cos(th) * rr / rimF(th), C[1] + Math.sin(th) * rr / rimF(th)];
    rocks.push([p[0], p[1], 1.0 + r() * 1.6]);
  }
  rocks.push([20, 14, 2.4], [-24, 18, 2.8], [30, 32, 2.0]);
  for (const [x, z, s] of rocks) b.blob([x, spireHeight(x, z) + s * 0.1, z], s, SLOT.ROCK, { subdiv: 1, jitter: 0.32, wrapUV: true, seedInt: Math.floor(r() * 1e6), scale: [1.3, 0.7, 1] });
  return { rocks };
}

const EB = rimPoint(0.35, RIM - 1.6);
export const SPIRE_EMPHASIS = [
  { name: 'Carved gateway', a: [C[0], TOP + 3, ZW + 2], b: [C[0], TOP + 3, ZW - 1], r: 6, w: 1 },
  { name: 'Winding stair', a: [T0[0], TOP + 2, T0[1]], b: [T0[0], TOP + 20, T0[1]], r: 7.5, w: 0.85 },
  { name: 'Spire crown', a: [T0[0], 24, T0[1]], b: [T0[0], 30, T0[1]], r: 6, w: 0.8 },
  { name: 'East bastion', a: [EB[0], TOP + 5, EB[1]], b: [EB[0], TOP + 5, EB[1]], r: 4, w: 0.6 },
];

// DMT Spire look: slot bindings into the shared material library (data, not engine code)
export const SPIRE_SLOTS = { TOWER: 'cyclopean', WALL: 'polygonal', PLINTH: 'cyclopean', FRIEZE: 'carvedFrieze', CLIFF: 'strataCliff', STAIRS: 'carvedTrim' };

export const SPIRE_PRESETS = {
  vista: { pos: [24, 8, 38], yaw: 0.5, pitch: 0.2 },
  rampart: { pos: [-6, TOP + 5.9, 2.3], yaw: -2.03, pitch: -0.27 },
  stair: { pos: [-13.1, TOP + 7.1, -0.3], yaw: -0.4, pitch: 0.4 },
  gate: { pos: [C[0] + 2.5, TOP + 1.7, 1.2], yaw: 0.1, pitch: 0.16 },
  valley: { pos: [-20, 4.0, 26], yaw: -0.38, pitch: 0.32 },
};

export function buildSpireScene() {
  const b = new Builder();
  buildTerrain(b);
  buildSpire(b);
  buildRamparts(b);
  const gate = buildGate(b);
  const { rocks } = buildNature(b);
  const site = {
    height: spireHeight, rocks,
    isWater: (x, z, h) => h < 0,
    isSolid: (x, z) => {
      const dt = Math.hypot(x - T0[0], z - T0[1]); if (dt < 6.2) return true;
      const dx = x - C[0], dz = z - C[1], rr = Math.hypot(dx, dz) * rimF(Math.atan2(dz, dx));
      if (Math.abs(rr - (RIM - 1.4)) < 1.4 && dz > -4.5) return true;
      return Math.abs(z - ZW) < 1.7 && x > gate.xl && x < gate.xr && Math.abs(x - C[0]) > 1.7;
    },
    path: [[C[0], 2], [C[0], ZW], [C[0], ZW - 3], [T0[0] + 3, T0[1] + 5]],
    fire: gate.fire,
    moist: (x, z) => { const h = spireHeight(x, z); return 0.12 + 0.35 * (1 - smooth(3, 9, h)) + (z < -14 ? 0.12 : 0); },
  };
  const env = buildSiteEnv(site);
  return {
    name: 'spire', data: new Float32Array(b.d), count: b.count, env, emph: bakeEmphasis(SPIRE_EMPHASIS),
    firePos: gate.fire, height: spireHeight, hazeBase: 5.5, hour: 17.4, presets: SPIRE_PRESETS, slots: SPIRE_SLOTS,
    player: { pos: [C[0], TOP - 0.1, 0.5], yaw: 0 },
  };
}
