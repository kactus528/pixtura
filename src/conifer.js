// Pixtura conifer grammar (Battlefield Lab biomes). Extends the botanical generator (botany.js dispatches here when
// p.form === 'conifer'); the output is the same skeleton (branches for barkMesh), the same 16-float leaf cards and the
// same foliage levels, atlas, clusters and impostors as the deciduous trees, so every shared system applies unchanged.
//
//   trunk (excurrent: one stem to the tip) -> whorls of laterals (species count, skips, irregular azimuths)
//   -> secondaries in the plane of each branch "plate" -> needle SPRAYS (one card = one needle-covered branchlet system)
//   dead stubs below the crown base (self-pruning), surface roots as for the broadleaf trees
//
// The crown is a set of separate horizontal tiers with air between them: that is where the depth and parallax come
// from in VR, not from many small cards. Sprays are tilted alternately about their branch (a shallow V, as real
// branchlets hang either side of a twig) so a tier still has thickness when seen edge-on at eye height.
// Age 0 young, 1 mature, 2 old: every trait is interpolated between the three.
import { v3, rng, vnoise, smooth } from './math.js';
import { treeGround } from './botany.js';
import { SPRAY_BASE } from './leaves.js';

const S = SPRAY_BASE, GOLD = 2.39996;
// sprites: fir 0,1  spruce 2,3  ponderosa 4,5  lodgepole 6,7  core 8,9 (relative to SPRAY_BASE)
// traits per age [young, mature, old]. height m; crown: live crown ratio; whorl: spacing m; skip: chance a whorl is
// missing; lat: longest lateral / height; round: 0 cone .. 1 rounded / flat top; ang: lateral angle from vertical at the
// crown base / top; droop: sag along long laterals; upturn: lift at the tips; spray: card size m; fol: share of a lateral
// (from the trunk) that is bare; stubs: chance of a dead stub per whorl below the crown
export const CONIFER_SPECIES = {
  ponderosa: { name: 'Ponderosa pine', height: [6, 17, 24], crown: [0.85, 0.5, 0.4], radK: 0.024, whorl: [0.55, 0.75, 0.95], per: [3, 4], skip: [0.1, 0.3, 0.45],
    lat: [0.3, 0.25, 0.24], round: [0.15, 0.7, 1], ang: [[1.7, 0.95], [1.85, 0.85], [1.9, 0.9]], droop: 0.55, upturn: 0.6, spray: [0.7, 0.85, 0.95], fol: [0.45, 0.55, 0.6],
    sprites: [4, 5], core: 0, plate: 0.35,  tilt: 1.1, stubs: [0.15, 0.3, 0.45], lean: 0.05, gnarl: [0.15, 0.25, 0.4], flare: 0.5, roots: 5, needles: 'pineNeedles', bark: 'pineBark' },
  lodgepole: { name: 'Lodgepole pine', height: [5, 15, 19], crown: [0.8, 0.4, 0.33], radK: 0.016, whorl: [0.42, 0.52, 0.6], per: [3, 5], skip: [0.05, 0.15, 0.25],
    lat: [0.22, 0.14, 0.13], round: [0.1, 0.3, 0.45], ang: [[1.65, 0.85], [1.7, 0.8], [1.75, 0.85]], droop: 0.3, upturn: 0.45, spray: [0.55, 0.62, 0.65], fol: [0.3, 0.35, 0.4],
    sprites: [6, 7], core: 0, plate: 0.6,  tilt: 0.7, stubs: [0.4, 0.8, 0.9], lean: 0.03, gnarl: [0.08, 0.12, 0.18], flare: 0.35, roots: 4, needles: 'pineNeedles', bark: 'scalyBark' },
  spruce: { name: 'Blue spruce', height: [4, 13, 17], crown: [1, 0.88, 0.75], radK: 0.022, whorl: [0.34, 0.42, 0.5], per: [4, 6], skip: [0, 0.05, 0.15],
    lat: [0.36, 0.3, 0.28], round: [0, 0.05, 0.2], ang: [[1.75, 1.15], [1.8, 1.1], [1.85, 1.1]], droop: 0.25, upturn: 0.4, spray: [0.55, 0.68, 0.72], fol: [0.1, 0.15, 0.25],
    sprites: [2, 3], core: 0.5, plate: 0.9,  tilt: 0.55, stubs: [0, 0.1, 0.25], lean: 0.015, gnarl: [0.06, 0.1, 0.15], flare: 0.45, roots: 5, needles: 'spruceNeedles', bark: 'firBark' },
  douglas: { name: 'Douglas fir', height: [5, 20, 27], crown: [0.95, 0.65, 0.5], radK: 0.022, whorl: [0.45, 0.6, 0.72], per: [3, 5], skip: [0.05, 0.15, 0.3],
    lat: [0.33, 0.24, 0.22], round: [0.05, 0.2, 0.45], ang: [[1.85, 1.0], [1.95, 1.0], [2.0, 1.05]], droop: 0.6, upturn: 0.5, spray: [0.65, 0.8, 0.85], fol: [0.25, 0.3, 0.4],
    sprites: [0, 1], core: 0.25, plate: 0.85,  tilt: 0.85, stubs: [0.1, 0.35, 0.5], lean: 0.03, gnarl: [0.1, 0.15, 0.25], flare: 0.55, roots: 6, needles: 'firNeedles', bark: 'firBark' },
};
export const CONIFER_KEYS = Object.keys(CONIFER_SPECIES);
const lerpAge = (a, age) => { const i = Math.min(1, Math.floor(age)), t = Math.min(1, age - i); return a[i] + (a[i + 1] - a[i]) * t; };
// resolved traits for one prototype: p = { form: 'conifer', species, age, seed, heightK }
export function coniferTraits(p) {
  const sp = CONIFER_SPECIES[p.species], A = p.age ?? 1, L = (k) => lerpAge(sp[k], A);
  const H = L('height') * (p.heightK || 1);
  return { sp, age: A, H, crown: L('crown'), r0: Math.max(0.09, H * sp.radK), whorl: L('whorl'), skip: L('skip'), lat: L('lat') * H, round: L('round'),
    angLo: lerpAge(sp.ang.map((a) => a[0]), A), angHi: lerpAge(sp.ang.map((a) => a[1]), A), spray: L('spray') * (p.sprayK || 1), fol: L('fol'), stubs: L('stubs'), gnarl: L('gnarl') };
}
// parameters the shared pipeline reads (leafSize drives cluster texel size and bounds)
export function coniferParams(species, age, seed, extra = {}) {
  const p = { form: 'conifer', species, age, seed, approach: 'D', ...extra }, T = coniferTraits(p);
  return { ...p, leafSize: T.spray, trunkRadius: T.r0, height: T.H, palette: { needles: CONIFER_SPECIES[species].needles, bark: CONIFER_SPECIES[species].bark } };
}

