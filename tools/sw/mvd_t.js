// Multiview for the whole direct path: the image must match the per-eye loop. Also a profiled frame (segment names).
process.env.SCENE = 'forest';
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(+(process.env.POP || 500));
  const r = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, base = { ...S.bfOpt }, out = {};
    const read = () => { const T = R.targets, o = new Uint8Array(T.w * T.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.readPixels(0, 0, T.w, T.h, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return o; };
    for (const spot of ['trail', 'dense', 'glade']) {
      const P = R.scene.presets[spot]; S.wind = 1; S.time = 12;
      S.bfOpt = { ...base }; PF.frame(P); const A = read();
      S.bfOpt = { ...base, mvDirect: true }; PF.frame(P); const B = read();
      let d = 0, n = A.length / 4; for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) d++;
      out[spot] = { mvOk: R.mvDirectOk, why: R.mvDirectWhy, diffPct: +(100 * d / n).toFixed(4) };
    }
    S.profile = true; S.bfOpt = { ...base, mvDirect: true }; const f = PF.frame(R.scene.presets.dense); out.segMv = Object.fromEntries(Object.entries(f.info.segMs).map(([k, v]) => [k, +v.toFixed(0)]));
    S.bfOpt = { ...base }; const g = PF.frame(R.scene.presets.dense); out.segCur = Object.fromEntries(Object.entries(g.info.segMs).map(([k, v]) => [k, +v.toFixed(0)]));
    S.profile = false; S.bfOpt = base; out.glErr = gl.getError();
    return out;
  });
  console.log(JSON.stringify(r, null, 1)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
