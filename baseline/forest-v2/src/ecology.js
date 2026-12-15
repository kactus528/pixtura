// Understory ecology (Forest Walk): environmental fields on the heightmap grid, per-family suitability, and a
// deterministic colony process that places plants where they would grow, with competition and quiet areas.
// Everything here runs once at load (and again when an ecological control changes); nothing runs per frame.
//
// Fields (0.5 m grid, same as the heightmap):
//   light   long-term light at the ground: 1 open sky, ~0.15 under several overlapping crowns (crowns are offset
//           away from the midday sun, so the shade falls where shadows actually fall)
//   canopy  crown cover above the point, 0..1
//   moist   soil moisture: hollows and lower ground are wetter (height below its 6 m neighbourhood), shade keeps
//           the soil moist, trunks draw water from their root zone, steep ground drains
//   slope   1 - normal.y
//   wear    paths: 1 on the trodden centre, fading over a ragged edge
//   root    root zone: 1 at a trunk, 0 beyond ~1.6 m x tree scale
//   wind    exposure to the prevailing wind (crests and open ground)
// Families: each has a niche (a response curve to each field), a colony shape and a competitive weight.
import { rng, vnoise, smooth, clamp } from './math.js';

export const WIND_DIR = (() => { const l = Math.hypot(1, 0.35); return [1 / l, 0, 0.35 / l]; })(); // prevailing wind blows toward +x, a little +z
const SUN_AVG = (() => { const az = 2.6, el = 0.95; return [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]; })(); // average daytime sun (for shade, not for lighting)

// colony grammar per family. spacing: colony centre spacing (m); r: colony radius range (m); peak: plants per m2 at a
// colony's heart; minD: spacing between plants of the family; claim: radius a plant holds against other families;
// size: scale range; single: share of plants growing alone, outside colonies, at full clustering
export const FAMILIES = {
  fern: { spacing: 3.6, r: [1.2, 3.2], peak: 0.95, minD: 0.6, claim: 0.42, size: [0.75, 1.25], single: 0.08, order: 0 },
  herb: { spacing: 2.9, r: [0.6, 1.7], peak: 2.6, minD: 0.26, claim: 0.2, size: [0.75, 1.3], single: 0.12, order: 1 },
  grass: { spacing: 2.3, r: [0.9, 2.6], peak: 4.6, minD: 0.15, claim: 0.11, size: [0.7, 1.35], single: 0.2, order: 2 },
  // mountain understory (conifer biomes only: m = true), placed after the reference families so their claims come first
  juniper: { spacing: 4.5, r: [0.8, 2.0], peak: 1.4, minD: 0.95, claim: 0.6, size: [0.7, 1.4], single: 0.35, order: 3, m: true },
  deadwood: { spacing: 7.5, r: [1.2, 3.2], peak: 0.12, minD: 1.6, claim: 0.4, size: [0.75, 1.3], single: 0.5, order: 4, m: true },
  kinnick: { spacing: 3.6, r: [0.8, 2.4], peak: 3.2, minD: 0.3, claim: 0.2, size: [0.8, 1.3], single: 0.1, order: 5, m: true },
  flower: { spacing: 3.6, r: [0.8, 2.4], peak: 0.9, minD: 0.22, claim: 0.12, size: [0.8, 1.25], single: 0.3, order: 6, m: true },
  mgrass: { spacing: 2.6, r: [0.8, 2.2], peak: 1.9, minD: 0.17, claim: 0.12, size: [0.75, 1.3], single: 0.25, order: 7, m: true },
  cone: { spacing: 2.4, r: [0.7, 1.8], peak: 1.5, minD: 0.12, claim: 0.03, size: [0.8, 1.2], single: 0.6, order: 8, m: true },
};
export const ECO_DEFAULTS = { density: 1, clustering: 0.65, moisture: 0, canopy: 1, sizeVar: 1, diversity: 0.5, seed: 1 };

const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
const sat = (x) => clamp(x, 0, 1);