const perp = (d) => v3.norm(v3.cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
function rotAxis(v, k, a) { const c = Math.cos(a), s = Math.sin(a), kv = v3.cross(k, v), kd = v3.dot(k, v); return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)]; }
// crown silhouette: lateral length at relative crown height u (0 base, 1 tip): cone -> rounded / flat-topped with age
const profile = (u, round) => Math.max(0, (1 - round) * Math.pow(1 - u, 0.9) + round * Math.sqrt(Math.max(0, 1 - Math.pow(u, 2.6))) * (0.55 + 0.45 * (1 - u * 0.5)));

export function growConifer(p, origin = [0, 0, 0]) {
  const T = coniferTraits(p), sp = T.sp, r = rng(p.seed * 7919 + 13), g0 = treeGround(origin[0], origin[2]);
  const branches = [], H = T.H, hb = H * (1 - T.crown);
  // trunk: straight with a gentle sweep and, in old trees, a slight wander near the top
  const leanA = r() * Math.PI * 2, n = Math.ceil((H + 0.35) / 0.35), pts = [], rad = [];
  let pos = [origin[0], g0 - 0.35, origin[2]], d = v3.norm([Math.cos(leanA) * sp.lean, 1, Math.sin(leanA) * sp.lean]);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (i) { const nz = [vnoise(t * 3 + p.seed, 1.3) - 0.5, 0, vnoise(t * 3 + p.seed, 7.9) - 0.5]; d = v3.norm(v3.add(d, v3.scale(nz, T.gnarl * 0.12 * (0.3 + t)))); pos = v3.add(pos, v3.scale(d, (H + 0.35) / n)); }
    pts.push(pos); rad.push(T.r0 * Math.max(0.06, 1 - 0.94 * Math.pow(t, 0.9)));
  }
  const trunk = { pts, rad, level: 0, primary: -1, parent: -1, len: H + 0.35, flare: sp.flare };
  branches.push(trunk);
  const trunkAt = (y) => { const f = Math.max(0, Math.min(n - 1e-3, (y - (g0 - 0.35)) / (H + 0.35) * n)), i = Math.floor(f), t = f - i; return { p: v3.lerp(pts[i], pts[i + 1], t), r: rad[i] * (1 - t) + rad[i + 1] * t }; };
  // one limb: angle from vertical a, azimuth az; sags with length (droop) and lifts at the tip (upturn)
  const limb = (base, az, a, L, r0, level, extra) => {
    const m = Math.max(2, Math.ceil(L / (level >= 3 ? 0.9 : 0.55))), P = [base], R = [r0], hz = [Math.cos(az), 0, Math.sin(az)], side = [-hz[2], 0, hz[0]];
    let q = base; const wob = r() * 50;
    for (let i = 1; i <= m; i++) {
      const t = i / m, ang = Math.max(0.15, Math.min(2.7, a + sp.droop * t * Math.min(1, L / 3) * 0.9 - sp.upturn * smooth(0.5, 1, t) * Math.min(1, L / 2)));
      const w = (vnoise(t * 2 + wob, 3.1) - 0.5) * 0.35 * T.gnarl * 3;
      const dir = v3.norm(v3.add(v3.add(v3.scale(hz, Math.sin(ang)), [0, Math.cos(ang), 0]), v3.scale(side, w)));
      q = v3.add(q, v3.scale(dir, L / m)); P.push(q); R.push(r0 * (1 - 0.8 * Math.pow(t, 0.9)));
    }
    const b = { pts: P, rad: R, level, primary: -1, parent: trunk, len: L, az, ...extra };
    b.primary = branches.length; branches.push(b); return b;
  };
  // whorls through the live crown
  let az0 = r() * Math.PI * 2, prevAz = az0;
  for (let y = g0 + hb; y < g0 + H - 0.3;) {
    const u = (y - g0 - hb) / Math.max(H - hb, 1e-3);
    y += T.whorl * (0.8 + 0.4 * r()) * (1 - 0.35 * u);
    if (r() < T.skip * (1 - 0.6 * u)) continue; // a missing whorl: irregular tiers, light through the crown
    const k = sp.per[0] + Math.floor(r() * (sp.per[1] - sp.per[0] + 1)), tr = trunkAt(y);
    prevAz += GOLD * 0.5 + r();
    for (let i = 0; i < k; i++) {
      if (r() < 0.08 + 0.15 * T.skip) continue;
      const az = prevAz + i * Math.PI * 2 / k + (r() - 0.5) * 0.9, L = T.lat * profile(u, T.round) * (0.75 + 0.45 * r()) + 0.15;
      if (L < 0.3) continue;
      const a = T.angLo + (T.angHi - T.angLo) * Math.pow(u, 0.8) + (r() - 0.5) * 0.25;
      const base = v3.add(tr.p, [Math.cos(az) * tr.r * 0.8, 0, Math.sin(az) * tr.r * 0.8]);
      const b = limb(base, az, a, L, Math.min(0.075, Math.max(0.016, tr.r * 0.1 + L * 0.008)), 2, { sides: 4, u, shareRect: 'lat' });
      // secondaries in the plate: alternate sides, shorter toward the tip
      if (L > 1.4) for (let t = 0.3, s = r() < 0.5 ? 1 : -1; t < 0.88; t += 0.55 / Math.sqrt(L), s = -s) {
        const fi = Math.min(b.pts.length - 2, Math.floor(t * (b.pts.length - 1))), q = b.pts[fi], dd = v3.norm(v3.sub(b.pts[fi + 1], q));
        const la = Math.max(0.35, L * 0.42 * (1 - t) + 0.25 * r()), a2 = Math.acos(Math.max(-1, Math.min(1, dd[1]))) + 0.15;
        limb(q, Math.atan2(dd[2], dd[0]) + s * (0.75 + 0.3 * r()), a2, la, b.rad[fi] * 0.55, 3, { sides: 3, u, shareRect: 'sec', sec: true });
      }
    }
  }
  // dead stubs below the live crown (self-pruning): short, thin, bare, drooping
  for (let y = g0 + 1.4; y < g0 + hb - 0.2; y += T.whorl * (1 + r())) {
    if (r() > T.stubs) continue;
    const tr = trunkAt(y), az = r() * Math.PI * 2;
    limb(v3.add(tr.p, [Math.cos(az) * tr.r * 0.8, 0, Math.sin(az) * tr.r * 0.8]), az, 1.55 + r() * 0.35, 0.3 + r() * 0.7 * Math.min(1, hb / 6), Math.max(0.015, tr.r * 0.12), 3, { sides: 3, dead: true, shareRect: 'stub' });
  }
  // roots (as the broadleaf grammar): radial, hugging then diving into the ground
  for (let k = 0; k < sp.roots; k++) {
    const a = k * (Math.PI * 2 / sp.roots) + r() * 0.5, dr = [Math.cos(a), 0, Math.sin(a)], P = [], R = [];
    const L = 0.45 + r() * 0.6 + T.r0 * 1.2, rr = T.r0 * (0.2 + r() * 0.1);
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, s = T.r0 * 0.4 + t * L, x = origin[0] + dr[0] * s + (vnoise(a * 3 + t * 2, 5) - 0.5) * 0.3 * t, z = origin[2] + dr[2] * s + (vnoise(a * 3 + t * 2, 9) - 0.5) * 0.3 * t, rad_ = rr * (1 - 0.8 * t);
      P.push([x, treeGround(x, z) + rad_ * (0.55 - 1.4 * t * t) + (1 - t) * 0.1, z]); R.push(rad_);
    }
    branches.push({ pts: P, rad: R, level: 0, primary: -1, parent: trunk, len: L, root: true });
  }
  return { branches, crownC: [origin[0], g0 + hb + (H - hb) * 0.4, origin[2]], g0, origin, H, hb, traits: T };
}

