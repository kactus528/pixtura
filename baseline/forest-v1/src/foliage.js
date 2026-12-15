// Hierarchical foliage simplification (Battlefield Lab, performance step 2). Everything here runs once at load time.
//  1. interior elimination: a coarse opacity grid of the crown; a card is buried when every one of 26 directions out of
//     the crown is (nearly) blocked by other leaves. Most buried cards go; a hashed share stays so the inside of the
//     crown still has depth when the viewer stands under or inside it.
//  2. nested clusters: the remaining cards are merged pairwise (neighbours facing similar ways) into clusters, level after
//     level, until 50 %, 25 % and 10 % of the original card count remain. Each cluster becomes one card whose texture is
//     baked from its member cards (bfrender.js), so a crown keeps its volume, holes and parallax between clusters and
//     only loses detail inside a cluster. Levels nest, so every cluster's members are one contiguous run of an index list.
//  3. tight outlines: 8-sided polygons around the opaque pixels of each leaf sprite at each sprite level, and around each
//     cluster's member cards, so fewer transparent fragments are rasterised than with rectangles.
// Card layout (16 floats, see botany.emitLeavesD): centre xyz, size | T xyz, sprite offset | B xyz, occlusion |
// mass normal xyz, sprite + seed.
import { v3 } from './math.js';
import { LEAF_SPRITES } from './leaves.js';

const CH = ['.', '#', 'o', '+'];
const hash = (i, s) => { let h = (i * 374761393 + s * 668265263) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- 8-sided outlines
// 8-DOP of a point set in a 2D frame: min/max along x, y, x + y, x - y, returned as 8 vertices (counter-clockwise; some
// may coincide when a constraint is inactive, which only makes zero-area triangles)
export function dop8(pts) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, s0 = 1e9, s1 = -1e9, d0 = 1e9, d1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); s0 = Math.min(s0, x + y); s1 = Math.max(s1, x + y); d0 = Math.min(d0, x - y); d1 = Math.max(d1, x - y); }
  s0 = Math.max(s0, x0 + y0); s1 = Math.min(s1, x1 + y1); d0 = Math.max(d0, x0 - y1); d1 = Math.min(d1, x1 - y0);
  // walk the octagon: bottom edge (y = y0), lower-right diagonal (x - y = d1), right (x = x1), upper-right (x + y = s1),
  // top (y = y1), upper-left (x - y = d0), left (x = x0), lower-left (x + y = s0)
  return [[s0 - y0, y0], [d1 + y0, y0], [x1, x1 - d1], [x1, s1 - x1], [s1 - y1, y1], [d0 + y1, y1], [x0, x0 - d0], [x0, s0 - x0]];
}
const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return Math.abs(a) / 2; };

