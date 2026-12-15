// Forest Walk profile: reference frame + one-at-a-time ablations, per route pose (SwiftShader: relative only)
process.env.SCENE = 'forest';
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
const POSES = (process.env.POSES || 'trail,dense,canopy,glade').split(',');
(async () => { const { b, p, logs } = await open(500);
  await p.evaluate(() => { const R = window.__app.R;
    // per-segment draw calls and triangles; CPU time of the understory per-frame work
    const so = R.seg.bind(R); R.segCount = {}; let cur = null, dc0 = 0, tr0 = 0;
    R.seg = (n) => { if (cur) { const c = R.segCount[cur] || (R.segCount[cur] = { dc: 0, tris: 0 }); c.dc += R.dc - dc0; c.tris += R.tris - tr0; } cur = n; dc0 = R.dc; tr0 = R.tris; return so(n); };
    const uf = R.ugFrame.bind(R); R.ugFrame = (...x) => { const t = performance.now(); const r = uf(...x); R.ugMs = performance.now() - t; return r; };
  });
  const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const base = { arch: 'direct', align: 1, alignSS: 3, cellAnchor: 0.5, wind: 0, bfOpt: { ...opt } };
  const V = (o = {}, bo = {}) => ({ ...base, ...o, bfOpt: { ...opt, ...bo } });
  const variants = [
    ['warm-up (discarded)', V()],
    ['reference', V()],
    ['head-aligned cells, same resolution', V({ align: 4 })],
    ['wind on (0.6)', V({ wind: 0.6 })],
    ['internal 540 rows (alignSS 2)', V({ alignSS: 2 })],
    ['no leaves', V({}, { leaves: false })],
    ['no bark', V({}, { bark: false })],
    ['no understory', V({}, { understory: false })],
    ['no ground', V({}, { ground: false })],
    ['no sky', V({}, { sky: false })],
    ['reference (again)', V()],
  ];
  const out = { poses: {} };
  for (const pose of POSES) {
    const P = out.poses[pose] = { variants: {} };
    for (const [name, setup] of variants) {
      await p.evaluate(() => { window.__app.R.segCount = {}; });
      const t = await measure(p, pose, setup, 5);
      const extra = await p.evaluate(() => { const R = window.__app.R; const sc = {}; for (const [k, v] of Object.entries(R.segCount)) sc[k] = { dc: v.dc / 3, tris: Math.round(v.tris / 3) };
        return { segCount: sc, bfStats: JSON.parse(JSON.stringify(R.bfStats)), ug: R.ugStats ? { plants: R.ugStats.plants, cards: R.ugStats.cards, chunks: R.ugStats.chunks } : null, ugMs: R.ugMs }; });
      P.variants[name] = { ...t, ...extra };
      console.log(pose, '|', name, '|', t.ms, 'ms cpu', t.cpu, 'cull', t.bfFrameMs, '|', JSON.stringify(t.seg), '| dc', t.dc, 'tris', t.tris, t.internal);
    }
    // mono: one eye only, same settings as reference
    P.mono = await p.evaluate(({ pose }) => { const a = window.__app, R = a.R, Pp = R.scene.presets[pose], gl = R.gl; a.S.align = 1; a.S.alignSS = 3; a.S.wind = 0;
      const v = window.__pf.eyes(Pp).slice(0, 1); R.render(v, window.__pf.fb, a.S); const px = new Uint8Array(4); const ms = [];
      for (let i = 0; i < 5; i++) { const t = performance.now(); R.render(window.__pf.eyes(Pp).slice(0, 1), window.__pf.fb, a.S); gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - t); }
      ms.sort((x, y) => x - y); return { ms: +ms[2].toFixed(1), dc: R.dc, tris: Math.round(R.tris) }; }, { pose });
    console.log(pose, '| mono', JSON.stringify(P.mono));
    // fragments per internal pixel: rasterised (no depth test), surviving cut-outs (no depth test), written (depth test)
    P.frag = await p.evaluate(({ pose }) => { const a = window.__app, R = a.R, Pp = R.scene.presets[pose]; a.S.bfOpt.understory = true; a.S.align = 1; a.S.alignSS = 3;
      window.__pf.frame(Pp); const r = R.bfCountFragments(window.__pf.eyes(Pp), a.S); const px = r.raster.pixels; const o = { pixels: px, covered: +(r.out.covered / px).toFixed(3) };
      for (const c of ['ground', 'bark', 'leaves', 'understory']) o[c] = { raster: +(r.raster[c] / px).toFixed(3), survive: +(r.survive[c] / px).toFixed(3), out: +(r.out[c] / px).toFixed(3) };
      return o; }, { pose });
    console.log(pose, '| frag', JSON.stringify(P.frag));
    fs.writeFileSync('prof/prof.json', JSON.stringify(out, null, 1));
  }
  out.load = await p.evaluate(() => { const R = window.__app.R, u = R.ugData; return { ug: u && u.ms, texMB: +(R.texBytesEstimate() / 1048576).toFixed(1), bakeMs: R.bfK && R.bfK.ms }; });
  out.errors = logs; fs.writeFileSync('prof/prof.json', JSON.stringify(out, null, 1));
  console.log('load', JSON.stringify(out.load), 'errors', logs.length, logs.slice(0, 3)); await b.close(); })();
