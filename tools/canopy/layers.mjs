// Canopy investigation, step 1 (CPU, hardware independent): parallel rays through each tree prototype's near leaf cards
// (interior-culled set, as drawn for near trees). Per ray: card rectangles crossed (rasterised fragments), how many pass
// the sprite cut-out, and the first visible one. Then "tuft cores": an opaque ellipsoid inside each leaf tuft (the
// generator's own masses) at k x the tuft radius. Cards inside a core are dropped; fragments behind a core's surface
// are rejected by depth (if early depth testing works). Visual change: rays whose first visible surface changes.
import { buildBattlefieldScene, BF_PROTOS } from '../../src/battlefield.js';
import { growSkeleton, growFoliage } from '../../src/botany.js';
import { LEAF_SPRITES } from '../../src/leaves.js';
import { v3 } from '../../src/math.js';
const CH = ['.', '#', 'o', '+'];
const SPR = LEAF_SPRITES.map((s) => s.rows.slice().reverse().map((r) => [...r].map((c) => CH.indexOf(c) > 0)));
const sc = buildBattlefieldScene({ layout: 'forest', population: 500 }), C = sc.bf.cardTex;
const KS = (process.env.KS || '0,0.45,0.6,0.75,0.9').split(',').map(Number), LEVEL = process.env.LEVEL || 'tuft'; // tuft | clump
const out = [];
for (let v = 0; v < sc.bf.protos.length; v++) {
  const pr = sc.bf.protos[v], p = BF_PROTOS[v], sk = growSkeleton(p, [0, 0, 0]), fol = growFoliage(p, sk);
  const tufts = (LEVEL === 'clump' ? fol.clumps.map((c) => ({ p: c.c, r: c.r, stray: false })) : fol.tufts).map((t) => ({ p: [t.p[0], t.p[1] - sk.g0, t.p[2]], r: t.r, stray: !!t.stray }));
  const cards = pr.fol.keep.map((i) => { const o = (pr.cardStart + i) * 16; const T = [C[o + 4], C[o + 5], C[o + 6]], B = [C[o + 8], C[o + 9], C[o + 10]];
    return { c: [C[o], C[o + 1], C[o + 2]], h: C[o + 3] / 2, T, B, N: v3.norm(v3.cross(T, B)), spr: Math.floor(C[o + 15]) }; });
  const inCore = (q, k) => { for (const t of tufts) { if (t.stray) continue; const R = t.r * k; const d = [(q[0] - t.p[0]) / R, (q[1] - t.p[1]) / (R * 0.85), (q[2] - t.p[2]) / R]; if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] < 1) return true; } return false; };
  // ray / ellipsoid entry
  const coreN = (o, d, k) => { let n = 0; for (const t of tufts) { if (t.stray) continue; const R = t.r * k, s = [1 / R, 1 / (R * 0.85), 1 / R];
      const O = [(o[0] - t.p[0]) * s[0], (o[1] - t.p[1]) * s[1], (o[2] - t.p[2]) * s[2]], D = [d[0] * s[0], d[1] * s[1], d[2] * s[2]];
      const a = v3.dot(D, D), b = v3.dot(O, D), c = v3.dot(O, O) - 1; if (b * b - a * c >= 0) n++; } return n; };
  const coreT = (o, d, k) => { let best = 1e9; for (const t of tufts) { if (t.stray) continue; const R = t.r * k, s = [1 / R, 1 / (R * 0.85), 1 / R];
      const O = [(o[0] - t.p[0]) * s[0], (o[1] - t.p[1]) * s[1], (o[2] - t.p[2]) * s[2]], D = [d[0] * s[0], d[1] * s[1], d[2] * s[2]];
      const a = v3.dot(D, D), b = v3.dot(O, D), c = v3.dot(O, O) - 1, disc = b * b - a * c; if (disc < 0) continue; const tt = (-b - Math.sqrt(disc)) / a; if (tt > 0 && tt < best) best = tt; }
    return best; };
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const k of cards) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], k.c[a] - k.h * 1.5); hi[a] = Math.max(hi[a], k.c[a] + k.h * 1.5); }
  const ctr = v3.scale(v3.add(lo, hi), 0.5), rad = v3.len(v3.sub(hi, lo)) / 2;
  const S = Object.fromEntries(KS.map((k) => [k, { drop: 0, R: 0, A: 0, Rz: 0, Az: 0, filled: 0, covered: 0, shell: 0, dz: 0, dzn: 0 }])); let rays = 0, hitRays = 0, R0 = 0, A0 = 0;
  const drop = Object.fromEntries(KS.map((k) => [k, cards.map((c) => k > 0 && inCore(c.c, k))]));
  for (const k of KS) S[k].drop = drop[k].filter(Boolean).length / cards.length;
  for (const el of [-30, -10, 10, 30, 50]) for (let az = 0; az < 8; az++) {
    const e = el * Math.PI / 180, a = az * Math.PI / 4 + 0.3, d = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)]; // ray direction (viewer looks along d)
    const U = v3.norm(v3.cross(d, [0, 1, 0])), W = v3.cross(U, d), G = 70;
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const o = v3.add(v3.sub(ctr, v3.scale(d, rad * 1.5)), v3.add(v3.scale(U, (i / (G - 1) * 2 - 1) * rad), v3.scale(W, (j / (G - 1) * 2 - 1) * rad)));
      const hits = [];
      cards.forEach((c, ci) => { const den = v3.dot(d, c.N); if (Math.abs(den) < 1e-4) return; const t = v3.dot(v3.sub(c.c, o), c.N) / den; if (t <= 0) return;
        const q = v3.sub(v3.add(o, v3.scale(d, t)), c.c), u = v3.dot(q, c.T) / c.h, w = v3.dot(q, c.B) / c.h; if (Math.abs(u) > 1 || Math.abs(w) > 1) return;
        const x = Math.min(15, Math.floor((u * 0.5 + 0.5) * 16)), y = Math.min(15, Math.floor((w * 0.5 + 0.5) * 16)); hits.push({ t, ci, op: SPR[c.spr][y][x] }); });
      rays++; if (!hits.length) continue; hits.sort((x, y) => x.t - y.t);
      const first = hits.find((h) => h.op); if (first) hitRays++; R0 += hits.length; A0 += hits.filter((h) => h.op).length;
      for (const k of KS) { const s = S[k], ct = k > 0 ? coreT(o, d, k) : 1e9, kept = hits.filter((h) => !drop[k][h.ci]);
        s.R += kept.length; s.A += kept.filter((h) => h.op).length;
        const front = kept.filter((h) => h.t < ct); s.Rz += front.length; s.Az += front.filter((h) => h.op).length;
        const f2 = front.find((h) => h.op); if (k > 0) s.shell += coreN(o, d, k);
        const tv = f2 ? f2.t : ct; if (first && tv < 1e9) { s.dz += Math.abs(tv - first.t); s.dzn++; } const vis = f2 ? f2.ci : ct < 1e9 ? 'core' : null;
        if ((first ? first.ci : null) !== vis) { if (!first) s.filled++; else s.covered++; } }
    }
  }
  const row = { proto: v, cards: cards.length, tufts: tufts.length, crownPx: hitRays, frag: +(R0 / hitRays).toFixed(2), pass: +(A0 / hitRays).toFixed(2), k: {} };
  for (const k of KS) { const s = S[k]; row.k[k] = { dropCards: +(100 * s.drop).toFixed(0), frag: +(s.R / hitRays).toFixed(2), fragEarlyZ: +(s.Rz / hitRays).toFixed(2), passEarlyZ: +(s.Az / hitRays).toFixed(2), holesFilledPct: +(100 * s.filled / hitRays).toFixed(1), firstLeafChangedPct: +(100 * s.covered / hitRays).toFixed(1), shellLayers: +(s.shell / hitRays).toFixed(2), depthErrCm: +(100 * s.dz / Math.max(1, s.dzn)).toFixed(1) }; }
  out.push(row); console.log(JSON.stringify(row));
}
import('fs').then((fs) => fs.writeFileSync(new URL(`./layers_${LEVEL}.json`, import.meta.url), JSON.stringify(out, null, 1)));
