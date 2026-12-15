// Understory (Forest Walk): botanical grammar for the first four families (moss, grasses, ferns, broadleaf ground cover).
//
// Representation by layer:
//   moss, leaf litter, creeping cover, and the ground under each plant colony -> painted into the baked ground (no per-frame cost)
//   grasses, ferns, broadleaf plants -> instanced cards (a few per plant), each card one painted sprite
// Sprites are palette-index art, not colours: each texel stores a ramp position (form shading painted in) and which of
// the family's two palette rows it uses. Light is added when drawn (sun, tree shadow, canopy), so time of day, seasons
// (palette rows) and snow can change without repainting anything. Every sprite is painted separately at each of its four
// detail levels (32, 16, 8, 4 px), so a distant fern is a simplified drawing of a fern, not a blurred one, and more
// strokes appear as the player approaches.
import { rng, clamp } from './math.js';
import { OVERLAY_ROWS } from './materials.js';
import { buildFields, placeUnderstory, groundAmounts, ecoTextures, FAMILIES } from './ecology.js';

export const UG = {
  spr: 32, levels: 4, cols: 32, // sprite cells: 32 x 32 texels at level 0, 32 per atlas row
  chunk: 8, // m: culling and draw-order unit
  K: { grass: 3, fern: 6, herb: 6, mgrass: 3, juniper: 7, kinnick: 4, flower: 3, cone: 2, deadwood: 2 }, // cards per plant (same for every prototype of a family)
  // size of the plant used for its projected-size LOD (m) and the art-pixel sizes at which it is fully drawn / gone
  lod: { grass: [0.42, 11, 4.5], fern: [0.75, 10, 4], herb: [0.3, 10, 4.5], mgrass: [0.5, 11, 4.5], juniper: [0.8, 10, 3.5], kinnick: [0.35, 10, 4.5], flower: [0.45, 11, 4.5], cone: [0.12, 12, 5.5], deadwood: [1.4, 9, 3] },
  flex: { grass: 1, fern: 0.65, herb: 0.25, mgrass: 1, juniper: 0.2, kinnick: 0.1, flower: 0.8, cone: 0, deadwood: 0 }, // wind response
};
export const UG_ROWS = { grass: [OVERLAY_ROWS.meadow, OVERLAY_ROWS.dryLeaf], fern: [OVERLAY_ROWS.fern, OVERLAY_ROWS.litter], herb: [OVERLAY_ROWS.herb, OVERLAY_ROWS.dryLeaf] };

// ---------------------------------------------------------------- painter
// an image per level: s x s RGBA8, row 0 at the bottom (card base). R = ramp index * 32 + 16, G = 255 for the second
// palette row, A = coverage. Coordinates are 0..1 across the sprite; widths are in level-0 texels.
function img(s) { return { s, d: new Uint8Array(s * s * 4) }; }
function put(I, x, y, idx, row) {
  if (x < 0 || y < 0 || x >= I.s || y >= I.s) return;
  const k = (y * I.s + x) * 4; I.d[k] = clamp(Math.round(idx), 0, 7) * 32 + 16; I.d[k + 1] = row ? 255 : 0; I.d[k + 3] = 255;
}
function clear(I, x, y) { if (x < 0 || y < 0 || x >= I.s || y >= I.s) return; I.d[(y * I.s + x) * 4 + 3] = 0; }
const opaque = (I, x, y) => x >= 0 && y >= 0 && x < I.s && y < I.s && I.d[(y * I.s + x) * 4 + 3] > 0;
// tapered stroke along a polyline; shade(t, side) -> [idx, row]; lobes: scalloped edge (texels per lobe)
function stroke(I, pts, w0, w1, shade, lobes = 0) {
  const s = I.s, k = s / 32, P = pts.map(([x, y]) => [x * s, y * s]);
  let acc = 0; const len = []; for (let i = 0; i < P.length - 1; i++) { len.push(Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])); acc += len[i]; }
  let run = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, ay] = P[i], [bx, by] = P[i + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-6;
    const pad = Math.max(w0, w1) * k + 1;
    for (let y = Math.floor(Math.min(ay, by) - pad); y <= Math.ceil(Math.max(ay, by) + pad); y++)
      for (let x = Math.floor(Math.min(ax, bx) - pad); x <= Math.ceil(Math.max(ax, bx) + pad); x++) {
        const px = x + 0.5, py = y + 0.5, u = clamp(((px - ax) * dx + (py - ay) * dy) / L2, 0, 1);
        const t = (run + u * len[i]) / (acc || 1), d = Math.hypot(px - ax - dx * u, py - ay - dy * u);
        let hw = (w0 + (w1 - w0) * t) * k * 0.5;
        if (lobes > 0 && k >= 0.5) hw *= 0.72 + 0.28 * Math.abs(Math.cos(t * acc / (lobes * k) * Math.PI));
        if (d <= Math.max(hw, 0.52)) { const side = (px - ax) * dy - (py - ay) * dx; const [idx, row] = shade(t, side); put(I, x, y, idx, row); }
      }
    run += len[i];
  }
}
// filled leaf blade between two edges: width(t) along a midrib polyline; shade(t, across -1..1) -> [idx, row]
function blade(I, mid, width, shade) {
  const s = I.s, M = mid.map(([x, y]) => [x * s, y * s]);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const px = x + 0.5, py = y + 0.5; let best = 1e9, bt = 0, bs = 0;
    let acc = 0; const tot = M.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - M[i][0], q[1] - M[i][1]), 0);
    for (let i = 0; i < M.length - 1; i++) {
      const [ax, ay] = M[i], [bx, by] = M[i + 1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-6, u = clamp(((px - ax) * dx + (py - ay) * dy) / (L * L), 0, 1);
      const d = Math.hypot(px - ax - dx * u, py - ay - dy * u); if (d < best) { best = d; bt = (acc + u * L) / tot; bs = Math.sign((px - ax) * dy - (py - ay) * dx) || 1; }
      acc += L;
    }
    const w = width(bt) * s;
    if (best <= Math.max(w, bt > 0.02 && bt < 0.98 ? 0.5 : 0)) { const [idx, row] = shade(bt, bs * best / Math.max(w, 1e-3)); put(I, x, y, idx, row); }
  }
}
// shared finish: a lit upper edge and a shaded lower edge on every shape (consistent light grammar across species)
function rim(I) {
  const s = I.s, src = new Uint8Array(I.d);
  const op = (x, y) => x >= 0 && y >= 0 && x < s && y < s && src[(y * s + x) * 4 + 3] > 0;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    if (!op(x, y)) continue; const k = (y * s + x) * 4, idx = src[k] >> 5;
    if (!op(x, y + 1) && y < s - 1) I.d[k] = Math.min(7, idx + 1) * 32 + 16;
    else if (!op(x, y - 1) && y > 0 && s >= 16) I.d[k] = Math.max(0, idx - 1) * 32 + 16;
  }
}
const curve = (x0, y0, ang, L, bend, n = 6) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n, a = ang + bend * t; p.push([x0 + Math.sin(ang + bend * t * 0.5) * L * t, y0 + Math.cos(a * 0.5 + ang * 0.5) * L * t]); } return p; };

