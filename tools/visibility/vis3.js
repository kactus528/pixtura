// Oracle upper bound: time frames that skip every draw found hidden (same pose, same draw order), per occluder set.
process.env.SCENE = 'forest';
const { open } = require('./pf_lib.js'); const fs = require('fs');
(async () => { const { b, p, logs } = await open(500);
  await p.evaluate(() => {
    const a = window.__app, R = a.R, gl = R.gl; const V = window.__vis = { mode: 0, rec: [], skip: null, ord: 0 };
    let seg = null; const so = R.seg.bind(R); R.seg = (n) => { seg = n; return so(n); };
    const dai = gl.drawArraysInstanced.bind(gl), da = gl.drawArrays.bind(gl);
    const wrap = (f) => (...x) => { const o = V.ord++;
      if (V.skip && V.skip.has(o)) return;
      if (!V.query) return f(...x);
      const q = gl.createQuery(); gl.beginQuery(gl.ANY_SAMPLES_PASSED, q); f(...x); gl.endQuery(gl.ANY_SAMPLES_PASSED); V.rec.push({ q, o, seg }); };
    gl.drawArraysInstanced = wrap(dai); gl.drawArrays = wrap(da);
    const ds = R.drawScene.bind(R);
    R.drawScene = (...x) => { if (V.mode !== 2) return ds(...x);
      const O = a.S.bfOpt, keep = { bark: O.bark, leaves: O.leaves, understory: O.understory };
      const o0 = V.ord; // the query pass must replay the same ordinals as a normal frame
      if (V.occ === 'terrain') Object.assign(O, { bark: false, leaves: false, understory: false });
      if (V.occ === 'terrain+trunks') Object.assign(O, { leaves: false, understory: false });
      const sk = V.skip; V.skip = new Set([...Array(1e5).keys()]); ds(...x); V.skip = sk; Object.assign(O, keep); // occluders drawn without consuming ordinals
      V.ord = o0; gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
      // draw occluders for real (ordinals don't matter here)
      V.query = false; gl.depthFunc(gl.LESS); gl.depthMask(true); gl.colorMask(true, true, true, true);
      if (V.occ === 'terrain') Object.assign(O, { bark: false, leaves: false, understory: false });
      if (V.occ === 'terrain+trunks') Object.assign(O, { leaves: false, understory: false });
      const s2 = V.skip; V.skip = null; const oo = V.ord; ds(...x); V.ord = oo; V.skip = s2; Object.assign(O, keep);
      gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
      V.query = true; ds(...x); V.query = false; gl.depthFunc(gl.LESS); gl.depthMask(true); gl.colorMask(true, true, true, true); };
  });
  const out = {};
  for (const pose of ['trail', 'dense', 'canopy', 'glade']) { out[pose] = {};
    for (const inst of [true, false]) for (const occ of ['all', 'terrain+trunks', 'terrain']) {
      if (inst && occ !== 'all') continue;
      await p.evaluate(({ pose, occ, inst }) => { const a = window.__app, P = a.R.scene.presets[pose], V = window.__vis;
        Object.assign(a.S, { align: 1, alignSS: 3, wind: 0, profile: false }); a.S.bfOpt.inst = inst; V.skip = null;
        V.ord = 0; window.__pf.frame(P); V.rec = []; V.mode = 2; V.occ = occ; V.ord = 0; window.__pf.frame(P); V.mode = 0; }, { pose, occ, inst });
      await new Promise((r) => setTimeout(r, 300));
      const r = await p.evaluate(async ({ pose }) => { const a = window.__app, gl = a.R.gl, V = window.__vis, P = a.R.scene.presets[pose];
        for (let k = 0; k < 50; k++) { if (V.rec.every((r) => gl.getQueryParameter(r.q, gl.QUERY_RESULT_AVAILABLE))) break; await new Promise((r) => setTimeout(r, 100)); }
        const hid = new Set(); for (const r of V.rec) { if (!gl.getQueryParameter(r.q, gl.QUERY_RESULT) && (r.seg === 'bark' || r.seg === 'leaves' || r.seg === 'understory')) hid.add(r.o); gl.deleteQuery(r.q); }
        const time = (skip) => { V.skip = skip; const t = []; for (let i = 0; i < 5; i++) { V.ord = 0; t.push(window.__pf.frame(P).ms); } V.skip = null; t.sort((x, y) => x - y); return t[2]; };
        const base1 = time(null), cull = time(hid), base2 = time(null);
        // image check
        return { draws: V.rec.length, hidden: hid.size, base: Math.round((base1 + base2) / 2), culled: Math.round(cull), gain: +(1 - cull / ((base1 + base2) / 2)).toFixed(3) }; }, { pose });
      out[pose][`${inst ? 'inst' : 'pertree'}/${occ}`] = r; console.log(pose, inst ? 'inst' : 'pertree', occ, JSON.stringify(r));
    }
    await p.evaluate(() => { window.__app.S.bfOpt.inst = true; });
  }
  fs.writeFileSync('prof/vis3.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length, logs.slice(0, 3)); await b.close(); })();
