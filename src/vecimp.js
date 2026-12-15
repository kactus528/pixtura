// Vector impostors (experiment, bfOpt.vec): "bake the painting, not the pixels".
// A tree is redrawn from the composition its generator already holds, not from a picture of it:
//   foliage  -> flat shapes (tufts, clumps, sub-masses, crown masses), each a lobed disc at its real place in the crown
//   branches -> flat ribbons along the simplified skeleton, tapering with the limb
// Every shape carries three tones (dark, mid, light) taken from the tree's own baked painting: the leaf cards it stands
// for (their cells in the shared atlas) or its branch's bark rectangle, as the most frequent exact colour in each
// value band, so the palette and colour relationships stay the painting's. Nothing is rasterised in advance: outline,
// light (sun side, shadow map, dark core) and the art-texel lattice are decided when the shape is drawn, by the same
// pixel grammar as the real tree (gravity-aligned cells, art texels sized by distance).
// Levels simplify the shapes, not the texels, the way a painter would at a greater distance:
//   V0 tufts + every limb down to twigs     V1 clumps (+ stray tufts that break the outline) + limbs to level 2
//   V2 sub-masses (a few per primary limb) + trunk and primaries     V3 the crown as a handful of masses + the trunk
import { v3, rng, smooth } from './math.js';
import { treeGround } from './botany.js';

export const VEC = {
  levels: 4,
  names: ['V0 tufts', 'V1 clumps', 'V2 masses', 'V3 crown'],
  lob: [0.1, 0.16, 0.2, 0.24], // outline wobble (fraction of the radius)
  freq: [2.6, 2.2, 1.8, 1.5], // outline wobble frequency (around the shape)
  push: 0.55, // foliage shapes sit this fraction of their radius in front of their centre (their visible front)
  // art px per metre at the tree (projected size) where the automatic mode changes level (descending): real tree above the first.
  // V0 costs as much as the real tree (measured: fragment-bound, not triangle-bound), so automatic goes straight to V1;
  // V0 stays available as a forced level for comparison.
  ppm: [7.6, 7.6, 3.0, 1.5],
  dab: [0.55, 0.4, 0.26, 0.16], // world-anchored brush-dab noise on tone boundaries and outlines: busy near, calm far
  texels: 6, // RGBA32F texels per shape
};

// k-means on points (deterministic seeds: farthest-point start)
function kmeans(pts, k, iters = 12) {
  if (pts.length <= k) return pts.map((_, i) => i);
  const cen = [pts[0]];
  while (cen.length < k) { let best = -1, bd = -1; for (const p of pts) { let d = Infinity; for (const c of cen) d = Math.min(d, v3.len(v3.sub(p, c))); if (d > bd) { bd = d; best = p; } } cen.push(best); }
  let as = new Array(pts.length).fill(0);
  for (let it = 0; it < iters; it++) {
    as = pts.map((p) => { let bi = 0, bd = Infinity; cen.forEach((c, i) => { const d = v3.len(v3.sub(p, c)); if (d < bd) { bd = d; bi = i; } }); return bi; });
    for (let i = 0; i < k; i++) { const m = pts.filter((_, j) => as[j] === i); if (m.length) cen[i] = v3.scale(m.reduce((a, b) => v3.add(a, b), [0, 0, 0]), 1 / m.length); }
  }
  return as;
}
// Douglas-Peucker on a branch polyline (keeps the indices, so the radii follow)
function dp(pts, tol) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const rec = (a, b) => {
    let bi = -1, bd = tol; const ab = v3.sub(pts[b], pts[a]), L = v3.len(ab) || 1e-6;
    for (let i = a + 1; i < b; i++) { const ap = v3.sub(pts[i], pts[a]), t = Math.max(0, Math.min(1, v3.dot(ap, ab) / (L * L))); const d = v3.len(v3.sub(ap, v3.scale(ab, t))); if (d > bd) { bd = d; bi = i; } }
    if (bi >= 0) { keep[bi] = 1; rec(a, bi); rec(bi, b); }
  };
  rec(0, pts.length - 1);
  return [...keep.keys()].filter((i) => keep[i]);
}