// niches: what each family asks of its site (all fields 0..1)
export function suitability(f, e) {
  const { light, moist, wear, root, slope, wind } = e, conifer = e.conifer || 0;
  const open = 1 - wear;
  switch (f) {
    case 'moss': return sat(1.7 * (0.7 - light)) * sat(0.25 + 1.3 * moist) * sat(1 - 1.6 * wear) * (0.75 + 0.45 * root) * (1 - 0.4 * wind);
    case 'grass': return sat((light - 0.3) * 2.4) * (0.35 + 0.65 * bell(moist, 0.45, 0.4)) * sat(1 - 1.5 * wear) * (1 - 0.5 * root) * (1 - 0.6 * sat(slope * 2.5));
    case 'fern': return bell(light, 0.38, 0.24) * sat(0.15 + 1.4 * moist) * open * sat(1 - 1.8 * wear) * (1 - 0.55 * wind) * (1 - 0.3 * root);
    case 'herb': return bell(light, 0.46, 0.3) * (0.3 + 0.7 * bell(moist, 0.55, 0.34)) * sat(1 - 1.7 * wear) * (0.8 + 0.4 * root);
    case 'litter': return sat((1 - light) * 1.4 - 0.12) * sat(1 - 1.3 * wear);
    case 'cover': return bell(light, 0.6, 0.25) * bell(moist, 0.5, 0.3) * sat(1 - 1.2 * wear);
    // mountain understory: conifer = needle-bearing crown cover above the point
    case 'mgrass': return sat((light - 0.42) * 2.2) * (0.3 + 0.7 * bell(moist, 0.35, 0.35)) * sat(1 - 1.5 * wear) * (1 - 0.75 * conifer) * (1 - 0.4 * root);
    case 'juniper': return bell(light, 0.75, 0.4) * sat(1.35 - 1.4 * moist) * sat(1 - 2 * wear) * (0.55 + 0.9 * sat(slope * 3)) * (1 - 0.5 * root);
    case 'kinnick': return bell(light, 0.6, 0.38) * sat(1.3 - 1.2 * moist) * sat(1 - 1.8 * wear) * (0.6 + 0.6 * conifer + 0.3 * sat(slope * 3));
    case 'flower': return sat((light - 0.55) * 2.6) * bell(moist, 0.5, 0.35) * sat(1 - 1.6 * wear) * (1 - 0.85 * conifer) * (1 - 0.5 * sat(slope * 3));
    case 'cone': return sat(conifer * 1.6 - 0.15) * sat(1 - 1.4 * wear) * (1 - 0.3 * moist);
    case 'deadwood': return sat((1 - light) * 1.3 - 0.1 + 0.4 * conifer) * sat(1 - 2.5 * wear);
    case 'needles': return sat(conifer * 1.5 - 0.05) * sat(1 - 1.3 * wear);
    case 'lichen': return sat((light - 0.45) * 2) * sat(1.1 - 1.8 * moist) * (0.5 + wind + sat(slope * 3)) * sat(1 - 1.5 * wear);
    case 'roots': return root * sat(conifer * 2) * (0.35 + sat(slope * 4) + 0.6 * wear);
    default: return 0;
  }
}

