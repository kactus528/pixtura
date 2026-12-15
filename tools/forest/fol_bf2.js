const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
(async () => {
  const { b, p, logs } = await open(500);
  const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const CFG = [['classic', { fol: 'classic' }], ['adaptive', {}], ['adaptiveRect', { tightClu: false }], ['noClusters', { clusters: false }]];
  const out = [];
  for (const pose of ['edge', 'path', 'forest'])
    for (const [name, o] of CFG) {
      const setup = { bfOpt: { ...opt, ...o }, bfDiag: {} };
      const t = await measure(p, pose, setup, 5);
      const fr = await p.evaluate(({ pose, setup }) => { const a = window.__app, keep = { bfOpt: a.S.bfOpt, bfDiag: a.S.bfDiag }; Object.assign(a.S, setup); const r = a.R.bfCountFragments(window.__pf.eyes(a.R.scene.presets[pose]), a.S); Object.assign(a.S, keep); return r; }, { pose, setup });
      const P = fr.raster.pixels;
      const r = { pose, name, ms: t.ms, cpu: t.cpu, bfFrameMs: t.bfFrameMs, seg: t.seg, dc: t.dc, tris: t.tris, tiers: t.tiers, leafRaster: +(fr.raster.leaves / P).toFixed(2), leafOut: +(fr.out.leaves / P).toFixed(2) };
      out.push(r); console.log(JSON.stringify(r));
      if (name === 'classic' || name === 'adaptive') { await p.evaluate(({ pose, setup }) => { const a = window.__app, keep = { bfOpt: a.S.bfOpt, bfDiag: a.S.bfDiag }; Object.assign(a.S, setup); window.__pf.frame(a.R.scene.presets[pose]); window.__pf.frame(a.R.scene.presets[pose]); Object.assign(a.S, keep); }, { pose, setup });
        fs.writeFileSync(`pf/bf_${pose}_${name}.jpg`, Buffer.from((await p.evaluate(() => window.__pf.png(0.9))).split(',')[1], 'base64')); }
    }
  // walk: 72 frames at 1.4 m/s along the dirt path, intervals + level changes per frame
  for (const [name, o] of CFG.slice(0, 2)) {
    const w = await p.evaluate(({ setup }) => { const a = window.__app, S = a.S, R = a.R; const keep = { bfOpt: S.bfOpt }; Object.assign(S, setup);
      const P0 = R.scene.presets.path, H = R.scene.height, ms = [], changes = [];
      for (let i = 0; i < 72; i++) { const x = P0.pos[0] - Math.sin(P0.yaw) * i * 1.4 / 72 * 4, z = P0.pos[2] - Math.cos(P0.yaw) * i * 1.4 / 72 * 4;
        const before = R.bfLevelPrev ? R.bfLevelPrev.slice() : null; const f = window.__pf.frame({ pos: [x, H(x, z) + 1.7, z], yaw: P0.yaw, pitch: P0.pitch }); ms.push(+f.ms.toFixed(1));
        let ch = 0; if (before && R.bfLevelPrev) for (let k = 0; k < before.length; k++) if (before[k] >= 0 && R.bfLevelPrev[k] >= 0 && before[k] !== R.bfLevelPrev[k]) ch++; changes.push(ch); }
      Object.assign(S, keep); return { ms, changes }; }, { setup: { bfOpt: { ...opt, ...o } } });
    const a = w.ms.slice().sort((x, y) => x - y), q = (f) => a[Math.floor(f * (a.length - 1))];
    const r = { walk: name, avg: +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(1), p95: q(0.95), p99: q(0.99), max: a[a.length - 1], levelChangesPerFrame: +(w.changes.reduce((s, x) => s + x, 0) / w.changes.length).toFixed(2) };
    out.push(r); console.log(JSON.stringify(r));
  }
  out.push({ texMB: await p.evaluate(() => window.__app.R.texBytesEstimate() / 1048576) });
  fs.writeFileSync('pf/fol_bf2.json', JSON.stringify(out, null, 1));
  console.log('errors', logs.length, logs.slice(0, 3).join('\n')); await b.close();
})();
