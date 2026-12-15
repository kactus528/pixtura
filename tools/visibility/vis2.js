// (a) ideal shading: fragments that would be shaded after a perfect depth prepass vs now; (b) frame-to-frame visibility coherence under head turns.
process.env.SCENE = 'forest';
const { open } = require('./pf_lib.js'); const fs = require('fs');
(async () => { const { b, p, logs } = await open(500);
  await p.evaluate(() => {
    const a = window.__app, R = a.R, gl = R.gl; window.__vis = { mode: 0, rec: [] };
    let attr12 = 0; const vap = gl.vertexAttribPointer.bind(gl); gl.vertexAttribPointer = (i, ...x) => { if (i === 12) attr12 = x[4] / 32; return vap(i, ...x); };
    const dai = gl.drawArraysInstanced.bind(gl), da = gl.drawArrays.bind(gl);
    let seg = null; const so = R.seg.bind(R); R.seg = (n) => { seg = n; return so(n); };
    const wrap = (f) => (...x) => { const V = window.__vis; if (!V.query) return f(...x);
      const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); f(...x); gl.endQuery(gl.ANY_SAMPLES_PASSED); V.rec.push({ q, eye: V.eye, seg, inst0: attr12 }); };
    gl.drawArraysInstanced = wrap(dai); gl.drawArrays = wrap(da);
    const ds = R.drawScene.bind(R); let eye = 0;
    R.drawScene = (...x) => { const V = window.__vis;
      if (V.mode === 1) { // ideal shading count: depth prepass of the whole scene, then count against it
        gl.disable(gl.BLEND); gl.colorMask(false, false, false, false); a.S.debug = 0; ds(...x);
        gl.colorMask(true, true, true, true); gl.enable(gl.BLEND); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); a.S.debug = 31; ds(...x);
        gl.depthFunc(gl.LESS); gl.depthMask(true); return; }
      if (V.mode === 2) { ds(...x); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
        V.query = true; V.eye = eye; ds(...x); V.query = false; gl.depthFunc(gl.LESS); gl.depthMask(true); gl.colorMask(true, true, true, true); eye = 1 - eye; return; }
      return ds(...x); };
  });
  const out = { ideal: {}, turn: {} };
  for (const pose of ['trail', 'dense', 'canopy', 'glade']) {
    const r = await p.evaluate((pose) => { const a = window.__app, R = a.R, P = R.scene.presets[pose], gl = R.gl;
      Object.assign(a.S, { align: 1, alignSS: 3, wind: 0 }); const V = window.__vis;
      const cnt = R.bfCountFragments(window.__pf.eyes(P), a.S);
      // ideal: render counter frame 31 with prepass
      V.mode = 1; a.S.debug = 31; const info = R.render(window.__pf.eyes(P), null, a.S); a.S.debug = 0; V.mode = 0;
      const T = R.targets, w = info.w, h = info.h, px = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const c = { ground: 0, bark: 0, leaves: 0, understory: 0 }; for (let i = 0; i < px.length; i += 4) { c.ground += px[i]; c.bark += px[i + 1]; c.leaves += px[i + 2]; c.understory += px[i + 3]; }
      const n = w * h, f = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'pixels' && k !== 'covered').map(([k, v]) => [k, +(v / n).toFixed(3)]));
      return { raster: f(cnt.raster), survive: f(cnt.survive), written: f(cnt.out), ideal: f(c) }; }, pose);
    out.ideal[pose] = r; console.log('ideal', pose, JSON.stringify(r));
  }
  // head turn coherence at the dense and glade poses: 2.8 deg (200 deg/s at 72 Hz), 7 deg (at 30 Hz / 500 deg/s at 72), 14 deg (at 14 fps)
  const visSet = async (P) => { await p.evaluate((P) => { const a = window.__app, V = window.__vis; a.S.bfOpt.inst = false; V.rec = []; V.mode = 2; window.__pf.frame(P); V.mode = 0; a.S.bfOpt.inst = true; }, P);
    await new Promise((r) => setTimeout(r, 300));
    return p.evaluate(async () => { const gl = window.__app.R.gl, V = window.__vis, R = window.__app.R, inst = R.bfR.inst;
      for (let k = 0; k < 50; k++) { if (V.rec.every((r) => gl.getQueryParameter(r.q, gl.QUERY_RESULT_AVAILABLE))) break; await new Promise((r) => setTimeout(r, 100)); }
      const vis = {}, drawn = {}; for (const r of V.rec) { const v = !!gl.getQueryParameter(r.q, gl.QUERY_RESULT); gl.deleteQuery(r.q); if (r.seg !== 'bark') continue;
        const k = `${inst[r.inst0 * 8].toFixed(2)},${inst[r.inst0 * 8 + 2].toFixed(2)}`; drawn[k] = 1; if (v) vis[k] = 1; }
      return { vis: Object.keys(vis), drawn: Object.keys(drawn) }; }); };
  for (const pose of ['dense', 'glade']) {
    const P0 = await p.evaluate((pose) => window.__app.R.scene.presets[pose], pose); const A = await visSet(P0); out.turn[pose] = {};
    for (const deg of [2.8, 7, 14]) { const P1 = { ...P0, yaw: P0.yaw + deg * Math.PI / 180 }; const B = await visSet(P1);
      const a0 = new Set(A.vis), d0 = new Set(A.drawn);
      const newVis = B.vis.filter((k) => !a0.has(k)), fromOcc = newVis.filter((k) => d0.has(k)), fromFrustum = newVis.filter((k) => !d0.has(k));
      const r = { visibleNow: B.vis.length, visibleLast: A.vis.length, newlyVisible: newVis.length, wasOccluded: fromOcc.length, wasOutsideFrustum: fromFrustum.length };
      out.turn[pose][deg] = r; console.log('turn', pose, deg, JSON.stringify(r)); }
  }
  fs.writeFileSync('prof/vis2.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length, logs.slice(0, 3)); await b.close(); })();