// fields from the terrain and the tree placements of the current population
export function buildFields(ctx, opt = {}) {
  const { H, half, step, trees, protos, pathDist, clearingK } = ctx, n = Math.round(half * 2 / step) + 1, N = n * n;
  const o = { ...ECO_DEFAULTS, ...opt };
  const X = (i) => -half + i * step;
  const h = new Float32Array(N), trans = new Float32Array(N).fill(1), canopy = new Float32Array(N), root = new Float32Array(N), ctrans = new Float32Array(N).fill(1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = H(X(i), X(j));
  // crowns: discs, shifted away from the average sun by half the crown height's shadow length
  const tanEl = SUN_AVG[1] / Math.hypot(SUN_AVG[0], SUN_AVG[2]), sx = -SUN_AVG[0] / Math.hypot(SUN_AVG[0], SUN_AVG[2]), sz = -SUN_AVG[2] / Math.hypot(SUN_AVG[0], SUN_AVG[2]);
  for (const t of trees) {
    if (t.log) continue; // fallen logs cast no crown shade
    const pr = protos[t.variant], s = t.scale, rc = (pr.radius - 0.6) * 0.82 * s, hc = pr.height * 0.62 * s, sh = 0.5 * hc / tanEl, coni = pr.form === 'conifer';
    const cx = t.pos[0] + sx * sh, cz = t.pos[2] + sz * sh, R = rc + 0.8;
    const i0 = Math.max(0, Math.floor((cx - R + half) / step)), i1 = Math.min(n - 1, Math.ceil((cx + R + half) / step));
    const j0 = Math.max(0, Math.floor((cz - R + half) / step)), j1 = Math.min(n - 1, Math.ceil((cz + R + half) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(X(i) - cx, X(j) - cz), k = 0.78 * smooth(rc + 0.8, rc * 0.4, d);
      if (k > 0) { trans[j * n + i] *= 1 - k; if (coni) ctrans[j * n + i] *= 1 - k; }
    }
    const rr = 1.6 * s; // root zone around the trunk itself
    const a0 = Math.max(0, Math.floor((t.pos[0] - rr + half) / step)), a1 = Math.min(n - 1, Math.ceil((t.pos[0] + rr + half) / step));
    const b0 = Math.max(0, Math.floor((t.pos[2] - rr + half) / step)), b1 = Math.min(n - 1, Math.ceil((t.pos[2] + rr + half) / step));
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) { const q = 1 - smooth(0.25 * s, rr, Math.hypot(X(i) - t.pos[0], X(j) - t.pos[2])); if (q > root[j * n + i]) root[j * n + i] = q; }
  }
  // 6 m neighbourhood height (separable box blur) for hollows, crests and wind exposure
  const blur = (src, r) => {
    const a = new Float32Array(N), b = new Float32Array(N);
    for (let j = 0; j < n; j++) { let s = 0, c = 0; for (let i = -r; i <= r; i++) if (i >= 0 && i < n) { s += src[j * n + i]; c++; }
      for (let i = 0; i < n; i++) { a[j * n + i] = s / c; const ia = i - r, ib = i + r + 1; if (ia >= 0) { s -= src[j * n + ia]; c--; } if (ib < n) { s += src[j * n + ib]; c++; } } }
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -r; j <= r; j++) if (j >= 0 && j < n) { s += a[j * n + i]; c++; }
      for (let j = 0; j < n; j++) { b[j * n + i] = s / c; const ja = j - r, jb = j + r + 1; if (ja >= 0) { s -= a[ja * n + i]; c--; } if (jb < n) { s += a[jb * n + i]; c++; } } }
    return b;
  };
  const hb = blur(h, 12), hlo = Math.min(...hb), hhi = Math.max(...hb);
  const F = { n, step, half, light: new Float32Array(N), canopy, moist: new Float32Array(N), slope: new Float32Array(N), wear: new Float32Array(N), root, wind: new Float32Array(N), conifer: new Float32Array(N) };
  for (let k = 0; k < N; k++) F.conifer[k] = 1 - ctrans[k]; // needle-bearing cover (needle carpet, cones, kinnikinnick)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = X(i), z = X(j);
    const c = 1 - trans[k]; canopy[k] = c;
    const cv = clamp(c * o.canopy, 0, 1);
    F.light[k] = clamp((1 - cv) * (0.92 + 0.08 * vnoise(x / 2.3 + 11, z / 2.3 + 3)) + 0.12, 0, 1);
    const ip = Math.min(n - 1, i + 1), im = Math.max(0, i - 1), jp = Math.min(n - 1, j + 1), jm = Math.max(0, j - 1);
    const gx = (h[j * n + ip] - h[j * n + im]) / ((ip - im) * step), gz = (h[jp * n + i] - h[jm * n + i]) / ((jp - jm) * step);
    const slope = 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz); F.slope[k] = slope;
    const hollow = clamp((hb[k] - h[k]) * 1.6 + 0.5, 0, 1), low = 1 - (hb[k] - hlo) / Math.max(hhi - hlo, 1e-3);
    F.moist[k] = clamp(0.12 + 0.42 * hollow + 0.2 * low + 0.28 * cv - 0.25 * root[k] - 1.2 * slope + 0.22 * (vnoise(x / 7 + 2, z / 7 + 9) - 0.5) + o.moisture, 0, 1);
    const pd = pathDist(x, z), rag = 0.5 * vnoise(x / 1.7, z / 1.7);
    F.wear[k] = clamp(1 - smooth(0.45, 1.35 + rag, pd), 0, 1) + 0.2 * clearingK(x, z) * (1 - smooth(0, 3, pd));
    // exposure: above the neighbourhood and open to the sky; the windward side of a rise more than its lee
    const up = -(gx * WIND_DIR[0] + gz * WIND_DIR[2]);
    F.wind[k] = clamp(0.35 + (h[k] - hb[k]) * 0.8 + up * 0.8 - 0.45 * cv, 0, 1);
  }
  return F;
}
export const fieldAt = (F, key, x, z) => {
  const fx = clamp((x + F.half) / F.step, 0, F.n - 1.001), fz = clamp((z + F.half) / F.step, 0, F.n - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, a = F[key], n = F.n;
  return (a[j * n + i] * (1 - u) + a[j * n + i + 1] * u) * (1 - w) + (a[(j + 1) * n + i] * (1 - u) + a[(j + 1) * n + i + 1] * u) * w;
};
const envAt = (F, x, z) => ({ conifer: fieldAt(F, 'conifer', x, z), light: fieldAt(F, 'light', x, z), moist: fieldAt(F, 'moist', x, z), wear: fieldAt(F, 'wear', x, z), root: fieldAt(F, 'root', x, z), slope: fieldAt(F, 'slope', x, z), wind: fieldAt(F, 'wind', x, z), canopy: fieldAt(F, 'canopy', x, z) });

// Colony placement. Families are placed in order (ferns, then broadleaf, then grasses): each plant claims a little
// ground that later families cannot take. Quiet areas: a slow noise switches colonies off over ~25 % of the floor.
// Returns per family a list of plants { x, y, z, scale, rot, variant, rank, tint } and density grids for the ground art.
export function placeUnderstory(ctx, F, protoCounts, opt = {}) {
  const o = { ...ECO_DEFAULTS, ...opt }, { H, half } = ctx, layers = opt.layers || {};
  const G = 0.1, gn = Math.round(half * 2 / G), claim = new Uint8Array(gn * gn); // 10 cm claim grid (family id + 1)
  const gi = (v) => Math.max(0, Math.min(gn - 1, Math.floor((v + half) / G)));
  const free = (x, z, r, fam) => { const a = gi(x - r), b = gi(x + r), c = gi(z - r), d = gi(z + r);
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const v = claim[j * gn + i]; if (v && v !== fam) return false; } return true; };
  const take = (x, z, r, fam) => { const a = gi(x - r), b = gi(x + r), c = gi(z - r), d = gi(z + r);
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) if (Math.hypot(-half + (i + 0.5) * G - x, -half + (j + 0.5) * G - z) <= r) claim[j * gn + i] = fam; };
  const quiet = (x, z) => smooth(0.3, 0.44, vnoise(x / 8.5 + 40 + o.seed * 3.1, z / 8.5 - 17));
  const out = {}, cl = clamp(o.clustering, 0, 1);
  const fams = Object.entries(FAMILIES).sort((a, b) => a[1].order - b[1].order);
  fams.forEach(([name, P], fi) => {
    const famId = fi + 1, r = rng(1000 * o.seed + 97 * fi + 13), list = [], nv = protoCounts[name] || 1;
    if (layers[name] === false || (P.m && !o.conifer)) { out[name] = list; return; }
    const dK = (o.famScale && o.famScale[name]) ?? 1; if (dK <= 0) { out[name] = list; return; }
    // same-family spacing: a coarse bucket grid
    const B = P.minD, bn = Math.ceil(half * 2 / B) + 1, buckets = new Map();
    const near = (x, z, d) => { const bi = Math.floor((x + half) / B), bj = Math.floor((z + half) / B);
      for (let j = bj - 1; j <= bj + 1; j++) for (let i = bi - 1; i <= bi + 1; i++) { const L = buckets.get(j * bn + i); if (L) for (const q of L) if (Math.hypot(q.x - x, q.z - z) < d) return true; } return false; };
    const add = (x, z, suit, primary) => {
      if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) return false;
      const minD = P.minD * (0.8 + 0.4 * r());
      if (near(x, z, minD) || !free(x, z, P.claim * 0.7, famId)) return false;
      const sv = o.sizeVar, s = 1 + (P.size[0] - 1 + r() * (P.size[1] - P.size[0])) * sv; // size: species range, scaled by vigour of the site
      const scale = s * (0.75 + 0.35 * suit);
      const variant = r() < o.diversity * 0.8 ? Math.floor(r() * nv) : primary;
      const p = { x, y: H(x, z), z, scale, rot: r() * Math.PI * 2, variant, rank: r(), tint: primary % 3 - 1 + (r() < 0.15 ? (r() < 0.5 ? -1 : 1) : 0) };
      list.push(p); take(x, z, P.claim * s, famId);
      const k = Math.floor((z + half) / B) * bn + Math.floor((x + half) / B); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(p);
      return true;
    };
    // colonies on a jittered lattice of candidate centres
    const sp = P.spacing * (1.15 - 0.3 * cl);
    for (let cz = -half; cz < half; cz += sp) for (let cx = -half; cx < half; cx += sp) {
      const x = cx + r() * sp, z = cz + r() * sp, e = envAt(F, x, z), su = suitability(name, e) * quiet(x, z);
      if (r() > Math.pow(su, 0.6 + 1.6 * cl) * 1.25) continue;
      const rad = (P.r[0] + (P.r[1] - P.r[0]) * (0.3 * r() + 0.7 * su)) * (0.7 + 0.5 * cl), primary = Math.floor(r() * nv);
      const target = P.peak * o.density * dK * Math.PI * rad * rad * 0.5 * (0.4 + 0.6 * su) * (0.45 + 0.75 * cl);
      for (let k = 0, tries = 0; k < target && tries < target * 3; tries++) {
        const a = r() * Math.PI * 2, d = rad * Math.sqrt(-Math.log(1 - r() * 0.95)) * 0.62; // Gaussian heart, ragged tail
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, pe = envAt(F, px, pz), ps = suitability(name, pe);
        if (ps < 0.18 + 0.32 * r()) continue; // the colony follows its environment: edges are where the site stops suiting it
        if (add(px, pz, ps, primary)) k++;
      }
    }
    // a few plants growing alone between colonies
    const singles = Math.round(96 * 96 * P.peak * 0.02 * o.density * dK * (P.single + (1 - cl) * 0.5));
    for (let k = 0, tries = 0; k < singles && tries < singles * 6; tries++) {
      const x = (r() * 2 - 1) * half, z = (r() * 2 - 1) * half, su = suitability(name, envAt(F, x, z));
      if (r() < su * su && add(x, z, su, Math.floor(r() * nv))) k++;
    }
    out[name] = list;
  });
  return out;
}