function grids() { // per sprite, the role grids of the four sprite levels (16, 8, 4, 2 px), y up
  const down = (g) => { // same rule as leaves.js: 2 x 2 -> 1, opaque when at least 2 of 4 are
    const n = g.length / 2, o = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = [g[2 * y][2 * x], g[2 * y][2 * x + 1], g[2 * y + 1][2 * x], g[2 * y + 1][2 * x + 1]]; if (q.filter((v) => v > 0).length >= 2) o[y][x] = 1; }
    return o;
  };
  return LEAF_SPRITES.map((s) => { let g = s.rows.slice().reverse().map((r) => [...r].map((c) => Math.max(0, CH.indexOf(c)))); const out = []; for (let lv = 0; lv < 4; lv++) { out.push(g); g = down(g); } return out; });
}
// sprite outlines in card coordinates c in [-1, 1]^2 (c = pixel / 8 - 1): [sprite][level][alone | with level + 1] -> 8 x [x, y]
export function spriteHulls() {
  const G = grids(), out = [], stats = [];
  const pts = (g) => { const n = g.length, s = 16 / n, p = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (g[y][x]) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) p.push([(x + a) * s / 8 - 1, (y + b) * s / 8 - 1]); return p; };
  for (const lv of G) {
    const per = [];
    for (let l = 0; l < 4; l++) {
      let a = pts(lv[l]); if (!a.length) a = [[-1, -1], [1, 1]]; // nothing opaque at this level: the whole card
      const b = l < 3 ? a.concat(pts(lv[l + 1])) : a;
      const h0 = dop8(a), h1 = dop8(b); per.push([h0, h1]); stats.push(polyArea(h0) / 4);
    }
    out.push(per);
  }
  // packed as RGBA32F texels: two vertices per texel, 4 texels per hull; hull index = (sprite * 4 + level) * 2 + pair
  const data = new Float32Array(out.length * 4 * 2 * 4 * 4);
  let k = 0; for (const per of out) for (const pr of per) for (const h of pr) for (const [x, y] of h) { data[k++] = x; data[k++] = y; }
  return { hulls: out, data, texels: data.length / 4, meanArea: stats.reduce((s, x) => s + x, 0) / stats.length, areaByLevel: [0, 1, 2, 3].map((l) => stats.filter((_, i) => i % 4 === l).reduce((s, x) => s + x, 0) / out.length) };
}

// ---------------------------------------------------------------- per prototype
const DIRS = (() => { const d = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) d.push(v3.norm([x, y, z])); return d; })();
const card = (C, i) => { const o = i * 16; return { c: [C[o], C[o + 1], C[o + 2]], sz: C[o + 3], T: [C[o + 4], C[o + 5], C[o + 6]], B: [C[o + 8], C[o + 9], C[o + 10]] }; };

