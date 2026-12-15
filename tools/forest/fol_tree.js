// one tree, many angles and foliage variants: crops of the left eye + fragments + leaf GPU time
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
const VARS = [
  ['full', { fol: 'adaptive', interior: false, force: 0 }], ['culled', { fol: 'adaptive', force: 0 }], ['tight', { fol: 'adaptive', force: 0, tight: true }],
  ['c50', { fol: 'adaptive', force: 1 }], ['c25', { fol: 'adaptive', force: 2 }], ['c10', { fol: 'adaptive', force: 3 }], ['c10t', { fol: 'adaptive', force: 3, tightClu: true }], ['classic', { fol: 'classic' }],
];
(async () => {
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { const a = window.__app; a.setPopulation(1); const P = a.R.scene.presets.edge; for (let i = 0; i < 100; i++) { const f = window.__pf.frame(P); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; } });
  const poses = await p.evaluate(() => {
    const a = window.__app, R = a.R, b = R.scene.bf, t = b.trees[0], pr = b.protos[t.variant], s = t.scale, H = R.scene.height;
    const C = [t.pos[0], t.pos[1] + pr.height * 0.5 * s, t.pos[2]], kArt = 270 / 1.11 / 2;
    const look = (pos, tgt) => { const dx = tgt[0] - pos[0], dy = tgt[1] - pos[1], dz = tgt[2] - pos[2]; return { pos, yaw: Math.atan2(-dx, -dz), pitch: -Math.atan2(dy, Math.hypot(dx, dz)) }; };
    const side = (ppm, az = 0.6) => { const d = kArt * s / ppm, x = C[0] + Math.sin(az) * d, z = C[2] + Math.cos(az) * d; return look([x, H(x, z) + 1.7, z], C); };
    const ab = (() => { const d = kArt * s / 8, e = Math.PI / 4, x = C[0] + Math.sin(0.6) * d * Math.cos(e), z = C[2] + Math.cos(0.6) * d * Math.cos(e); return look([x, C[1] + d * Math.sin(e), z], C); })();
    const ux = t.pos[0] + 1.3, uz = t.pos[2] + 0.9; const under = look([ux, H(ux, uz) + 1.2, uz], [C[0] - 0.4, C[1] + 1.5, C[2] - 0.3]);
    const inside = look([C[0] + 1.0, C[1] - 0.2, C[2] + 0.6], [C[0] - 3, C[1] + 0.3, C[2] - 1.5]);
    return { info: { variant: t.variant, scale: s, cards: pr.cards, kept: pr.fol.idxCount, levels: pr.fol.levelRange.map((x) => x.count), height: pr.height * s }, P: { near: side(20), mid: side(8), far: side(4), above: ab, under, inside }, C, rad: pr.radius * s, hh: pr.height * s };
  });
  console.log(JSON.stringify(poses.info));
  const out = [];
  for (const [pn, P] of Object.entries(poses.P)) {
    // crop: the tree's bounding box in the left eye
    const crop = await p.evaluate(({ P, C, rad, hh }) => {
      const e = window.__pf.eyes(P)[0], m = (A, v) => [0, 1, 2, 3].map((r) => A[r] * v[0] + A[4 + r] * v[1] + A[8 + r] * v[2] + A[12 + r]);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, all = true;
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) {
        const w = [C[0] + dx * rad, C[1] + dy * hh * 0.55, C[2] + dz * rad], q = m(e.proj, m(e.view, w));
        if (q[3] <= 0.05) { all = false; continue; } const sx = (q[0] / q[3] * 0.5 + 0.5) * 1440, sy = (1 - (q[1] / q[3] * 0.5 + 0.5)) * 1584;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      if (!all || x1 - x0 > 1300) return [0, 0, 1440, 1584];
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, s = Math.max(x1 - x0, y1 - y0) * 1.1 / 2;
      return [Math.max(0, cx - s), Math.max(0, cy - s), Math.min(1440, cx + s), Math.min(1584, cy + s)].map(Math.round);
    }, { P, C: poses.C, rad: poses.rad, hh: poses.hh });
    for (const [vn, v] of VARS) {
      const setup = { bfOpt: { ...(await p.evaluate(() => window.__app.S.bfOpt)), fol: v.fol, interior: v.interior !== false, tight: !!v.tight, tightClu: !!v.tightClu, imp: false }, bfDiag: { forceLevel: v.force ?? null } };
      const t = await measure(p, P, setup, 3);
      const fr = await p.evaluate(({ P, setup }) => { const a = window.__app, keep = { bfOpt: a.S.bfOpt, bfDiag: a.S.bfDiag }; Object.assign(a.S, setup); const r = a.R.bfCountFragments(window.__pf.eyes(P), a.S); window.__pf.frame(P); Object.assign(a.S, keep); return r; }, { P, setup });
      // image (render with the setup)
      await p.evaluate(({ P, setup }) => { const a = window.__app, keep = { bfOpt: a.S.bfOpt, bfDiag: a.S.bfDiag }; Object.assign(a.S, setup); window.__pf.frame(P); window.__pf.frame(P); Object.assign(a.S, keep); }, { P, setup });
      fs.writeFileSync(`pf/tree_${pn}_${vn}.jpg`, Buffer.from((await p.evaluate(() => window.__pf.png(0.92))).split(',')[1], 'base64'));
      const r = { pose: pn, v: vn, crop, leavesMs: t.seg.leaves, ms: t.ms, tris: t.tris, tiers: t.tiers, leafRaster: fr.raster.leaves, leafOut: fr.out.leaves, px: fr.raster.pixels };
      out.push(r); console.log(JSON.stringify(r));
    }
  }
  fs.writeFileSync('pf/tree.json', JSON.stringify({ info: poses.info, rows: out }, null, 1));
  console.log('errors', logs.length, logs.slice(0, 3).join('\n')); await b.close();
})();
