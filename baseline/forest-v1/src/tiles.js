// "Authored" tile art for rendering mode 3: palette-index tiles drawn by small artist routines,
// each with hand-simplified LOD variants (32px, 16px, 8px for a 2 m tile) instead of mipmaps.
// Values are ramp indices (0..7) so lighting can shift them along the material's palette.
import { NSLOT } from './scene.js';
import { FAMILY } from './materials.js';
import { rng } from './math.js';

const W = 96, H = 32 * NSLOT;

function voronoiTile(n, cellsN, seed) {
  const r = rng(seed), pts = [];
  for (let i = 0; i < cellsN; i++) pts.push([r() * n, r() * n, r()]);
  const id = new Float32Array(n * n), edge = new Uint8Array(n * n), up = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let b = 1e9, b2 = 1e9, bi = 0;
    pts.forEach((p, i) => {
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const dx = x + 0.5 - (p[0] + ox * n), dy = y + 0.5 - (p[1] + oy * n);
        const d = Math.max(Math.abs(dx), Math.abs(dy)) * 0.8 + Math.min(Math.abs(dx), Math.abs(dy)) * 0.4;
        if (d < b) { b2 = b; b = d; bi = i; } else if (d < b2) b2 = d;
      }
    });
    id[y * n + x] = pts[bi][2]; edge[y * n + x] = b2 - b < 1 ? 1 : 0;
    up[y * n + x] = (y + 0.5) > pts[bi][1] ? 1 : 0;
  }
  return { id, edge, up };
}

