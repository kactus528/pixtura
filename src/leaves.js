// Authored leaf-cluster sprites for the botanical canopy (approach D).
// Each sprite is 16x16 art pixels with 2-bit ROLES (not colours):
//   . transparent   # dark (shadow-side edge, midrib, stem)   o leaf body   + lit edge
// The shader picks colours from the material palette and the canopy's mass lighting, so one atlas serves
// every palette, time of day and season. Sprites are laid out by an explicit leaf arrangement
// (stem point, leaf angle, length, width, lobes), rasterised once, and can be edited as text.
// Artistic LOD: levels 8, 4 and 2 px are derived by rule (coverage majority, role priority), so a leaf
// cluster simplifies into a pixel cluster and then into a mass, rather than into noise.

const LIGHT = [-0.6, 0.8]; // authored light from the upper left (sprite space, y up)

function rasterCluster(leaves, stem) {
  const N = 16, g = Array.from({ length: N }, () => new Array(N).fill(0));
  const put = (x, y, r) => { if (x >= 0 && y >= 0 && x < N && y < N) g[y][x] = r; };
  // stems first (leaves overlap them)
  for (const [x0, y0, x1, y1] of stem || []) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) put(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), 1);
  }
  for (const L of leaves) {
    const { x, y, a, len, lobes = 0 } = L, wid = L.wid * 1.45;
    const ca = Math.cos(a), sa = Math.sin(a);
    const inside = (px, py) => {
      const dx = px - x, dy = py - y, u = (dx * ca + dy * sa) / len, v = -dx * sa + dy * ca;
      if (u < 0 || u > 1) return null;
      let w = wid * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 0.75);
      if (lobes) w *= 0.72 + 0.28 * Math.abs(Math.cos(Math.PI * lobes * u));
      return Math.abs(v) <= w ? { u, v } : null;
    };
    const mask = [];
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const h = inside(px + 0.5, py + 0.5); if (h) mask.push([px, py, h]);
    }
    const has = new Set(mask.map(([px, py]) => px + py * N));
    for (const [px, py, h] of mask) {
      const edgeN = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !has.has(px + dx + (py + dy) * N));
      let r = 2;
      if (edgeN.length) {
        // which side of the leaf faces the light: lit edge (+) toward it, dark edge (#) away from it
        const nx = edgeN.reduce((s, [dx]) => s + dx, 0), ny = edgeN.reduce((s, [, dy]) => s + dy, 0);
        r = nx * LIGHT[0] + ny * LIGHT[1] > 0.05 ? 3 : 1;
      } else if (len >= 10 && Math.abs(h.v) < 0.5 && h.u > 0.2 && h.u < 0.75) r = 1; // midrib (large leaves only)
      else if (h.v * (-sa * LIGHT[0] + ca * LIGHT[1]) > wid * 0.5) r = 3; // the lit half of a leaf catches a band of light
      put(px, py, r);
    }
  }
  // gaps: a leaf over another leaf keeps a 1 px dark seam on the lower side (layering, never noise)
  return g;
}

// the authored arrangements (y up; stem points near the bottom centre)
const D = Math.PI / 180;
const ARR = [
  { name: 'oak three', stem: [[8, 0, 8, 4]], leaves: [{ x: 8, y: 4, a: 100 * D, len: 11, wid: 2.6, lobes: 2 }, { x: 8, y: 4, a: 150 * D, len: 8, wid: 2.2, lobes: 1.5 }, { x: 8, y: 4, a: 35 * D, len: 9, wid: 2.3, lobes: 1.5 }] },
  { name: 'oak pair', stem: [[6, 0, 7, 3]], leaves: [{ x: 7, y: 3, a: 70 * D, len: 12, wid: 2.8, lobes: 2 }, { x: 7, y: 3, a: 130 * D, len: 9, wid: 2.3, lobes: 1.5 }] },
  { name: 'spray of four', stem: [[9, 0, 8, 3], [8, 3, 6, 6]], leaves: [{ x: 6, y: 6, a: 120 * D, len: 8, wid: 2, lobes: 1.5 }, { x: 6, y: 6, a: 70 * D, len: 9, wid: 2.1, lobes: 1.5 }, { x: 8, y: 3, a: 20 * D, len: 8, wid: 2, lobes: 1.5 }, { x: 8, y: 3, a: 165 * D, len: 6, wid: 1.8 }] },
  { name: 'drooping', stem: [[3, 15, 7, 11]], leaves: [{ x: 7, y: 11, a: -60 * D, len: 11, wid: 2.5, lobes: 2 }, { x: 7, y: 11, a: -15 * D, len: 8, wid: 2.1, lobes: 1.5 }, { x: 7, y: 11, a: -110 * D, len: 7, wid: 2 }] },
  { name: 'single large', stem: [[7, 0, 7, 2]], leaves: [{ x: 7, y: 2, a: 82 * D, len: 13, wid: 3.4, lobes: 2.5 }] },
  { name: 'fan of five', stem: [[8, 0, 8, 5]], leaves: [{ x: 8, y: 5, a: 90 * D, len: 10, wid: 2, lobes: 1.5 }, { x: 8, y: 5, a: 140 * D, len: 8, wid: 1.8 }, { x: 8, y: 5, a: 40 * D, len: 8, wid: 1.8 }, { x: 8, y: 5, a: 185 * D, len: 6, wid: 1.6 }, { x: 8, y: 5, a: -5 * D, len: 6, wid: 1.6 }] },
  { name: 'side twig', stem: [[0, 3, 9, 7]], leaves: [{ x: 4, y: 5, a: 110 * D, len: 7, wid: 1.9 }, { x: 9, y: 7, a: 55 * D, len: 9, wid: 2.3, lobes: 1.5 }, { x: 9, y: 7, a: 5 * D, len: 6, wid: 1.8 }, { x: 6, y: 6, a: -50 * D, len: 6, wid: 1.7 }] },
  { name: 'small pair', stem: [[8, 1, 8, 4]], leaves: [{ x: 8, y: 4, a: 115 * D, len: 7, wid: 1.9, lobes: 1 }, { x: 8, y: 4, a: 55 * D, len: 7, wid: 1.9, lobes: 1 }] },
];