// ---- grasses: blades fanning from a tight base, back blades darker; styles differ in habit
const GRASS_STYLES = [
  { n: 11, len: [0.42, 0.72], spread: 0.55, bend: 0.5, w: 2.3 },            // short tuft
  { n: 9, len: [0.7, 0.98], spread: 0.75, bend: 1.0, w: 2.4 },             // tall arching
  { n: 8, len: [0.5, 0.8], spread: 0.6, bend: 0.6, w: 2.0, seed: 3 },      // seed grass
  { n: 13, len: [0.55, 0.92], spread: 0.28, bend: 0.15, w: 1.9, cool: 1 },  // sedge: stiff, upright
  { n: 6, len: [0.6, 0.95], spread: 0.9, bend: 0.8, w: 1.6, dry: 0.35 },   // wiry, half dry
];
function paintGrass(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), st = GRASS_STYLES[style], bl = [];
  for (let i = 0; i < st.n; i++) {
    const x0 = 0.5 + (r() - 0.5) * 0.24, a = (x0 - 0.5) * 4 * st.spread + (r() - 0.5) * 0.7 * st.spread;
    bl.push({ x0, a, L: st.len[0] + r() * (st.len[1] - st.len[0]), bend: Math.sign(a || 1) * st.bend * (0.4 + r()), z: r(), dry: r() < (st.dry || 0.06), hi: r() < 0.35 });
  }
  bl.sort((p, q) => p.z - q.z);
  for (const b of bl) {
    const back = b.z < 0.4 ? -1 : 0, pts = curve(b.x0, 0, b.a, b.L, b.bend);
    stroke(I, pts, st.w, 0.7, (t) => [1.6 + t * 2.1 + back + (b.hi && t > 0.75 ? 0.8 : 0) - (st.cool ? 0.4 : 0), b.dry && t > 0.45 ? 1 : 0]);
  }
  if (st.seed) for (let i = 0; i < st.seed; i++) { // seed stalks with a dotted head
    const x0 = 0.5 + (r() - 0.5) * 0.12, a = (r() - 0.5) * 0.5, L = 0.82 + r() * 0.16, pts = curve(x0, 0, a, L, a * 0.6);
    stroke(I, pts, 1.1, 0.8, (t) => [2 + t, 1]);
    if (k <= 1) { const [hx, hy] = pts[pts.length - 1]; for (let j = 0; j < 5; j++) put(I, Math.floor((hx + Math.sin(a) * j * 0.025) * I.s + (j % 2)), Math.floor((hy - j * 0.03) * I.s), 3 + (j % 2), 1); }
  }
  rim(I); return I;
}
// ---- ferns: a rachis with alternating pinnae (scalloped at the finest level), lanceolate outline; styles differ
const FERN_STYLES = [
  { np: 15, pl: 0.44, ang: 1.12, w: 2.6, lobes: 2.2, bend: 0.18 },             // lady fern: lacy
  { np: 10, pl: 0.4, ang: 1.0, w: 3.6, lobes: 3, bend: 0.12 },                 // broad pinnae
  { np: 12, pl: 0.32, ang: 1.2, w: 2.4, lobes: 2.2, bend: 0.3, young: 1 },     // young: lighter, curled tip
  { np: 14, pl: 0.42, ang: 1.08, w: 2.6, lobes: 2.2, bend: 0.22, old: 0.38 },  // older: browning base
  { np: 13, pl: 0.28, ang: 0.85, w: 2.4, lobes: 2.6, bend: 0.08 },             // narrow, upright
  { np: 14, pl: 0.4, ang: 1.2, w: 2.5, lobes: 2.2, bend: 0.5 },                // drooping tip
];
function paintFern(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), st = FERN_STYLES[style], s = I.s;
  const sway = (r() - 0.5) * 0.08 + st.bend * 0.25;
  const rach = (t) => [0.5 + sway * t * t * 1.6 - (st.young ? 0.12 * Math.max(0, t - 0.85) * 8 * (t - 0.85) : 0), 0.02 + t * 0.95];
  const np = Math.max(3, Math.round(st.np * (k === 0 ? 1 : k === 1 ? 0.8 : 0.55)));
  for (let i = 0; i < np; i++) {
    const t = 0.1 + 0.86 * (i + 0.5) / np, side = i % 2 ? 1 : -1, env = Math.pow(Math.sin(Math.PI * (t * 0.9 + 0.05)), 0.75) * (1.05 - 0.4 * t);
    const L = st.pl * env * (0.9 + 0.2 * r()), [bx, by] = rach(t), a = side * st.ang * (0.92 + 0.1 * r()) - side * 0.25 * t;
    const pts = []; for (let j = 0; j <= 4; j++) { const u = j / 4; pts.push([bx + Math.sin(a) * L * u, by + Math.cos(a) * L * u + 0.04 * u * u]); }
    const brown = st.old && t < st.old && r() < 0.8;
    stroke(I, pts, st.w, 0.8, (u, sd) => [3 + u * 1.2 + (st.young ? 1 : 0) - (side * sd > 0 ? 0 : 0.5), brown ? 1 : 0], k === 0 ? st.lobes : 0);
  }
  const rp = []; for (let i = 0; i <= 8; i++) rp.push(rach(i / 8));
  stroke(I, rp, 1.4, 0.7, (t) => [2 + t * 1.5 + (st.young ? 1 : 0), st.old && t < st.old * 0.6 ? 1 : 0]);
  if (st.young && k <= 1) { const [tx, ty] = rach(1); for (let j = 0; j < 6; j++) { const a = j * 1.1; put(I, Math.round(tx * s + Math.cos(a) * 1.4 * (s / 32)), Math.round(ty * s - 1 + Math.sin(a) * 1.4 * (s / 32)), 4, 0); } }
  rim(I); return I;
}
// ---- broadleaf ground cover: a blade on a petiole; lit and shaded halves, midrib, veins at the finest level
const HERB_STYLES = [
  { w: (t) => 0.22 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9) },                                       // ovate
  { w: (t) => 0.24 * (Math.pow(Math.sin(Math.PI * t), 0.7) + 0.32 * Math.exp(-(((t - 0.1) / 0.09) ** 2))) },        // heart
  { w: (t) => 0.27 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) },                                              // round
  { w: (t) => 0.11 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8) },                                       // lanceolate
  { w: (t) => 0.25 * Math.sin(Math.PI * t) * (0.62 + 0.38 * Math.abs(Math.cos(Math.PI * 2.5 * t))) },               // lobed
];
function paintHerb(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), st = HERB_STYLES[style], pet = 0.18 + r() * 0.1, curl = (r() - 0.5) * 0.12;
  const mid = []; for (let i = 0; i <= 6; i++) { const t = i / 6; mid.push([0.5 + curl * t * t, pet + t * (0.97 - pet)]); }
  stroke(I, [[0.5, 0], [0.5, pet + 0.02]], 1.5, 1.2, () => [2, 0]);
  const yellow = r() < 0.18;
  blade(I, mid, st.w, (t, a) => {
    let idx = a < 0 ? 4.2 : 3.2; // left half faces the light
    if (Math.abs(a) < 0.12 && I.s >= 16 && t < 0.92) idx -= 1.2; // midrib
    if (I.s >= 32 && t > 0.08 && t < 0.85 && Math.abs(Math.abs(a) - (0.25 + ((t * 7) % 1) * 0.55)) < 0.07) idx -= 0.8; // lateral veins
    return [idx + (t > 0.85 ? 0.5 : 0), yellow && Math.abs(a) > 0.6 ? 1 : 0];
  });
  if (k <= 1 && r() < 0.4) { const hx = 0.5 + (r() < 0.5 ? -1 : 1) * 0.1, hy = pet + 0.3 + r() * 0.4; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x * x + y * y <= 1 + r()) clear(I, Math.floor(hx * I.s) + x, Math.floor(hy * I.s) + y); } // a bite
  rim(I); return I;
}

