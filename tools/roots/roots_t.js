// Roots on the ground: (1) how far root vertices float above / sink below the drawn ground without the fit (CPU, all trees),
// (2) close-ups of the steepest tree bases with the fit off and on (SwiftShader render).
process.env.SCENE = 'forest';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/roots';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, bf = a.scene().bf, hm = bf.hm, n = hm.n;
    const T = (i, j) => hm.hm[Math.min(n - 1, j) * n + Math.min(n - 1, i)];
    const meshY = (x, z) => { const fx = Math.min(95.999, Math.max(0, x + 48)), fz = Math.min(95.999, Math.max(0, z + 48)), ci = Math.floor(fx), cj = Math.floor(fz), u = fx - ci, w = fz - cj;
      const A = T(2 * ci, 2 * cj), B = T(2 * ci + 2, 2 * cj), C = T(2 * ci, 2 * cj + 2), D = T(2 * ci + 2, 2 * cj + 2); return u >= w ? A + (B - A) * u + (D - B) * w : A + (C - A) * w + (D - C) * u; };
    const F = bf.barkData.length / bf.barkVerts, G = bf.barkGnd;
    // per variant: the vertices of its nearest tier (tier 0)
    const gaps = [], slopes = [];
    const trees = bf.trees.slice(0, bf.population);
    for (const t of trees) {
      const pr = bf.protos[t.variant], tr = pr.tiers[0], c = Math.cos(t.turn), s = Math.sin(t.turn);
      for (let q = tr.first; q < tr.first + tr.count; q += 3) {
        if (G[q * 2 + 1] < 0.999) continue; // roots only
        const x = bf.barkData[q * F], y = bf.barkData[q * F + 1], z = bf.barkData[q * F + 2];
        const wx = t.pos[0] + (c * x + s * z) * t.scale, wz = t.pos[2] + (-s * x + c * z) * t.scale;
        const groundUnder = t.pos[1] + (y - G[q * 2]) * t.scale; // where the root believes the ground is
        gaps.push(groundUnder - meshY(wx, wz));
      }
      slopes.push({ t, sl: Math.hypot(meshY(t.pos[0] + 1, t.pos[2]) - meshY(t.pos[0] - 1, t.pos[2]), meshY(t.pos[0], t.pos[2] + 1) - meshY(t.pos[0], t.pos[2] - 1)) / 2 });
    }
    const ab = gaps.map(Math.abs).sort((x, y) => x - y), q = (f) => +ab[Math.floor(f * (ab.length - 1))].toFixed(3);
    const stats = { rootVerts: gaps.length, absMed: q(0.5), absP90: q(0.9), absP99: q(0.99), max: q(1), floatingOver5cm: +(100 * gaps.filter((g) => g > 0.05).length / gaps.length).toFixed(1), sinkingOver5cm: +(100 * gaps.filter((g) => g < -0.05).length / gaps.length).toFixed(1) };
    // close-ups: 4 steep bases (visible part of the forest), camera 2.6 m downhill-ish, eye 1.2 m above ground
    slopes.sort((x, y) => y.sl - x.sl);
    const picks = slopes.slice(0, 4).map(({ t, sl }) => ({ t, sl }));
    const read = () => PF.png(0.9);
    const imgs = [];
    for (const { t, sl } of picks) {
      const ang = Math.atan2(meshY(t.pos[0] + 1, t.pos[2]) - meshY(t.pos[0] - 1, t.pos[2]), meshY(t.pos[0], t.pos[2] + 1) - meshY(t.pos[0], t.pos[2] - 1)) + Math.PI / 2; // look across the slope
      const d = 2.8, cx = t.pos[0] + Math.sin(ang) * d, cz = t.pos[2] + Math.cos(ang) * d, cy = meshY(cx, cz) + 1.2;
      const yaw = Math.atan2(cx - t.pos[0], cz - t.pos[2]), pitch = Math.atan2(cy - t.pos[1] - 0.2, d);
      const P = { pos: [cx, cy, cz], yaw, pitch };
      const out = [];
      for (const fit of [false, true]) { S.bfOpt = { ...S.bfOpt, rootFit: fit }; for (let k = 0; k < 6; k++) PF.frame(P); out.push(read()); }
      imgs.push({ sl: +sl.toFixed(2), out });
    }
    S.bfOpt = { ...S.bfOpt, rootFit: true };
    return { stats, imgs, err: gl.getError() };
  });
  r.imgs.forEach((im, i) => im.out.forEach((u, k) => fs.writeFileSync(`${OUT}/base${i}_${k ? 'fit' : 'old'}.jpg`, Buffer.from(u.split(',')[1], 'base64'))));
  console.log(JSON.stringify({ stats: r.stats, slopes: r.imgs.map((x) => x.sl), err: r.err })); console.log('logs', logs.slice(0, 6)); await b.close();
})();