const CH = ['.', '#', 'o', '+'];

// ---- conifer needle sprays (sprites 8..17). A spray is a whole needle-covered branchlet system seen from above: the
// rachis runs up the sprite from its base (the base points back toward the branch), side branchlets carry needles drawn
// as 1 px strokes. No single needle is ever geometry: the card is the branch. Back strokes (the far side of the spray,
// needles hanging below the rachis) are dark; front strokes take the lit edge on the side facing the authored light.
// Sprays keep their mass at coarse levels (minOp 1): a distant conifer reads as a dark, solid tier, not a dissolving one.
function rng16(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function rasterSpray(style, seed) {
  const N = 16, g = Array.from({ length: N }, () => new Array(N).fill(0)), front = Array.from({ length: N }, () => new Array(N).fill(false));
  const r = rng16(seed * 2654435761 + 17);
  const line = (x0, y0, x1, y1, fr) => { const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.4));
    for (let i = 0; i <= n; i++) { const x = Math.floor(x0 + (x1 - x0) * i / n), y = Math.floor(y0 + (y1 - y0) * i / n);
      if (x >= 0 && y >= 0 && x < N && y < N) { if (fr || !g[y][x]) g[y][x] = fr ? 2 : 1; if (fr) front[y][x] = true; } } };
  const needles = (x0, y0, x1, y1, step, len, ang, both, fr, fwd = 1) => { // needles along a twig: ang from the twig direction
    const L = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / L, dy = (y1 - y0) / L;
    for (let s = step * 0.5; s <= L; s += step) { const px = x0 + dx * s, py = y0 + dy * s, k = len * (1 - 0.35 * (s / L) ** 2) * (0.8 + 0.4 * r());
      for (const sd of both ? [-1, 1] : [r() < 0.5 ? -1 : 1]) { const a = sd * ang * (0.85 + 0.3 * r()), c = Math.cos(a), sn = Math.sin(a);
        line(px, py, px + (dx * c - dy * sn) * k * fwd, py + (dx * sn + dy * c) * k, fr && (sd < 0 || r() < 0.6)); } } };
  const bend = (r() - 0.5) * 2.2;
  if (style === 'fir' || style === 'spruce' || style === 'core') {
    const sp = style === 'fir' ? 3.0 : style === 'spruce' ? 2.3 : 1.9, top = style === 'core' ? 15.5 : 15;
    // back layer: needles hanging under the rachis (dark), then the pinnate branchlets, then the rachis itself
    for (let y = 1; y < top - 1; y += sp) { const side = (Math.round(y / sp) % 2 ? 1 : -1), t = y / top, Lb = (style === 'fir' ? 8.6 : style === 'spruce' ? 6.8 : 8.2) * (1 - 0.55 * t) * (0.85 + 0.3 * r());
      const bx = 8 + bend * t * t, a = (style === 'spruce' ? 1.1 : 1.0) + (r() - 0.5) * 0.3;
      for (const sd of style === 'fir' ? [side, r() < 0.25 ? -side : 0] : [-1, 1]) { if (!sd) continue;
        const ex = bx + sd * Math.sin(a) * Lb, ey = y + Math.cos(a) * Lb;
        line(bx + sd * 0.8, y - 1, ex + sd * 0.5, ey - 1.6, false); // shadowed underside, offset down
        needles(bx, y, ex, ey, style === 'fir' ? 1.4 : 1.1, style === 'fir' ? 1.5 : 1.3, style === 'spruce' ? 1.25 : 1.35, true, true); } }
    line(8, 0, 8 + bend * 0.25, 7, true); line(8 + bend * 0.25, 7, 8 + bend, top, true);
    needles(8 + bend * 0.5, 4, 8 + bend, top, 1.2, style === 'fir' ? 1.6 : 1.3, 1.1, true, true);
  } else if (style === 'ponderosa') {
    // a short twig ending in two or three foxtail tufts of long needles radiating forward
    const tufts = [[8 + bend * 0.4, 8.5, 0], [3.8 + r(), 10.5 + r(), -0.6], [12.2 - r(), 9.8 + r(), 0.6]].slice(0, 2 + (r() < 0.6 ? 1 : 0));
    for (const [cx, cy] of tufts) line(8, 0, cx, cy - 1.5, false);
    line(8, 0, 8 + bend * 0.3, 6, true);
    for (const [cx, cy, a0] of tufts) {
      const n = 11 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) { const a = a0 + (i / (n - 1) - 0.5) * 2.7 + (r() - 0.5) * 0.25, L = (4.2 + 2.6 * r()) * (1 - 0.25 * Math.abs(i / (n - 1) - 0.5) * 2);
        const fr = Math.cos(a - a0) > 0.2 || r() < 0.3; line(cx, cy - 1.2, cx + Math.sin(a) * L, cy - 1.2 + Math.cos(a) * L - 0.5 * (Math.sin(a) ** 2) * L * 0.4, fr); }
    }
  } else { // lodgepole: a twig with a side twig, short stiff needles crowded on the outer two thirds (bottlebrush)
    const sx = r() < 0.5 ? -1 : 1;
    line(8, 0, 8 + bend * 0.5, 14.5, true); line(8 + bend * 0.15, 5, 8 + sx * 5.5, 11.5, true);
    needles(8 + bend * 0.15, 4.5, 8 + bend * 0.5, 15, 0.8, 2.6, 0.75, true, true);
    needles(8 + bend * 0.15 + sx * 1.5, 6.6, 8 + sx * 5.8, 12, 0.85, 2.3, 0.8, true, true);
    needles(8, 1, 8 + bend * 0.15, 4.5, 1.6, 1.4, 1.0, true, false);
  }
  // roles: back strokes dark; front strokes lit on the side open toward the light, dark on the side away from it
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (g[y][x] === 2) {
    const op = (a, b) => a >= 0 && b >= 0 && a < N && b < N && g[b][a] > 0;
    const nx = (op(x - 1, y) ? 0 : -1) + (op(x + 1, y) ? 0 : 1), ny = (op(x, y - 1) ? 0 : -1) + (op(x, y + 1) ? 0 : 1), l = nx * LIGHT[0] + ny * LIGHT[1];
    g[y][x] = l > 0.3 ? 3 : l < -0.5 && !op(x + 1, y - 1) ? 1 : 2;
  }
  return g;
}
export const SPRAY_STYLES = ['fir', 'fir', 'spruce', 'spruce', 'ponderosa', 'ponderosa', 'lodgepole', 'lodgepole', 'core', 'core'];
export const SPRAY_BASE = ARR.length; // first spray sprite index (8)
export const LEAF_SPRITES = ARR.map((A) => ({ name: A.name, rows: rasterCluster(A.leaves, A.stem).slice().reverse().map((r) => r.map((v) => CH[v]).join('')) }))
  .concat(SPRAY_STYLES.map((st, i) => ({ name: `${st} spray ${i % 2 ? 'B' : 'A'}`, minOp: 1, rows: rasterSpray(st, 31 + i * 7).slice().reverse().map((r) => r.map((v) => CH[v]).join('')) })));