// cards: the prototype's cards (local frame), n of them, at global index start.. ; opt: { cell, buriedT, keepBuried, levels }
export function buildFoliage(C, start, n, leafSize, seed, opt = {}) {
  const cell = opt.cell || 0.3, buriedT = opt.buriedT ?? 0.25, keepBuried = opt.keepBuried ?? 0.2;
  const cards = [...Array(n).keys()].map((i) => card(C, i));
  // crown centre (for outward normals) and the opacity grid
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cc = [0, 0, 0];
  for (const k of cards) { for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], k.c[a] - k.sz); hi[a] = Math.max(hi[a], k.c[a] + k.sz); } cc = v3.add(cc, k.c); }
  cc = v3.scale(cc, 1 / n);
  const dim = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / cell) + 2), grid = new Float32Array(dim[0] * dim[1] * dim[2]);
  const at = (p) => p.map((x, a) => Math.floor((x - lo[a]) / cell) + 1);
  const gi = (q) => (q[2] * dim[1] + q[1]) * dim[0] + q[0];
  // optical depth per cell: projected leaf area / cell cross-section (sprites cover ~half the card, random orientation ~1/2)
  for (const k of cards) grid[gi(at(k.c))] += 0.25 * k.sz * k.sz / (cell * cell);
  // spread each deposit over its neighbours (a leaf card is about two cells wide; a ray must not slip between points)
  for (let pass = 0; pass < (opt.blur ?? 1); pass++) for (let a = 0; a < 3; a++) {
    const st = [1, dim[0], dim[0] * dim[1]][a], src = grid.slice();
    for (let z = 0; z < dim[2]; z++) for (let y = 0; y < dim[1]; y++) for (let x = 0; x < dim[0]; x++) {
      const q = [x, y, z], g = gi(q); let s = src[g] * 0.5;
      if (q[a] > 0) s += src[g - st] * 0.25; if (q[a] < dim[a] - 1) s += src[g + st] * 0.25; grid[g] = s;
    }
  }
  const exitT = (k) => { // best transmittance out of the crown over the 26 directions, from just outside the card's own cell
    let best = 0; const own = gi(at(k.c));
    for (const d of DIRS) {
      let tau = 0;
      for (let s = cell * 0.75; ; s += cell * 0.5) {
        const q = at(v3.add(k.c, v3.scale(d, s)));
        if (q.some((x, a) => x < 0 || x >= dim[a])) break;
        const g = gi(q); if (g !== own) tau += grid[g] * 0.5;
        if (tau > 6) break;
      }
      best = Math.max(best, Math.exp(-tau)); if (best > buriedT) return best;
    }
    return best;
  };
  const vis = cards.map(exitT), buried = vis.map((t) => t <= buriedT);
  const keep = []; let nBuried = 0;
  cards.forEach((k, i) => { if (buried[i]) nBuried++; if (!buried[i] || hash(i, seed) < keepBuried) keep.push(i); });

  // nested clusters over the kept cards. node: centre (area-weighted), area, outward-aligned normal sum, members
  const nrm = (k) => { let m = v3.norm(v3.cross(k.T, k.B)); if (v3.dot(m, v3.sub(k.c, cc)) < 0) m = v3.scale(m, -1); return m; };
  let nodes = keep.map((i) => { const k = cards[i], a = k.sz * k.sz; return { c: k.c, a, ns: v3.scale(nrm(k), a), m: [i], r: k.sz * 0.7 }; });
  const targets = (opt.levels || [0.5, 0.25, 0.1]).map((f) => Math.max(1, Math.round(n * f)));
  const levels = [];
  const merge = (A, B) => { const a = A.a + B.a, c = v3.scale(v3.add(v3.scale(A.c, A.a), v3.scale(B.c, B.a)), 1 / a); return { c, a, ns: v3.add(A.ns, B.ns), m: A.m.concat(B.m), r: Math.max(v3.len(v3.sub(A.c, c)) + A.r, v3.len(v3.sub(B.c, c)) + B.r) }; };
  for (const target of targets) {
    let guard = 0;
    while (nodes.length > target && guard++ < 12) {
      // candidate pairs: each node's 6 cheapest neighbours. cost: spatial gap relative to size, normal disagreement,
      // and the merged radius (big flat sheets lose the most depth)
      const N = nodes.length, pairs = [], nn = nodes.map((x) => v3.norm(x.ns));
      const G = 0.8, hmap = new Map(), key = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
      nodes.forEach((x, i) => { const k = key(Math.floor(x.c[0] / G), Math.floor(x.c[1] / G), Math.floor(x.c[2] / G)); if (!hmap.has(k)) hmap.set(k, []); hmap.get(k).push(i); });
      for (let i = 0; i < N; i++) {
        const A = nodes[i], ax = Math.floor(A.c[0] / G), ay = Math.floor(A.c[1] / G), az = Math.floor(A.c[2] / G), best = [];
        for (let reach = 1; reach <= 3 && best.length < 6; reach++) {
          best.length = 0;
          for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) for (let dz = -reach; dz <= reach; dz++) {
            const L = hmap.get(key(ax + dx, ay + dy, az + dz)); if (!L) continue;
            for (const j of L) {
              if (j === i) continue; const Bn = nodes[j];
              const ex = A.c[0] - Bn.c[0], ey = A.c[1] - Bn.c[1], ez = A.c[2] - Bn.c[2], d = Math.sqrt(ex * ex + ey * ey + ez * ez);
              if (d > 2.5) continue;
              const dot = nn[i][0] * nn[j][0] + nn[i][1] * nn[j][1] + nn[i][2] * nn[j][2];
              best.push([d / (A.r + Bn.r) + 0.8 * (1 - dot) + 0.35 * (d + A.r + Bn.r), j]);
            }
          }
        }
        best.sort((p, q) => p[0] - q[0]); for (const [cost, j] of best.slice(0, 6)) if (i < j) pairs.push([cost, i, j]); else pairs.push([cost, j, i]);
      }
      pairs.sort((p, q) => p[0] - q[0]);
      const used = new Uint8Array(N), next = []; let need = N - target;
      for (const [, i, j] of pairs) { if (need <= 0) break; if (used[i] || used[j]) continue; used[i] = used[j] = 1; next.push(merge(nodes[i], nodes[j])); need--; }
      if (next.length === 0) break;
      nodes.forEach((x, i) => { if (!used[i]) next.push(x); });
      nodes = next;
    }
    levels.push(nodes);
  }
  // nesting: order the kept cards by the coarsest level's clusters, then within them by the finer levels, so every
  // cluster at every level is a contiguous run. Coarse clusters were merged from fine ones, so members stay together.
  const fineOf = (lvl) => { const m = new Map(); levels[lvl].forEach((x, ci) => x.m.forEach((i) => m.set(i, ci))); return m; };
  const maps = levels.map((_, l) => fineOf(l));
  const order = keep.slice().sort((p, q) => { for (let l = levels.length - 1; l >= 0; l--) { const d = maps[l].get(p) - maps[l].get(q); if (d) return d; } return p - q; });
  const pos = new Map(order.map((i, k) => [i, k]));
  // cluster cards
  const mpp1 = leafSize / 16 * 2; // cluster texels start at sprite level 1 (8 px per leaf card)
  const clu = levels.map((L) => L.map((x) => {
    let N = v3.norm(x.ns); if (v3.len(x.ns) < 1e-6) N = v3.norm(v3.sub(x.c, cc));
    const out = v3.norm(v3.sub(x.c, cc)); N = v3.norm(v3.add(N, v3.scale(out, 0.35)));
    let T = Math.abs(N[1]) > 0.95 ? [1, 0, 0] : v3.norm(v3.cross([0, 1, 0], N)); const B = v3.cross(N, T); T = v3.cross(B, N);
    const pts = []; let dmin = 1e9, dmax = -1e9;
    for (const i of x.m) {
      const k = cards[i];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = v3.sub(v3.add(k.c, v3.add(v3.scale(k.T, a * k.sz * 0.5), v3.scale(k.B, b * k.sz * 0.5))), x.c); pts.push([v3.dot(p, T), v3.dot(p, B)]); const dd = v3.dot(p, N); dmin = Math.min(dmin, dd); dmax = Math.max(dmax, dd); }
    }
    let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9; for (const [u, w] of pts) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
    const tw = Math.max(4, Math.ceil((u1 - u0) / mpp1 / 4) * 4), th = Math.max(4, Math.ceil((w1 - w0) / mpp1 / 4) * 4); // texels at level 1, multiples of 4
    const hw = tw * mpp1 / 2, hh = th * mpp1 / 2, um = (u0 + u1) / 2, wm = (w0 + w1) / 2;
    const C0 = v3.add(x.c, v3.add(v3.scale(T, um), v3.scale(B, wm)));
    const hull = dop8(pts.map(([u, w]) => [(u - um) / hw, (w - wm) / hh]));
    const runs = x.m.map((i) => pos.get(i)); const s0 = Math.min(...runs);
    return { c: C0, T, B, N, hw, hh, tw, th, hull, d: [dmin, dmax], members: x.m.length, run: [s0, x.m.length], hullArea: polyArea(hull) / 4 };
  }));
  return { keep, order, nBuried, vis, clu, mpp: leafSize / 16, mpp1, crownC: cc, gridDim: dim };
}

// shelf-pack cluster cells (level-1 texel sizes) into a texture of width W; sets x, y on each cluster
export function packClusters(all, W = 2048) {
  const list = all.slice().sort((a, b) => b.th - a.th);
  let x = 0, y = 0, rowH = 0, area = 0;
  for (const c of list) { if (x + c.tw > W) { x = 0; y += rowH; rowH = 0; } c.x = x; c.y = y; x += c.tw; rowH = Math.max(rowH, c.th); area += c.tw * c.th; }
  return { w: W, h: Math.ceil((y + rowH) / 4) * 4, used: area };
}
