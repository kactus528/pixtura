// Space Warp motion vectors in SwiftShader (no WebXR here): fake layer textures (RGBA16F + DEPTH24 arrays, 2 layers),
// then check the vectors against the camera motion. Rotation: every covered pixel (forest and sky) should match the
// reprojection of a far point; wind: with the camera still, only understory plants should move.
process.env.SCENE = 'forest';
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(+(process.env.POP || 500));
  const r = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf;
    if (!gl.getExtension('OVR_multiview2')) return { err: 'no multiview' };
    const fl = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); if (!fl) return { err: 'no float rt' };
    const W = 720, H = 792; // the motion-vector size is smaller than the colour (here half)
    const arr = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, fmt, W, H, 2); return t; };
    const mvTex = arr(gl.RGBA16F), depthTex = arr(gl.DEPTH_COMPONENT24);
    const sub = [{ mvTex, depthTex, w: W, h: H, layer0: 0 }];
    const mul = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
    const tm = (M, v) => [0, 1, 2, 3].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r] * v[3]);
    const rd = gl.createFramebuffer();
    const read = (L) => { gl.bindFramebuffer(gl.FRAMEBUFFER, rd); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, mvTex, 0, L); const o = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return o; };
    const P0 = R.scene.presets.dense, out = {};
    const run = (P, t) => { S.time = t; S.swSub = sub; const f = PF.frame(P); return f; };
    const base = { ...S.bfOpt };
    for (const mode of ['current', 'cell']) {
      S.bfOpt = { ...base, cellShade: mode === 'cell' }; R.swPrev = null; R.swTimePrev = undefined; S.wind = 0;
      // 1) head yaw 1 degree between frames, no wind
      run(P0, 10); const P1 = { ...P0, yaw: P0.yaw + Math.PI / 180 };
      const t0 = performance.now(); const f = run(P1, 10); const ms = performance.now() - t0;
      const ok = R.swOk, why = R.swWhy;
      const ev = PF.eyes(P1), ep = PF.eyes(P0); let n = 0, cov = 0, err = [], sky = 0;
      for (let L = 0; L < 2; L++) {
        const M = read(L), vc = mul(ev[L].proj, ev[L].view), vp = mul(ep[L].proj, ep[L].view);
        // inverse of vc via the renderer's helper on a known view: use world far point = cam + dir
        const inv = (() => { const m = [...vc], o = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1], g = (A, r, c) => A[c * 4 + r];
          for (let c = 0; c < 4; c++) { let pr = c; for (let r = c + 1; r < 4; r++) if (Math.abs(g(m, r, c)) > Math.abs(g(m, pr, c))) pr = r;
            for (let k = 0; k < 4; k++) { [m[k * 4 + c], m[k * 4 + pr]] = [m[k * 4 + pr], m[k * 4 + c]]; [o[k * 4 + c], o[k * 4 + pr]] = [o[k * 4 + pr], o[k * 4 + c]]; }
            const d = g(m, c, c); for (let k = 0; k < 4; k++) { m[k * 4 + c] /= d; o[k * 4 + c] /= d; }
            for (let r = 0; r < 4; r++) if (r !== c) { const f = g(m, r, c); for (let k = 0; k < 4; k++) { m[k * 4 + r] -= f * m[k * 4 + c]; o[k * 4 + r] -= f * o[k * 4 + c]; } } }
          return o; })();
        for (let y = 2; y < H; y += 6) for (let x = 2; x < W; x += 6) {
          const i = (y * W + x) * 4, nx = (x + 0.5) / W * 2 - 1, ny = (y + 0.5) / H * 2 - 1; n++;
          if (M[i] === 0 && M[i + 1] === 0) continue; cov++;
          if (!inv) continue;
          const Wp = tm(inv, [nx, ny, 1, 1]), q = tm(vp, Wp), ex = nx - q[0] / q[3], ey = ny - q[1] / q[3];
          err.push(Math.hypot(M[i] - ex, M[i + 1] - ey) / Math.hypot(ex, ey));
        }
      }
      err.sort((x, y) => x - y);
      out[mode] = { ok, why, ms: +ms.toFixed(1), coveredPct: +(100 * cov / n).toFixed(1), relErrMed: err.length ? +err[err.length >> 1].toFixed(4) : null, relErrP95: err.length ? +err[Math.floor(err.length * 0.95)].toFixed(4) : null, glErr: gl.getError() };
      // 2) still camera, wind on, time step 1/36 s: only plants should move
      S.wind = 1; run(P0, 20); run(P0, 20 + 1 / 36);
      let mov = 0, n2 = 0, mx = 0; for (let L = 0; L < 2; L++) { const M = read(L); for (let i = 0; i < W * H * 4; i += 4) { n2++; const m = Math.hypot(M[i], M[i + 1]); if (m > 1e-5) mov++; if (m > mx) mx = m; } }
      out[mode].windMovingPct = +(100 * mov / n2).toFixed(2); out[mode].windMaxNdc = +mx.toFixed(5);
      S.wind = 0;
    }
    S.swSub = null; S.bfOpt = base;
    return out;
  });
  console.log(JSON.stringify(r, null, 1)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
