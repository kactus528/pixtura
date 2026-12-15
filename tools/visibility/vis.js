// Visibility census: which trees submitted to the GPU are actually visible (either eye), and what hides the rest.
// Per-tree draws (instancing off) are re-drawn against the finished depth buffer inside ANY_SAMPLES_PASSED queries.
process.env.SCENE = 'forest';
const { open } = require('./pf_lib.js'); const fs = require('fs');
const POSES = ['trail', 'dense', 'canopy', 'glade'];
(async () => { const { b, p, logs } = await open(500);
  await p.evaluate(() => {
    const a = window.__app, R = a.R, gl = R.gl; window.__vis = { on: false, occ: 'all', rec: [] };
    let attr12 = 0; const vap = gl.vertexAttribPointer.bind(gl); gl.vertexAttribPointer = (i, ...x) => { if (i === 12) attr12 = x[4] / 32; return vap(i, ...x); };
    const dai = gl.drawArraysInstanced.bind(gl), da = gl.drawArrays.bind(gl);
    let seg = null; const so = R.seg.bind(R); R.seg = (n) => { seg = n; return so(n); };
    const wrap = (f, isInst) => (...x) => { const V = window.__vis;
      if (!V.query) return f(...x);
      const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); f(...x); gl.endQuery(gl.ANY_SAMPLES_PASSED);
      const count = x[2], inst = isInst ? x[3] : 1; V.rec.push({ q, eye: V.eye, seg, inst0: attr12, tris: count / 3 * inst, vis: null }); };
    gl.drawArraysInstanced = wrap(dai, true); gl.drawArrays = wrap(da, false);
    const ds = R.drawScene.bind(R); let eye = 0;
    R.drawScene = (...x) => { const V = window.__vis; if (!V.on) return ds(...x);
      const O = a.S.bfOpt, keep = { ground: O.ground, bark: O.bark, leaves: O.leaves, understory: O.understory };
      // occluder pass: depth (and colour) of the chosen occluder set only
      if (V.occ === 'terrain') Object.assign(O, { bark: false, leaves: false, understory: false });
      if (V.occ === 'terrain+trunks') Object.assign(O, { leaves: false, understory: false });
      ds(...x); Object.assign(O, keep);
      // query pass: everything, depth test LEQUAL against the occluders, no writes
      gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
      V.query = true; V.eye = eye; ds(...x); V.query = false;
      gl.depthFunc(gl.LESS); gl.depthMask(true); gl.colorMask(true, true, true, true); eye = 1 - eye; };
  });
  const out = {};
  for (const pose of POSES) {
    out[pose] = {};
    for (const occ of ['all', 'terrain+trunks', 'terrain']) {
      await p.evaluate(({ pose, occ }) => { const a = window.__app, R = a.R, P = R.scene.presets[pose];
        Object.assign(a.S, { align: 1, alignSS: 3, wind: 0, profile: true }); a.S.bfOpt.inst = false;
        window.__pf.frame(P); const V = window.__vis; V.rec = []; V.on = true; V.occ = occ; window.__pf.frame(P); V.on = false; a.S.profile = false; a.S.bfOpt.inst = true; }, { pose, occ });
      await new Promise((r) => setTimeout(r, 300));
      const res = await p.evaluate(async () => { const gl = window.__app.R.gl, V = window.__vis, R = window.__app.R;
        for (let k = 0; k < 50; k++) { if (V.rec.every((r) => gl.getQueryParameter(r.q, gl.QUERY_RESULT_AVAILABLE))) break; await new Promise((r) => setTimeout(r, 100)); }
        const inst = R.bfR.inst; const key = (i) => `${inst[i * 8].toFixed(2)},${inst[i * 8 + 2].toFixed(2)}`;
        const trees = new Map(), segs = {};
        for (const r of V.rec) { r.vis = !!gl.getQueryParameter(r.q, gl.QUERY_RESULT); gl.deleteQuery(r.q);
          const S = segs[r.seg] || (segs[r.seg] = { draws: 0, tris: 0, visDraws: 0, visTris: 0 }); S.draws++; S.tris += r.tris; if (r.vis) { S.visDraws++; S.visTris += r.tris; }
          if (r.seg === 'bark' || r.seg === 'leaves') { const t = trees.get(key(r.inst0)) || { tris: 0, vis: [false, false], leafTris: 0, leafVis: [false, false] }; t.tris += r.tris; if (r.vis) t.vis[r.eye] = true; if (r.seg === 'leaves') { t.leafTris += r.tris; if (r.vis) t.leafVis[r.eye] = true; } trees.set(key(r.inst0), t); } }
        let n = 0, hidden = 0, hidTris = 0, tot = 0, oneEye = 0, leafHidTris = 0, leafTot = 0;
        for (const t of trees.values()) { n++; tot += t.tris; leafTot += t.leafTris; const v = t.vis[0] || t.vis[1]; if (!v) { hidden++; hidTris += t.tris; } else if (t.vis[0] !== t.vis[1]) oneEye++; if (!(t.leafVis[0] || t.leafVis[1])) leafHidTris += t.leafTris; }
        return { treesDrawn: n, treesHidden: hidden, treesOneEyeOnly: oneEye, treeTris: Math.round(tot), hiddenTreeTris: Math.round(hidTris), leafTris: Math.round(leafTot), hiddenLeafTris: Math.round(leafHidTris), segs, total: R.bfStats.total, inFrustum: R.bfStats.visible }; });
      out[pose][occ] = res;
      console.log(pose, occ, JSON.stringify(res));
    }
  }
  fs.writeFileSync('prof/vis.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length, logs.slice(0, 3)); await b.close(); })();
