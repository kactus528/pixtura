const { open } = require('./pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, P = R.scene.presets.dense, base = { ...S.bfOpt };
    const ext = gl.getExtension('OVR_multiview2'); if (!ext) return { mv: 'no OVR_multiview2' };
    S.bfOpt = { ...base, cellShade: true, cellStop: 1 }; window.__pf.frame(P);
    const T = R.targets, w = T.w, h = T.h, A = new Uint32Array(w * h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.cell.vfb); gl.readPixels(0, 0, w, h, gl.RED_INTEGER, gl.UNSIGNED_INT, A);
    S.bfOpt = { ...base, cellShade: true, cellStop: 1, cellMV: true }; window.__pf.frame(P);
    const ok = R.cellMVOk, M = R.mvT; const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    let same = 0, n = 0, err = gl.getError();
    for (let L = 0; L < 2; L++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, M.id, 0, L); const B = new Uint32Array(M.w * M.h);
      gl.readPixels(0, 0, M.w, M.h, gl.RED_INTEGER, gl.UNSIGNED_INT, B);
      for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) { n++; if (B[y * M.w + x] === A[y * w + x + L * M.w]) same++; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); S.bfOpt = base;
    return { ok, eyeW: M.w, w, samePct: +(100 * same / n).toFixed(3), err, err2: gl.getError() };
  });
  console.log(JSON.stringify(r)); console.log('logs', logs.slice(0, 5)); await b.close();
})();