// sprays along every live lateral and secondary, plus a leader tuft. Returns tufts-like records for emitSprays.
export function growConiferFoliage(p, sk) {
  const T = sk.traits, sp = T.sp, r = rng(p.seed * 104729 + 3), sprays = [], ax = sk.origin, g0 = sk.g0, H = T.H, hb = sk.hb;
  const crownR = (y) => { const u = (y - g0 - hb) / Math.max(H - hb, 1e-3); return Math.max(0.3, T.lat * profile(Math.max(0, Math.min(1, u)), T.round) * 1.1 + 0.3); };
  for (const b of sk.branches) {
    if (b.level < 2 || b.dead || b.root) continue;
    const L = b.len, size0 = T.spray * (b.sec ? 0.85 : 1) * (1 - 0.25 * (b.u || 0)), step = size0 * (sp.sprites[0] === 4 ? 0.36 : 0.42);
    const s0 = b.sec ? 0.15 * L : T.fol * L;
    for (let s = s0, flip = r() < 0.5 ? 1 : -1; s <= L + 1e-3; s += step * (0.85 + 0.3 * r()), flip = -flip) {
      const f = Math.min(b.pts.length - 1.001, s / L * (b.pts.length - 1)), i = Math.floor(f), q = v3.lerp(b.pts[i], b.pts[i + 1], f - i);
      const d = v3.norm(v3.sub(b.pts[i + 1], b.pts[i]));
      const tip = s + step > L;
      const inner = s / Math.max(L, 1e-3);
      sprays.push({ p: q, d, flip, size: size0 * (0.85 + 0.3 * r()) * (tip ? 1.1 : 1), inner, u: b.u || 0, sec: !!b.sec, seed: r() });
      // the plate: side sprays either side of the twig, in the plane of the branch, shorter toward the tip
      if (!tip && sp.plate > 0) for (const sd of [-1, 1]) if (r() < sp.plate) {
        const hz = v3.norm([d[0], 0, d[2]]), side = [-hz[2] * sd, 0, hz[0] * sd], a = 0.55 + 0.35 * r();
        sprays.push({ p: v3.add(q, v3.scale(side, size0 * 0.08)), d: v3.norm(v3.add(v3.scale(d, Math.cos(a)), v3.scale(side, Math.sin(a)))), flip: -flip * sd, size: size0 * (0.7 + 0.25 * r()) * (1 - 0.3 * inner), inner, u: b.u || 0, sec: true, seed: r() });
      }
      if (tip) break;
    }
  }
  // the leader: a few sprays around the top, pointing up and out
  const top = sk.branches[0].pts[sk.branches[0].pts.length - 1];
  for (let k = 0; k < 4; k++) { const a = k * 1.7 + r(); sprays.push({ p: v3.add(top, [0, -0.25 - 0.25 * k, 0]), d: v3.norm([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]), flip: k % 2 ? 1 : -1, size: T.spray * 0.75, inner: 1, u: 1, seed: r(), lead: true }); }
  // shading normal and occlusion from the crown envelope: depth inside the crown, height in it, the underside of tiers
  for (const s of sprays) {
    const h = [s.p[0] - ax[0], 0, s.p[2] - ax[2]], rh = Math.hypot(h[0], h[2]), rc = crownR(s.p[1]), rho = Math.min(1.2, rh / rc);
    const out = rh > 1e-3 ? v3.scale(h, 1 / rh) : [0, 0, 0];
    s.massN = v3.norm(v3.add(v3.scale(out, 0.8), [0, 0.55 + 0.35 * (1 - Math.min(1, rho)), 0]));
    const u = Math.max(0, Math.min(1, (s.p[1] - g0 - hb) / Math.max(H - hb, 1e-3)));
    s.occ = Math.min(1, (0.42 + 0.58 * smooth(0.15, 0.95, rho)) * (0.78 + 0.22 * u));
  }
  return { tips: [], masses: [], clumps: [], tufts: sprays, sprays };
}

