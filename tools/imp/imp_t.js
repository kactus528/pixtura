// visibility-driven impostors: bake the eye-level atlas, dump it, then the six Impostor-check settings at the three study
// spots: pixels changed against the reference, triangles, trees drawn as sprites, SwiftShader time (not Quest time)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/imp';
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async () => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets;
    const base = { ...S.bfOpt, imp: false };
    S.bfOpt = { ...base, vis: true, vimp: true }; PF.frame(PR.trail);
    for (let i = 0; i < 100 && R.visStatus === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    let k = 0; const t0 = performance.now(); for (; k < 40 && !R.vimpReady; k++) PF.frame(PR.trail);
    const bake = { frames: k, ms: R.vimpK && Math.round(R.vimpK.ms), wall: Math.round(performance.now() - t0), ready: R.vimpReady, bytes: R.vimpT && R.vimpT.bytes, lay: R.scene.bf.vimp };
    // atlas dump (level 0): colour rows then normal rows
    const T = R.vimpT, L = R.scene.bf.vimp, raw = new Uint8Array(T.w * T.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fbs[0]); gl.readPixels(0, 0, T.w, T.h, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const cv = document.createElement('canvas'); cv.width = T.w; cv.height = T.h; const cx = cv.getContext('2d'), img = cx.createImageData(T.w, T.h);
    for (let y = 0; y < T.h; y++) for (let x = 0; x < T.w; x++) { const s = ((T.h - 1 - y) * T.w + x) * 4, d = (y * T.w + x) * 4; const al = raw[s + 3];
      const bg = ((x >> 3) + (y >> 3)) & 1 ? 200 : 230; for (let c = 0; c < 3; c++) img.data[d + c] = al ? raw[s + c] : bg; img.data[d + 3] = 255; }
    cx.putImageData(img, 0, 0); const atlas = cv.toDataURL('image/png');
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const FX = { fullClear: true, idxCards: true, idxBark: true, spec: true };
    const SET = [['ref', {}], ['vis', { vis: true }], ['visAgg', { vis: true, visAgg: true }], ['impC', { vis: true, vimp: true }], ['impA', { vis: true, visAgg: true, vimp: true, vimpAgg: true }], ['allImp', { ...FX, vis: true, visAgg: true, vimp: true, vimpAgg: true }]];
    const run = (P, o) => { S.bfOpt = { ...base, ...o }; if (R.vis) R.vis.cur = -1; PF.frame(P); PF.frame(P); const m = []; for (let i = 0; i < 3; i++) m.push(PF.frame(P).ms); return { ms: Math.round(Math.min(...m)), tris: Math.round(R.tris / 1000), px: grab(), st: R.bfStats, jpg: PF.png(0.9) }; };
    const dif = (A, B) => { let d = 0; for (let i = 0; i < A.px.length; i += 4) if (A.px[i] !== B.px[i] || A.px[i + 1] !== B.px[i + 1] || A.px[i + 2] !== B.px[i + 2]) d++; return +(100 * d / (A.px.length / 4)).toFixed(2); };
    const out = [], shots = {};
    for (const nm of ['trail', 'dense', 'glade']) { const P = PR[nm], rs = {};
      for (const [k2, o] of SET) rs[k2] = run(P, o);
      for (const [k2] of SET) { const r = rs[k2]; out.push({ nm, k: k2, ms: r.ms, tris: r.tris, drawn: r.st.visible, vimp: r.st.vimp, diff: dif(rs.ref, r) }); }
      shots[nm] = { ref: rs.ref.jpg, vis: rs.vis.jpg, impC: rs.impC.jpg, impA: rs.impA.jpg };
    }
    S.bfOpt = base; return { bake, atlas, out, shots };
  });
  const w = (f, d) => fs.writeFileSync(`${OUT}/${f}`, Buffer.from(d.split(',')[1], 'base64'));
  w('atlas.png', res.atlas); for (const [nm, s] of Object.entries(res.shots)) for (const [k, d] of Object.entries(s)) w(`${nm}_${k}.jpg`, d);
  delete res.atlas; delete res.shots; fs.writeFileSync(`${OUT}/imp.json`, JSON.stringify(res, null, 1));
  console.log('bake', JSON.stringify({ ...res.bake, lay: undefined }), 'atlas', res.bake.lay && [res.bake.lay.w, res.bake.lay.h]);
  for (const r of res.out) console.log(`${r.nm.padEnd(6)} ${r.k.padEnd(7)} ms ${String(r.ms).padStart(5)} tris ${String(r.tris).padStart(5)}k drawn ${r.drawn} diff ${r.diff}% ${r.vimp ? JSON.stringify(r.vimp) : ''}`);
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