// rows are written top row first (as you would draw them); pixel y is up in the shader
function toGrid(rows) { return rows.slice().reverse().map((r) => [...r].map((c) => Math.max(0, CH.indexOf(c)))); }
// artistic LOD: 2x2 -> 1. Coverage by majority (>= 2 of 4 keep it opaque, so thin stems and gaps survive
// as long as possible); role = most frequent, ties to the brighter role on the lit side.
export function down(g, minOp = 2) {
  const n = g.length / 2, o = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const q = [g[2 * y][2 * x], g[2 * y][2 * x + 1], g[2 * y + 1][2 * x], g[2 * y + 1][2 * x + 1]];
    const op = q.filter((v) => v > 0);
    if (op.length < minOp) continue;
    const cnt = [0, 0, 0, 0]; op.forEach((v) => cnt[v]++);
    let best = 2; for (const r of [3, 2, 1]) if (cnt[r] > cnt[best]) best = r;
    o[y][x] = best;
  }
  return o;
}
// pack for GLSL: per sprite, 16+8+4+2 rows; one uint per row, 2 bits per pixel (x = bit pair)
export function packLeafSprites(sprites = LEAF_SPRITES) {
  const out = [];
  for (const s of sprites) {
    for (const g of spriteLevels(s)) for (const row of g) { let u = 0; row.forEach((v, x) => { u += v * 2 ** (2 * x); }); out.push(u >>> 0); }
  }
  return out;
}
// the four role grids of a sprite (16, 8, 4, 2 px), y up: the one rule shared by the shader table and the outlines
export function spriteLevels(s) { let g = toGrid(s.rows); const out = []; for (let lv = 0; lv < 4; lv++) { out.push(g); g = down(g, s.minOp || 2); } return out; }
export const LEAF_COUNT = LEAF_SPRITES.length;