// one card per spray (16 floats, the botany.emitLeavesD layout): the sprite's base sits on the twig, its axis runs out
// along the branch, the card tilts about the branch alternately (V-shaped tiers) and hangs further in fir and pine
export function emitSprays(fol, p, out) {
  const r = rng(p.seed * 7907 + 5), sp = CONIFER_SPECIES[p.species];
  for (const s of fol.sprays) {
    let B = s.d;
    if (!s.lead) { B = v3.norm(v3.add(B, [0, -B[1] * 0.6, 0])); B = rotAxis(B, [0, 1, 0], (r() - 0.5) * 0.5); }
    const up = v3.norm(v3.sub([0, 1, 0], v3.scale(B, B[1])));
    const tilt = s.flip * sp.tilt * (0.55 + 0.5 * r()) * (s.lead ? 1.3 : 1);
    let N = rotAxis(up, B, tilt); if (s.lead) N = perp(B);
    const Tn = v3.norm(v3.cross(B, N));
    const c = v3.add(s.p, v3.add(v3.scale(B, s.size * 0.42), v3.scale(N, (r() - 0.5) * 0.06)));
    const core = sp.core > 0 && s.inner < sp.core && !s.sec;
    const spr = S + (core ? 8 + (r() < 0.5 ? 0 : 1) : sp.sprites[r() < 0.5 ? 0 : 1]);
    const T = r() < 0.5 ? Tn : v3.scale(Tn, -1);
    out.push(c[0], c[1], c[2], s.size, T[0], T[1], T[2], (out.length / 16 % 256) * 64, B[0], B[1], B[2], s.occ, s.massN[0], s.massN[1], s.massN[2], spr + r() * 0.99);
  }
}

