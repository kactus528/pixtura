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
export const LEAF_SPRITES = ARR.map((A) => ({ name: A.name, rows: rasterCluster(A.leaves, A.stem).slice().reverse().map((r) => r.map((v) => CH[v]).join('')) }));

// rows are written top row first (as you would draw them); pixel y is up in the shader
function toGrid(rows) { return rows.slice().reverse().map((r) => [...r].map((c) => Math.max(0, CH.indexOf(c)))); }
// artistic LOD: 2x2 -> 1. Coverage by majority (>= 2 of 4 keep it opaque, so thin stems and gaps survive
// as long as possible); role = most frequent, ties to the brighter role on the lit side.
function down(g) {
  const n = g.length / 2, o = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const q = [g[2 * y][2 * x], g[2 * y][2 * x + 1], g[2 * y + 1][2 * x], g[2 * y + 1][2 * x + 1]];
    const op = q.filter((v) => v > 0);
    if (op.length < 2) continue;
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
    let g = toGrid(s.rows);
    for (let lv = 0; lv < 4; lv++) {
      for (const row of g) { let u = 0; row.forEach((v, x) => { u += v * 2 ** (2 * x); }); out.push(u >>> 0); }
      g = down(g);
    }
  }
  return out;
}
export const LEAF_COUNT = 8;