function author(fam, variant, n, k, seed) {
  const t = new Uint8Array(n * n).fill(3), r = rng(seed + k * 101);
  const set = (x, y, v) => { t[((y % n + n) % n) * n + ((x % n + n) % n)] = v; };
  if (fam === FAMILY.stone && variant >= 1) {
    const ch = n / 4, bw = n / 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const row = Math.floor(y / ch), off = (row % 2) * (bw / 2) + (row === 3 ? 3 : 0) * (n / 32);
      const lx = (x + off) % bw, ly = y % ch;
      let v = 3;
      if (k === 2) v = row % 2 ? 3 : 2;
      else {
        const blk = Math.floor((x + off) / bw) + row * 7;
        v = 3 + (((blk * 37) % 5) === 0 ? -1 : ((blk * 13) % 7 === 0 ? 1 : 0));
        if (ly === 0) v = 1;
        else if (k === 0 && lx === 0) v = 1;
        else if (ly === ch - 1) v += 1;
        if (k === 0 && v === 3 && r() < 0.08) v = r() < 0.5 ? 2 : 4;
      }
      t[y * n + x] = v;
    }
    if (k === 0) for (let i = 0; i < 2; i++) { let x = Math.floor(r() * n), y = Math.floor(r() * n); for (let s = 0; s < 6; s++) { set(x, y, 1); x += r() < 0.5 ? 1 : 0; y += r() < 0.6 ? 1 : -1; } }
  } else if (fam === FAMILY.stone) {
    const v = voronoiTile(n, k === 0 ? 7 : k === 1 ? 5 : 3, seed);
    for (let i = 0; i < n * n; i++) t[i] = v.edge[i] && k < 2 ? (v.up[i] ? 4 : 1) : 2 + Math.floor(v.id[i] * 3);
  } else if (fam === FAMILY.grass) {
    for (let i = 0; i < n * n; i++) t[i] = r() < 0.25 ? 2 : 3;
    const tufts = k === 0 ? 40 : k === 1 ? 12 : 4;
    for (let i = 0; i < tufts; i++) { const x = Math.floor(r() * n), y = Math.floor(r() * n); set(x, y, 5); if (k < 2) set(x, y - 1, 4); set(x, y - (k < 2 ? 2 : 1), 2); }
  } else if (fam === FAMILY.dirt) {
    for (let i = 0; i < n * n; i++) t[i] = r() < 0.18 ? 2 : r() < 0.12 ? 4 : 3;
    if (k < 2) for (let i = 0; i < (k === 0 ? 10 : 4); i++) { const x = Math.floor(r() * n), y = Math.floor(r() * n); set(x, y, 5); set(x, y - 1, 1); }
  } else if (fam === FAMILY.wood && variant === 1) {
    const v = voronoiTile(n, k === 0 ? 10 : 6, seed);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = v.edge[y * n + x]; t[y * n + x] = e && k < 2 ? 1 : (x % 4 === 0 && k === 0 ? 2 : 3 + (v.id[y * n + x] > 0.7 ? 1 : 0)); }
  } else if (fam === FAMILY.wood && variant === 3) {
    const rh = n / 6 | 0 || 1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const row = Math.floor(y / rh), lx = (x + (row % 2) * (n / 8)) % (n / 4 | 1); t[y * n + x] = y % rh === 0 ? 1 : (lx === 0 && k === 0 ? 2 : (y % rh === rh - 1 ? 4 : 3)); }
  } else if (fam === FAMILY.wood) {
    const ph = Math.max(2, n / 8);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const row = Math.floor(y / ph), ly = y % ph;
      let v = 3 + (row % 3 === 1 ? -1 : 0);
      if (ly === 0) v = 1; else if (ly === ph - 1) v = 4;
      if (k === 0 && ly > 0 && ly < ph - 1 && ((x * 7 + row * 13) % 11 === 0)) v = 2;
      t[y * n + x] = v;
    }
    if (k === 0) { const kx = Math.floor(r() * n), ky = Math.floor(r() * n / ph) * ph + 2; set(kx, ky, 1); set(kx + 1, ky, 2); set(kx - 1, ky, 2); }
  } else if (fam === FAMILY.metal) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) t[y * n + x] = (x + y) % 11 === 0 && k === 0 ? 4 : 3;
    if (k === 0) for (let y = 4; y < n; y += 8) for (let x = 4; x < n; x += 8) { set(x, y, 6); set(x, y - 1, 1); }
  } else if (fam === FAMILY.water) {
    for (let i = 0; i < n * n; i++) t[i] = 3;
    const st = k === 0 ? 24 : k === 1 ? 8 : 3;
    for (let i = 0; i < st; i++) { const x = Math.floor(r() * n), y = Math.floor(r() * n), L = 2 + Math.floor(r() * 4); for (let j = 0; j < L; j++) set(x + j, y, r() < 0.3 ? 5 : 4); set(x + 1, y + 1, 2); }
  } else if (fam === FAMILY.foliage) {
    const v = voronoiTile(n, k === 0 ? 14 : k === 1 ? 7 : 3, seed);
    for (let i = 0; i < n * n; i++) t[i] = v.edge[i] && !v.up[i] && k < 2 ? 1 : (v.up[i] ? 4 : 2) + (v.id[i] > 0.6 ? 1 : 0) - (v.id[i] < 0.2 ? 1 : 0);
  } else if (fam === FAMILY.fire) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const f = Math.sin(x * 0.8) * 2 + Math.sin(y * 0.6 + x * 0.3) * 2; t[y * n + x] = Math.max(1, Math.min(7, Math.round(4 + f))); }
  }
  return t;
}

export function buildTiles(ml) {
  const out = new Uint8Array(W * H);
  for (let s = 0; s < NSLOT; s++) {
    const id = ml.slots[s];
    if (!id) continue;
    const m = ml.resolve(id);
    const fam = m.params.family | 0, variant = Math.round(m.params.variant || 0);
    for (let k = 0; k < 3; k++) {
      const n = 32 >> k, t = author(fam, variant, n, k, 1000 + s * 17);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[(s * 32 + y) * W + k * 32 + x] = t[y * n + x];
    }
  }
  return { data: out, w: W, h: H };
}