// ------------------------------------------------------------------ fallen and decaying logs
// A log is a bark-only prototype of the same pipeline: a fallen bole with broken limb stubs (and, windthrown, an upturned
// root plate). Every vertex is flagged to follow the ground (the roots' vertex fit), so a log lies along the terrain
// wherever it is placed. p = { form: 'log', seed, heading, length, radius, decay (0 fresh .. 1 soft and sunken), plate }
export function growLog(p, origin = [0, 0, 0]) {
  const r = rng(p.seed * 613 + 7), g0 = treeGround(origin[0], origin[2]), branches = [];
  const dir = [Math.cos(p.heading), 0, Math.sin(p.heading)], side = [-dir[2], 0, dir[0]], L = p.length, n = Math.ceil(L / 0.45);
  const pts = [], rad = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = (t - 0.5) * L, wob = (vnoise(t * 3 + p.seed, 4.2) - 0.5) * 0.25;
    const rr = p.radius * (1 - 0.35 * t) * (1 + 0.12 * (vnoise(t * 9 + p.seed, 1.7) - 0.5)) * (t > 0.92 && !p.plate ? 0.85 : 1);
    const x = origin[0] + dir[0] * s + side[0] * wob, z = origin[2] + dir[2] * s + side[2] * wob;
    pts.push([x, treeGround(x, z) + rr * (0.82 - 0.35 * p.decay), z]); rad.push(rr);
  }
  branches.push({ pts, rad, level: 0, primary: -1, parent: -1, len: L, ground: true, sides: 9 });
  for (let k = 0; k < 3 + Math.floor(r() * 4); k++) { // broken limb stubs, a few pointing up, most along the ground
    const t = 0.2 + r() * 0.7, i = Math.floor(t * n), q = pts[i], sd = r() < 0.5 ? -1 : 1, up = r() < 0.35;
    const d = v3.norm(v3.add(v3.add(v3.scale(side, sd), v3.scale(dir, 0.4 + r() * 0.4)), [0, up ? 0.9 : 0.05, 0])), l = 0.3 + r() * (up ? 0.6 : 1.1);
    const P = [v3.add(q, v3.scale(d, rad[i] * 0.7)), v3.add(q, v3.scale(d, rad[i] * 0.7 + l * 0.5)), v3.add(q, v3.scale(d, rad[i] * 0.7 + l))];
    branches.push({ pts: P, rad: [rad[i] * 0.28, rad[i] * 0.2, rad[i] * 0.12], level: 2, primary: -1, parent: branches[0], len: l, ground: true, sides: 4 });
  }
  if (p.plate) { // the upturned root plate at the butt end: roots fanning out in the vertical plane
    const c = pts[0], R = p.radius * 3.2;
    for (let k = 0; k < 9; k++) { const a = (k / 8) * Math.PI * 1.15 - 0.08 + (r() - 0.5) * 0.2, e = v3.norm(v3.add(v3.scale(side, Math.cos(a)), [0, Math.sin(a), 0]));
      const P = [], Rr = []; for (let i = 0; i <= 4; i++) { const t = i / 4; P.push(v3.add(v3.add(c, v3.scale(dir, -0.15 - 0.2 * t)), v3.scale(e, p.radius * 0.6 + t * R * (0.7 + 0.5 * r())))); Rr.push(p.radius * 0.28 * (1 - 0.8 * t)); }
      branches.push({ pts: P, rad: Rr, level: 2, primary: -1, parent: branches[0], len: R, ground: true, sides: 4 }); }
  }
  return { branches, crownC: [origin[0], g0 + 0.5, origin[2]], g0, origin };
}
export const LOG_PROTOS = [
  { form: 'log', seed: 5, heading: 0.0, length: 6.5, radius: 0.32, decay: 0.15, plate: false, bark: 'firBark' },
  { form: 'log', seed: 9, heading: Math.PI / 3, length: 5.2, radius: 0.27, decay: 0.8, plate: false, bark: 'weathered' },
  { form: 'log', seed: 14, heading: Math.PI * 2 / 3, length: 7.5, radius: 0.36, decay: 0.45, plate: true, bark: 'firBark' },
].map((p) => ({ ...p, approach: 'D', leafSize: 0.4, trunkRadius: p.radius }));