// per-cell ground amounts for the baked ground art and the debug views (0.5 m grid), and plant densities
export function groundAmounts(F, plants, opt = {}) {
  const n = F.n, N = n * n, step = F.step, half = F.half, layers = opt.layers || {};
  const dens = { grass: new Float32Array(N), fern: new Float32Array(N), herb: new Float32Array(N), mgrass: new Float32Array(N), kinnick: new Float32Array(N) };
  const area = { grass: 0.06, fern: 0.5, herb: 0.12, mgrass: 0.08, kinnick: 0.25 }; // ground each plant covers (m2), for a cover fraction
  for (const [k, list] of Object.entries(plants)) { const D = dens[k]; if (!D) continue;
    for (const p of list) { const i = Math.round((p.x + half) / step), j = Math.round((p.z + half) / step);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; D[jj * n + ii] += area[k] * p.scale * p.scale * (a || b ? 0.07 : 0.44) / (step * step); } } }
  const A = { moss: new Float32Array(N), litter: new Float32Array(N), cover: new Float32Array(N), needles: new Float32Array(N), lichen: new Float32Array(N), roots: new Float32Array(N), suit: {} };
  for (const f of ['grass', 'fern', 'herb', 'moss']) A.suit[f] = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const e = { light: F.light[k], moist: F.moist[k], wear: F.wear[k], root: F.root[k], slope: F.slope[k], wind: F.wind[k], conifer: F.conifer[k] };
    for (const f of ['grass', 'fern', 'herb', 'moss']) A.suit[f][k] = suitability(f, e);
    const veg = clamp(dens.grass[k] + 0.6 * dens.fern[k] + 0.5 * dens.herb[k], 0, 1);
    A.moss[k] = layers.moss === false ? 0 : A.suit.moss[k] * (1 - 0.75 * clamp(dens.grass[k] * 1.5, 0, 1));
    A.litter[k] = layers.litter === false ? 0 : suitability('litter', e) * (1 - 0.6 * A.moss[k]) * (1 - 0.5 * veg);
    A.cover[k] = layers.herb === false ? 0 : suitability('cover', e) * (1 - 0.7 * veg);
    if (opt.conifer) { // conifer biomes: needles replace broadleaf litter under needle-bearing crowns; lichen and bare roots
      const cs = clamp(F.conifer[k] / Math.max(F.canopy[k], 1e-3), 0, 1), mv = clamp(veg + dens.mgrass[k] + 0.7 * dens.kinnick[k], 0, 1);
      A.litter[k] *= 1 - cs;
      A.moss[k] *= 1 - 0.7 * cs * (1 - 0.6 * sat01(e.moist * 1.6 - 0.6)); // needle duff smothers moss except in the wettest hollows
      A.needles[k] = layers.litter === false ? 0 : suitability('needles', e) * (1 - 0.5 * A.moss[k]) * (1 - 0.5 * mv);
      A.lichen[k] = layers.moss === false ? 0 : suitability('lichen', e) * (1 - 0.8 * mv) * (1 - A.needles[k]);
      A.roots[k] = suitability('roots', e) * (1 - 0.7 * A.moss[k]);
    }
  }
  return { dens, ...A };
}