// ---- mountain understory (conifer biomes)
// bunchgrasses: many fine blades from a tight crown, cured straw tips (second row), seed spikes in bluebunch
const MGRASS_STYLES = [{ n: 18, len: [0.6, 0.98], spread: 0.32, bend: 0.25, w: 1.3, spike: 3, dry: 0.3 }, { n: 22, len: [0.35, 0.6], spread: 0.6, bend: 0.7, w: 1.2, dry: 0.15 }, { n: 15, len: [0.5, 0.9], spread: 0.5, bend: 0.5, w: 1.3, dry: 0.7 }];
function paintMtnGrass(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), st = MGRASS_STYLES[style], bl = [];
  for (let i = 0; i < st.n; i++) { const x0 = 0.5 + (r() - 0.5) * 0.14, a = (x0 - 0.5) * 6 * st.spread + (r() - 0.5) * 0.8 * st.spread; bl.push({ x0, a, L: st.len[0] + r() * (st.len[1] - st.len[0]), bend: Math.sign(a || 1) * st.bend * (0.3 + r()), z: r(), dry: r() < st.dry }); }
  bl.sort((p, q) => p.z - q.z);
  for (const b of bl) stroke(I, curve(b.x0, 0, b.a, b.L, b.bend), st.w, 0.6, (t) => [1.4 + t * 2.4 + (b.z < 0.4 ? -1 : 0), b.dry && t > 0.3 ? 1 : 0]);
  for (let i = 0; i < (st.spike || 0); i++) { const x0 = 0.5 + (r() - 0.5) * 0.1, a = (r() - 0.5) * 0.4, pts = curve(x0, 0, a, 0.9 + r() * 0.1, a * 0.4);
    stroke(I, pts, 1, 0.8, (t) => [2 + t * 1.5, 1]);
    if (k <= 1) { const [hx, hy] = pts[pts.length - 1]; for (let j = 0; j < 7; j++) put(I, Math.floor(hx * I.s + (j % 2 ? 1 : -1)), Math.floor((hy - j * 0.028) * I.s), 4 + (j % 2), 1); } }
  rim(I); return I;
}
// juniper: stiff, prickly sprays radiating from the base; the silver-blue bloom of the upper surfaces on the second row
function paintJuniper(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), n = 5 + style;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - 0.5) * 1.8 + (r() - 0.5) * 0.3, L = 0.62 + r() * 0.34, pts = curve(0.5 + (r() - 0.5) * 0.1, 0, a, L, a * 0.4), back = i % 2 ? -1 : 0;
    stroke(I, pts, 1.3, 0.8, (t) => [1.5 + back, 0]);
    for (let j = 1; j < pts.length; j++) { const [x, y] = pts[j], t = j / (pts.length - 1); for (const sd of [-1, 1]) { const aa = a + sd * (0.9 + 0.3 * r()), l = 0.07 + 0.06 * (1 - t);
      stroke(I, [[x, y], [x + Math.sin(aa) * l, y + Math.cos(aa) * l]], 1.6, 0.9, (tt) => [2.4 + t * 1.6 + back + (sd < 0 ? 0.6 : 0), sd < 0 && r() < 0.5 ? 1 : 0]); } }
  }
  rim(I); return I;
}
// kinnikinnick: a trailing woody stem with small, glossy, paddle-shaped leaves and a few red berries (second row)
function paintKinnick(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), y0 = 0.15 + r() * 0.15;
  for (let st = 0; st < 2; st++) {
    const pts = []; for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([0.05 + t * 0.9, y0 + st * 0.32 + Math.sin(t * 3 + seed) * 0.06]); }
    stroke(I, pts, 1.2, 1, () => [1.5, 0]);
    for (let i = 1; i < 12; i++) { const t = i / 12, [x, y] = pts[Math.min(5, Math.floor(t * 6))], sd = i % 2 ? 1 : -1, a = sd * (0.9 + 0.4 * r()) - 0.3;
      const mid = [[x, y], [x + Math.sin(a) * 0.09, y + Math.cos(a) * 0.09 * sd * sd + 0.02]];
      blade(I, mid, (u) => 0.035 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.1)), 0.7), (u, c) => [c < 0 ? 4.6 : 3.4, 0]); }
    if (k <= 1) for (let b = 0; b < 2 + style; b++) { const t = 0.2 + r() * 0.6, [x, y] = pts[Math.floor(t * 6)]; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(I, Math.floor(x * I.s) + dx, Math.floor((y + 0.05) * I.s) + dy, 5 + (dx + dy === 0 ? 1 : 0) - (dx * dy), 1); }
  }
  rim(I); return I;
}
// wildflowers: 0 lupine (blue-violet spike over palmate leaves), 1 paintbrush (scarlet bracts), 2 balsamroot (yellow heads,
// arrow leaves). Flowers on the first row (lupine, berry, flowers), leaves on the second (herb)
function paintFlower(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), n = style === 2 ? 2 : 3 + Math.floor(r() * 2);
  // leaves first
  if (style === 2) for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.5, mid = curve(0.5, 0, a, 0.48, a * 0.3); blade(I, mid, (t) => 0.1 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.6) * (t < 0.2 ? 0.5 : 1), (t, c) => [c < 0 ? 3.6 : 2.6, 1]); }
  else for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.55 + (r() - 0.5) * 0.2; stroke(I, curve(0.5, 0, a, 0.22 + r() * 0.08, a * 0.6), 2.2, 1.4, (t) => [2.2 + t * 1.6, 1]); }
  for (let i = 0; i < n; i++) {
    const x0 = 0.5 + (r() - 0.5) * 0.3, a = (x0 - 0.5) * 0.8 + (r() - 0.5) * 0.2, L = (style === 2 ? 0.78 : 0.7) + r() * 0.25, pts = curve(x0, 0, a, L, a * 0.3);
    stroke(I, pts, 1.1, 0.9, (t) => [2 + t, 1]);
    const [hx, hy] = pts[pts.length - 1];
    if (style === 0) for (let j = 0; j < 9; j++) { const t = j / 8, y = hy - 0.32 * (1 - t), w = 0.05 * (1 - 0.6 * t); stroke(I, [[hx - w, y], [hx + w, y + 0.01]], 1.8, 1.4, (u, sd) => [3 + t * 2 + (sd > 0 ? 0.6 : -0.3), 0]); }
    else if (style === 1) for (let j = 0; j < 5; j++) { const t = j / 4, y = hy - 0.16 * (1 - t); stroke(I, [[hx - 0.045 * (1 - t * 0.4), y], [hx + 0.045 * (1 - t * 0.4), y]], 2.4, 2, (u, sd) => [4 + t * 2 + (sd > 0 ? 0.5 : 0), 0]); }
    else for (let j = 0; j < 12; j++) { const aa = j / 12 * Math.PI * 2; stroke(I, [[hx, hy], [hx + Math.cos(aa) * 0.085, hy + Math.sin(aa) * 0.05]], 1.6, 1.2, (u) => [4.6 + (Math.sin(aa) > 0 ? 0.8 : 0), 0]); }
  }
  rim(I); return I;
}
// pine cone lying on its side: overlapping scales in rows, lit tops, open scales dark between
function paintCone(style, seed, k) {
  const I = img(32 >> k), s = I.s, r = rng(seed), len = 0.78 - style * 0.2, wid = 0.3 - style * 0.06, a = (r() - 0.5) * 0.5;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const px = (x + 0.5) / s - 0.5, py = (y + 0.5) / s - 0.3, u = px * Math.cos(a) + py * Math.sin(a), v = -px * Math.sin(a) + py * Math.cos(a), t = u / len + 0.5;
    if (t < 0 || t > 1) continue; const w = wid * 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.1)), 0.6) * (1 - 0.35 * t);
    if (Math.abs(v) > w) continue;
    const row = Math.floor(t * (s >= 16 ? 7 : 3)), scale = ((t * (s >= 16 ? 7 : 3)) % 1) > 0.7;
    put(I, x, y, 2.5 + (v > 0 ? 1.2 : 0) + (scale ? -1.4 : 0) + (row % 2) * 0.3, 0);
  }
  rim(I); return I;
}
// fallen branch: grey weathered wood with broken side twigs and lichen spots (second row)
function paintDeadwood(style, seed, k) {
  const I = img(32 >> k), r = rng(seed), y0 = 0.35 + r() * 0.3, pts = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([0.02 + t * 0.96, y0 + Math.sin(t * 2.4 + seed) * 0.08]); }
  stroke(I, pts, 3.4 - style, 1.6, (t, sd) => [sd > 0 ? 4 : 2.4, r() < 0.12 ? 1 : 0]);
  for (let i = 0; i < 4 + style; i++) { const t = 0.15 + r() * 0.75, [x, y] = pts[Math.floor(t * 6)], sd = r() < 0.5 ? 1 : -1, a = sd * (0.5 + r() * 0.6) + Math.PI / 2 * (r() < 0.5 ? 1 : -1) * 0.3;
    stroke(I, [[x, y], [x + Math.cos(a) * 0.18 * sd, y + Math.sin(a) * 0.2 * sd]], 1.6, 0.8, (u, s2) => [s2 > 0 ? 3.6 : 2.2, 0]); }
  rim(I); return I;
}
export const MOUNTAIN_FAMILIES = ['mgrass', 'juniper', 'kinnick', 'flower', 'cone', 'deadwood'];