// tones from a pixel list ([r, g, b], 0..255; the atlas is already palette-quantised): the shape's most frequent colour is its
// mid tone; the most frequent darker and lighter colours are its shadow and light, and how much of the shape each covers
// (fD, fL) is kept so the painting keeps the same proportions of light and shade.
function tones(px) {
  if (!px.length) return null;
  const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2], m = new Map();
  // near-identical shades (mip filtering leaves 26,42,53 beside 27,42,52) count as one colour: buckets of 16 levels per channel,
  // each represented by its commonest exact colour
  const ex = new Map(); for (const c of px) { const k = (c[0] << 16) | (c[1] << 8) | c[2]; ex.set(k, (ex.get(k) || 0) + 1); }
  for (const [k, cnt] of ex) { const c = [k >> 16, (k >> 8) & 255, k & 255], q = (c[0] >> 4) << 8 | (c[1] >> 4) << 4 | c[2] >> 4, e = m.get(q);
    if (!e) m.set(q, { c, n: cnt, best: cnt, l: lum(c) }); else { e.n += cnt; if (cnt > e.best) { e.best = cnt; e.c = c; e.l = lum(c); } } }
  const all = [...m.values()], mid = all.reduce((a, e) => (e.n > a.n ? e : a));
  const dk = all.filter((e) => e !== mid && e.l < mid.l), lt = all.filter((e) => e !== mid && e.l >= mid.l), top = (a) => a.reduce((x, e) => (e.n > x.n ? e : x));
  const n = px.length, fD = dk.reduce((a, e) => a + e.n, 0) / n, fL = lt.reduce((a, e) => a + e.n, 0) / n;
  const t = [dk.length ? top(dk).c : mid.c, mid.c, lt.length ? top(lt).c : mid.c].map((c) => c.map((x) => x / 255));
  if (fD > 0.15 && fL > 0.15) { t.fD = fD; t.fL = fL; return t; }
  // a large merged shape whose commonest colour is its shadow (or light): three value bands by cumulative share instead,
  // each band's commonest colour; band edges fall between colours
  all.sort((x, y) => x.l - y.l); const band = [[], [], []]; let acc = 0;
  for (const e of all) { const mid0 = (acc + e.n / 2) / n; band[mid0 < 0.34 ? 0 : mid0 < 0.72 ? 1 : 2].push(e); acc += e.n; }
  if (!band[1].length) band[1] = band[0].length > 1 ? [band[0].pop()] : band[2].length > 1 ? [band[2].shift()] : band[1];
  const share = (B) => B.reduce((a, e) => a + e.n, 0) / n, pick = (B, f) => (B.length ? top(B).c : f);
  const u = [pick(band[0], mid.c), pick(band[1], mid.c), pick(band[2], mid.c)].map((c) => c.map((x) => x / 255));
  u.fD = share(band[0]); u.fL = share(band[2]); return u;
}