// RGBA8 textures (n x n) for the ground bake and the debug views:
//   A: light, moisture, wear, root zone   B: moss, litter, ground cover, canopy
//   C: grass, fern, broadleaf cover, all   S: suitability grass, fern, broadleaf, moss
const sat01 = (x) => Math.min(1, Math.max(0, x));
export function ecoTextures(F, G) {
  const n = F.n, N = n * n, mk = (f) => { const a = new Uint8Array(N * 4); for (let k = 0; k < N; k++) { const v = f(k); for (let c = 0; c < 4; c++) a[k * 4 + c] = Math.round(clamp(v[c], 0, 1) * 255); } return a; };
  return {
    n,
    A: mk((k) => [F.light[k], F.moist[k], F.wear[k], F.root[k]]),
    B: mk((k) => [G.moss[k], G.litter[k], G.cover[k], F.canopy[k]]),
    C: mk((k) => [G.dens.grass[k] + G.dens.mgrass[k], G.dens.fern[k], G.dens.herb[k] + G.dens.kinnick[k], G.dens.grass[k] + G.dens.fern[k] + G.dens.herb[k] + G.dens.mgrass[k] + G.dens.kinnick[k]]),
    S: mk((k) => [G.suit.grass[k], G.suit.fern[k], G.suit.herb[k], G.suit.moss[k]]),
    D: mk((k) => [G.needles[k], G.lichen[k], G.roots[k], F.conifer[k]]), // conifer biomes: needle carpet, lichen, bare roots, needle cover
  };
}