// ---------------------------------------------------------------- sprites and prototypes
export function buildSprites() {
  const list = [], add = (fam, f, style, seed) => { list.push({ fam, levels: [0, 1, 2, 3].map((k) => f(style, seed, k)) }); return list.length - 1; };
  const ids = { grass: [], fern: [], herb: [] };
  GRASS_STYLES.forEach((_, s) => { for (let j = 0; j < 2; j++) ids.grass.push(add('grass', paintGrass, s, 100 + s * 7 + j * 131)); });
  FERN_STYLES.forEach((_, s) => ids.fern.push(add('fern', paintFern, s, 300 + s * 11)));
  HERB_STYLES.forEach((_, s) => { for (let j = 0; j < 2; j++) ids.herb.push(add('herb', paintHerb, s, 500 + s * 13 + j * 71)); });
  // mountain understory (appended, so the reference sprites keep their atlas cells)
  for (const f of MOUNTAIN_FAMILIES) ids[f] = [];
  MGRASS_STYLES.forEach((_, s) => { for (let j = 0; j < 2; j++) ids.mgrass.push(add('mgrass', paintMtnGrass, s, 700 + s * 7 + j * 131)); });
  for (let s = 0; s < 3; s++) ids.juniper.push(add('juniper', paintJuniper, s, 800 + s * 17));
  for (let s = 0; s < 2; s++) for (let j = 0; j < 2; j++) ids.kinnick.push(add('kinnick', paintKinnick, s, 850 + s * 13 + j * 7));
  for (let s = 0; s < 3; s++) for (let j = 0; j < 2; j++) ids.flower.push(add('flower', paintFlower, s, 900 + s * 19 + j * 5));
  for (let s = 0; s < 2; s++) ids.cone.push(add('cone', paintCone, s, 950 + s * 3));
  for (let s = 0; s < 2; s++) for (let j = 0; j < 2; j++) ids.deadwood.push(add('deadwood', paintDeadwood, s, 970 + s * 11 + j * 29));
  // atlas: level k is mip k; cell i at ((i % cols) * 32, floor(i / cols) * 32) >> k
  const W = UG.cols * UG.spr, Hh = Math.ceil(list.length / UG.cols) * UG.spr, mips = [];
  for (let k = 0; k < UG.levels; k++) {
    const w = W >> k, h = Hh >> k, d = new Uint8Array(w * h * 4), s = UG.spr >> k;
    list.forEach((sp, i) => { const L = sp.levels[k], ox = (i % UG.cols) * s, oy = Math.floor(i / UG.cols) * s;
      for (let y = 0; y < s; y++) d.set(L.d.subarray(y * s * 4, (y + 1) * s * 4), ((oy + y) * w + ox) * 4); });
    mips.push({ w, h, d });
  }
  // level-0 bounding box of each sprite (cards are trimmed to it: fewer empty fragments)
  const bbox = list.map((sp) => { const L = sp.levels[0]; let x0 = 32, y0 = 32, x1 = 0, y1 = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (opaque(L, x, y)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
    return [x0, y0, Math.max(x1, x0 + 1), Math.max(y1, y0 + 1)]; });
  return { list, ids, mips, W, H: Hh, bbox };
}
// card record (4 texels): origin xyz + sprite | T*mpp xyz + u0 | B*mpp xyz + v0 | u1, v1, flex, rows (main * 64 + second)
function card(O, T, B, mpp, sp, bb, flex, rows) {
  return [O[0], O[1], O[2], sp, T[0] * mpp, T[1] * mpp, T[2] * mpp, bb[0], B[0] * mpp, B[1] * mpp, B[2] * mpp, bb[1], bb[2], bb[3], flex, rows[0] * 64 + rows[1]];
}
export function buildPrototypes(SP) {
  const protos = { grass: [], fern: [], herb: [] }, cards = [];
  const rowsOf = (f) => UG_ROWS[f];
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  // grasses: three crossed upright cards; the sprite's bottom centre sits on the plant's base
  for (let v = 0; v < 8; v++) {
    const r = rng(9000 + v), H = 0.34 + r() * 0.18, base = r() * Math.PI, start = cards.length / 16;
    const style = v % 5, pool = SP.ids.grass.filter((id, i) => Math.floor(i / 2) === style || r() < 0.15);
    for (let c = 0; c < UG.K.grass; c++) {
      const a = base + c * Math.PI / 3, T = [Math.cos(a), 0, Math.sin(a)], mpp = H * (0.85 + 0.3 * r()) / 32, sp = pick(r, pool.length ? pool : SP.ids.grass);
      const off = [(r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.06], O = [off[0] - T[0] * 16 * mpp, 0, off[2] - T[2] * 16 * mpp];
      cards.push(...card(O, T, [0, 1, 0], mpp, sp, SP.bbox[sp], UG.flex.grass, rowsOf('grass')));
    }
    protos.grass.push({ start, k: UG.K.grass });
  }
  // ferns: fronds radiating from the crown, inclined outward (inner fronds upright, outer ones spreading)
  for (let v = 0; v < 6; v++) {
    const r = rng(9100 + v), start = cards.length / 16, L = 0.6 + r() * 0.25, styles = [v, (v + 1 + Math.floor(r() * 4)) % 6];
    for (let c = 0; c < UG.K.fern; c++) {
      const phi = c * Math.PI * 2 / UG.K.fern + (r() - 0.5) * 0.6, th = 0.35 + r() * 0.55 + (c % 2) * 0.15;
      const B = [Math.sin(th) * Math.cos(phi), Math.cos(th), Math.sin(th) * Math.sin(phi)], T = [-Math.sin(phi), 0, Math.cos(phi)];
      const mpp = L * (0.8 + 0.35 * r()) / 32, sp = SP.ids.fern[styles[r() < 0.7 ? 0 : 1]];
      const O = [B[0] * 0.04 - T[0] * 16 * mpp, 0.02, B[2] * 0.04 - T[2] * 16 * mpp];
      cards.push(...card(O, T, B, mpp, sp, SP.bbox[sp], UG.flex.fern, rowsOf('fern')));
    }
    protos.fern.push({ start, k: UG.K.fern });
  }
  // broadleaf: a rosette of leaves on petioles, tilted up from the ground; the last card is a younger upright leaf
  for (let v = 0; v < 8; v++) {
    const r = rng(9200 + v), start = cards.length / 16, style = v % 5, pool = SP.ids.herb.filter((id, i) => Math.floor(i / 2) === style), Ls = 0.13 + r() * 0.1;
    for (let c = 0; c < UG.K.herb; c++) {
      const last = c === UG.K.herb - 1, phi = c * Math.PI * 2 / (UG.K.herb - 1) + (r() - 0.5) * 0.7, al = last ? 1.1 + r() * 0.3 : 0.22 + r() * 0.45;
      const B = [Math.cos(al) * Math.cos(phi), Math.sin(al), Math.cos(al) * Math.sin(phi)], T = [-Math.sin(phi), 0, Math.cos(phi)];
      const mpp = Ls * (last ? 0.7 : 0.85 + 0.3 * r()) / 32, sp = pick(r, pool);
      const O = [-T[0] * 16 * mpp, 0.015, -T[2] * 16 * mpp];
      cards.push(...card(O, T, B, mpp, sp, SP.bbox[sp], UG.flex.herb, rowsOf('herb')));
    }
    protos.herb.push({ start, k: UG.K.herb });
  }
  // ---- mountain understory prototypes (conifer biomes), appended after the reference ones
  const R = OVERLAY_ROWS, upright = (fam, v, H, k, rows, pool, spread = 0) => { // crossed upright cards around the base
    const r = rng(9300 + v * 7 + fam.length * 131), start = cards.length / 16, base = r() * Math.PI;
    for (let c = 0; c < k; c++) { const a = base + c * Math.PI / k, T = [Math.cos(a), 0, Math.sin(a)], mpp = H * (0.85 + 0.3 * r()) / 32, sp = pick(r, pool);
      const th = spread * (r() - 0.5), B = [Math.sin(th) * -T[2], Math.cos(th), Math.sin(th) * T[0]];
      const off = [(r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.05], O = [off[0] - T[0] * 16 * mpp, 0, off[2] - T[2] * 16 * mpp];
      cards.push(...card(O, T, B, mpp, sp, SP.bbox[sp], UG.flex[fam], rows)); }
    protos[fam].push({ start, k });
  };
  const spreading = (fam, v, L, k, rows, pool, thLo, thHi, y = 0.02) => { // cards radiating from the crown, inclined outward
    const r = rng(9400 + v * 11 + fam.length * 97), start = cards.length / 16;
    for (let c = 0; c < k; c++) { const phi = c * Math.PI * 2 / k + (r() - 0.5) * 0.7, th = thLo + r() * (thHi - thLo);
      const B = [Math.sin(th) * Math.cos(phi), Math.cos(th), Math.sin(th) * Math.sin(phi)], T = [-Math.sin(phi), 0, Math.cos(phi)], mpp = L * (0.8 + 0.35 * r()) / 32, sp = pick(r, pool);
      cards.push(...card([B[0] * 0.03 - T[0] * 16 * mpp, y, B[2] * 0.03 - T[2] * 16 * mpp], T, B, mpp, sp, SP.bbox[sp], UG.flex[fam], rows)); }
    protos[fam].push({ start, k });
  };
  for (const f of MOUNTAIN_FAMILIES) protos[f] = [];
  for (let v = 0; v < 6; v++) upright('mgrass', v, 0.42 + 0.06 * (v % 3), UG.K.mgrass, [R.mtnGrass, R.dryLeaf], SP.ids.mgrass.filter((id, i) => Math.floor(i / 2) === v % 3));
  for (let v = 0; v < 4; v++) spreading('juniper', v, 0.55 + 0.12 * (v % 2), UG.K.juniper, [R.juniper, R.lichen], SP.ids.juniper, 0.75, 1.3, 0.03);
  for (let v = 0; v < 4; v++) spreading('kinnick', v, 0.36, UG.K.kinnick, [R.kinnick, R.berry], SP.ids.kinnick, 1.3, 1.48, 0.01);
  for (let v = 0; v < 6; v++) { const st = v % 3; upright('flower', v, 0.38 + 0.08 * (st === 2 ? 1 : 0), UG.K.flower, [[R.lupine, R.berry, R.flowers][st], R.herb], SP.ids.flower.filter((id, i) => Math.floor(i / 2) === st)); }
  for (let v = 0; v < 2; v++) { const r = rng(9500 + v), start = cards.length / 16; // cones: two crossed cards, low, tipped a little
    for (let c = 0; c < UG.K.cone; c++) { const a = r() * Math.PI + c * 1.6, T = [Math.cos(a), 0, Math.sin(a)], mpp = (0.1 + 0.03 * v) / 32, sp = SP.ids.cone[v], B = [0, 1, 0];
      cards.push(...card([-T[0] * 16 * mpp + (c - 0.5) * 0.05, -0.012, -T[2] * 16 * mpp], T, B, mpp, sp, SP.bbox[sp], 0, [R.pineBark, R.needleLitter])); } // cones on the ponderosa bark ramp
    protos.cone.push({ start, k: UG.K.cone }); }
  for (let v = 0; v < 4; v++) { const r = rng(9600 + v), start = cards.length / 16, L = 1.1 + 0.4 * v, phi = r() * Math.PI; // fallen branches: one lying card and one raised
    for (let c = 0; c < UG.K.deadwood; c++) { const th = c ? 1.25 : 1.5, B = [Math.sin(th) * Math.cos(phi + Math.PI / 2), Math.cos(th), Math.sin(th) * Math.sin(phi + Math.PI / 2)], T = [Math.cos(phi), 0, Math.sin(phi)], mpp = L / 32, sp = SP.ids.deadwood[v];
      cards.push(...card([-T[0] * 16 * mpp - B[0] * 16 * mpp * 0.6, 0.02, -T[2] * 16 * mpp - B[2] * 16 * mpp * 0.6], T, B, mpp, sp, SP.bbox[sp], 0, [R.weathered, R.lichen])); }
    protos.deadwood.push({ start, k: UG.K.deadwood }); }
  const rows = Math.ceil(cards.length / 16 / 1024), tex = new Float32Array(4096 * rows * 4); tex.set(cards);
  return { protos, cardTex: tex, cardRows: rows, nCards: cards.length / 16 };
}

// ---------------------------------------------------------------- instances, chunks
// instance record (8 floats): pos.xyz, scale | rotation, first card, tint step, LOD rank. Per family the plants are
// sorted by chunk, then by rank, so a prefix of a chunk is an even thinning of it (distance LOD draws prefixes).
function packFamily(list, protos, half) {
  const C = UG.chunk, cn = Math.ceil(half * 2 / C), key = (p) => Math.min(cn - 1, Math.floor((p.z + half) / C)) * cn + Math.min(cn - 1, Math.floor((p.x + half) / C));
  const sorted = list.map((p) => ({ p, k: key(p) })).sort((a, b) => a.k - b.k || a.p.rank - b.p.rank);
  const inst = new Float32Array(sorted.length * 8), chunks = [];
  sorted.forEach(({ p, k }, i) => {
    inst.set([p.x, p.y, p.z, p.scale, p.rot, protos[p.variant % protos.length].start, p.tint, p.rank], i * 8);
    let c = chunks[chunks.length - 1];
    if (!c || c.key !== k) { c = { key: k, start: i, count: 0, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, y0: 1e9, y1: -1e9, smax: 0 }; chunks.push(c); }
    c.count++; c.x0 = Math.min(c.x0, p.x); c.x1 = Math.max(c.x1, p.x); c.z0 = Math.min(c.z0, p.z); c.z1 = Math.max(c.z1, p.z); c.y0 = Math.min(c.y0, p.y); c.y1 = Math.max(c.y1, p.y); c.smax = Math.max(c.smax, p.scale);
  });
  for (const c of chunks) { c.c = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2 + 0.4, (c.z0 + c.z1) / 2]; c.r = Math.hypot(c.x1 - c.x0, c.y1 - c.y0 + 1.2, c.z1 - c.z0) / 2 + 0.8; }
  return { inst, chunks, n: sorted.length };
}

let SPRITES = null, PROTOS = null;
// everything the understory needs for one tree population and one set of ecological controls
export function generateUnderstory(ctx, opt = {}) {
  const t0 = performance.now();
  SPRITES = SPRITES || buildSprites(); PROTOS = PROTOS || buildPrototypes(SPRITES);
  const F = buildFields(ctx, opt), t1 = performance.now();
  const plants = placeUnderstory(ctx, F, Object.fromEntries(Object.entries(PROTOS.protos).map(([k, v]) => [k, v.length])), opt), t2 = performance.now();
  const G = groundAmounts(F, plants, opt), tex = ecoTextures(F, G);
  const fam = {}; for (const f of Object.keys(FAMILIES)) fam[f] = packFamily(plants[f], PROTOS.protos[f], ctx.half);
  const counts = Object.fromEntries(Object.entries(fam).map(([k, v]) => [k, v.n]));
  return { sprites: SPRITES, protos: PROTOS, fields: F, ground: G, tex, fam, counts, ms: { fields: t1 - t0, place: t2 - t1, total: performance.now() - t0 }, sig: JSON.stringify([opt, ctx.trees.length]) };
}