// Build the shape tables for every prototype. lv1: the atlas at mip 1 (Uint8Array RGBA, width W1), read back once after
// the bake; protos carry gen = { sk, fol, order, g0, brRect } from buildPrototypes.
export function buildVector(b, lv1, W1) {
  const H1 = lv1.length / 4 / W1, recs = [], ranges = [], stats = [];
  const pix = (x0, y0, w, h, out) => { for (let y = y0; y < Math.min(H1, y0 + h); y++) for (let x = x0; x < Math.min(W1, x0 + w); x++) { const i = (y * W1 + x) * 4; if (lv1[i + 3] > 190) out.push([lv1[i], lv1[i + 1], lv1[i + 2]]); } return out; };
  for (let v = 0; v < b.protos.length; v++) {
    const pr = b.protos[v], G = pr.gen, rv = []; ranges.push(rv);
    if (!G || pr.form !== 'broadleaf' || !G.fol.tufts.length) { for (let l = 0; l < VEC.levels; l++) rv.push({ start: 0, count: 0 }); stats.push(null); continue; }
    const p = pr.params, { sk, fol, order, g0 } = G, ls = p.leafSize;
    // cards per tuft: emitLeavesD's own count rule, in emission order; then where the shuffle put each card
    const inv = new Int32Array(order.length); order.forEach((src, pos) => { inv[src] = pos; });
    const area = (rad) => 4 * Math.PI * rad * rad; let k = 0;
    const tuftPx = fol.tufts.map((tf) => { const n = Math.max(1, Math.round(p.leafDensity * 0.6 * area(tf.r) / (ls * ls))), out = [];
      for (let i = 0; i < n; i++, k++) { const c = pr.cardStart + inv[k]; pix((c % 256) * 8, Math.floor(c / 256) * 8, 8, 8, out); } return out; });
    const sane = k === pr.cards; // the count rule must reproduce the emitter exactly
    const rvis = (tf) => (tf.r + ls * 0.25) * 0.89; // matched to the real crown's area (single-tree comparison)
    const L = (q) => [q[0], q[1] - g0, q[2]];
    const blob = (c, r, n, occ, px, lv) => ({ k: 0, c: L(c), r, n, occ, t: tones(px), lv });
    const branchPx = sk.branches.map((br, i) => { const R = G.brRect[i]; return R ? pix(R.x >> 1, R.y >> 1, R.w >> 1, R.h >> 1, []) : []; });
    const caps = (pred, tol, rmin) => { const out = [];
      sk.branches.forEach((br, i) => {
        if (!pred(br) || br.rad[0] < rmin) return;
        const t = tones(branchPx[i]) || [[0.25, 0.2, 0.15], [0.35, 0.28, 0.2], [0.5, 0.4, 0.3]], idx = dp(br.pts, tol);
        for (let j = 0; j + 1 < idx.length; j++) {
          const a = br.pts[idx[j]], c = br.pts[idx[j + 1]], ra = br.rad[idx[j]], rc = br.rad[idx[j + 1]];
          const hA = a[1] - treeGround(a[0], a[2]), hB = c[1] - treeGround(c[0], c[2]);
          const gw = (h) => br.root || br.ground ? 1 : br.level === 0 ? 1 - smooth(0.2, 1.0, h) : 0;
          out.push({ k: 1, a: L(a), b: L(c), ra, rb: rc, hA, hB, gA: gw(hA), gB: gw(hB), t });
        }
      }); return out; };
    const levels = [];
    // V0: every tuft
    levels.push([...caps((br) => true, 0.05, 0.02), ...fol.tufts.map((tf, i) => blob(tf.p, rvis(tf), tf.massN, tf.occ, tuftPx[i], 0))]);
    // V1: clumps from their (non-stray) tufts; strays stay as small shapes (they make the broken outline)
    const byClump = new Map(); fol.tufts.forEach((tf, i) => { if (!byClump.has(tf.clump)) byClump.set(tf.clump, []); byClump.get(tf.clump).push(i); });
    const group = (ids) => { const ts = ids.map((i) => fol.tufts[i]), c = v3.scale(ts.reduce((s, t) => v3.add(s, t.p), [0, 0, 0]), 1 / ts.length);
      let r = 0; for (const t of ts) r = Math.max(r, v3.len(v3.sub(t.p, c)) + rvis(t));
      const n = v3.norm(ts.reduce((s, t) => v3.add(s, t.massN), [0, 0, 0])), occ = ts.reduce((s, t) => s + t.occ, 0) / ts.length;
      // tones from what can be seen: the exposed tufts (buried ones never show on the real tree), all of them if none is exposed
      const vis = ids.filter((i) => fol.tufts[i].occ >= 0.5);
      return { c, r, n, occ, px: (vis.length ? vis : ids).flatMap((i) => tuftPx[i]) }; };
    const clumpGs = [...byClump.values()].map((ids) => ({ ids: ids.filter((i) => !fol.tufts[i].stray), strays: ids.filter((i) => fol.tufts[i].stray) })).filter((g) => g.ids.length);
    const V1 = [];
    for (const g of clumpGs) { const q = group(g.ids); V1.push(blob(q.c, q.r * 0.7, q.n, q.occ, q.px, 1)); for (const s of g.strays) { const tf = fol.tufts[s]; V1.push(blob(tf.p, rvis(tf), tf.massN, tf.occ, tuftPx[s], 1)); } }
    levels.push([...caps((br) => br.level <= 2, 0.12, 0.035), ...V1]);
    // V2: each primary limb's clumps in a few sub-masses
    const clumpAll = clumpGs.map((g) => ({ ...group(g.ids), ids: g.ids, primary: fol.tufts[g.ids[0]].clump.primary }));
    const V2 = [];
    for (const prim of new Set(clumpAll.map((c) => c.primary))) {
      const cs = clumpAll.filter((c) => c.primary === prim), kk = Math.max(1, Math.round(cs.length / 7)), as = kmeans(cs.map((c) => c.c), kk);
      for (let i = 0; i < kk; i++) { const m = cs.filter((_, j) => as[j] === i); if (!m.length) continue; const q = group(m.flatMap((c) => c.ids)); V2.push(blob(q.c, q.r * 0.65, q.n, q.occ, q.px, 2)); }
    }
    levels.push([...caps((br) => !br.root && br.level <= 1, 0.3, 0.06), ...V2]);
    // V3: the crown as four masses
    const as3 = kmeans(clumpAll.map((c) => c.c), 4), V3 = [];
    for (let i = 0; i < 4; i++) { const m = clumpAll.filter((_, j) => as3[j] === i); if (!m.length) continue; const q = group(m.flatMap((c) => c.ids)); V3.push(blob(q.c, q.r * 0.65, q.n, q.occ, q.px, 3)); }
    levels.push([...caps((br) => !br.root && br.level === 0, 0.5, 0), ...V3]);
    const st = { sane, cards: pr.cards, tufts: fol.tufts.length, shapes: [], blobs: [], caps: [] };
    for (let l = 0; l < VEC.levels; l++) {
      // drawn back to front within a tree does not matter (depth test); bark first so foliage in front covers it early
      const S = levels[l]; rv.push({ start: recs.length, count: S.length });
      for (const s of S) recs.push(s);
      st.shapes.push(S.length); st.blobs.push(S.filter((s) => s.k === 0).length); st.caps.push(S.filter((s) => s.k === 1).length);
    }
    stats.push(st);
  }
  // pack: 6 texels per shape, 4096 texels per row
  const T = VEC.texels, rows = Math.max(1, Math.ceil(recs.length * T / 4096)), data = new Float32Array(4096 * rows * 4);
  recs.forEach((s, i) => {
    const o = i * T * 4, t = s.t || Object.assign([[0.2, 0.3, 0.15], [0.3, 0.45, 0.2], [0.45, 0.6, 0.3]], { fD: 0.3, fL: 0.2 });
    // tone shares: blobs keep fD in t3.w (their gA slot), limbs in t1.z; fL in t5.w for both
    if (s.k === 0) data.set([...s.c, s.r, ...s.n, 0, s.occ, VEC.lob[s.lv], VEC.freq[s.lv], (i * 0.618) % 1], o);
    else data.set([...s.a, s.ra, s.hA, s.hB, t.fD, 1, ...s.b, s.rb], o);
    data.set([...t[0], s.k === 1 ? s.gA : t.fD, ...t[1], s.k === 1 ? s.gB : 0, ...t[2], t.fL], o + 12);
  });
  return { data, rows, ranges, stats, count: recs.length, bytes: data.byteLength };
}
