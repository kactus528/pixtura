// Offline Space Warp EMULATION (not Meta's algorithm, which is not public): the app renders at 36 Hz; the in-between
// 72 Hz frame is predicted by pushing frame B's pixels half a frame along B's motion vectors (forward splat, nearer =
// faster-moving wins, unfilled pixels = disocclusion holes, filled from the left neighbour). Compared with the true render
// at that instant, and with simply repeating frame B. Vectors at half resolution, as a projection layer provides them.
// Also: the colour image with the motion-vector pass on equals the image with it off (the pass must not change the frame).
process.env.SCENE = 'forest';
const fs = require('fs');
const { open, EW, EH } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/sw';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const { b, p, logs } = await open(+(process.env.POP || 500));
  const r = await p.evaluate(({ EW, EH }) => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf;
    gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const MW = EW >> 1, MH = EH >> 1;
    const arr = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, fmt, MW, MH, 2); return t; };
    const mvTex = arr(gl.RGBA16F), depthTex = arr(gl.DEPTH_COMPONENT24), sub = [{ mvTex, depthTex, w: MW, h: MH, layer0: 0 }];
    const rd = gl.createFramebuffer();
    const readMV = (L) => { gl.bindFramebuffer(gl.FRAMEBUFFER, rd); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, mvTex, 0, L); const o = new Float32Array(MW * MH * 4); gl.readPixels(0, 0, MW, MH, gl.RGBA, gl.FLOAT, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return o; };
    const readC = () => { const o = new Uint8Array(2 * EW * EH * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, PF.fb); gl.readPixels(0, 0, 2 * EW, EH, gl.RGBA, gl.UNSIGNED_BYTE, o); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return o; };
    const dt = 1 / 36, base = { ...S.bfOpt };
    const fwd = (P, s) => { const f = [-Math.sin(P.yaw), 0, -Math.cos(P.yaw)]; return { ...P, pos: [P.pos[0] + f[0] * s, P.pos[1], P.pos[2] + f[2] * s] }; };
    const SC = {
      walk: { spot: 'trail', at: (P, t) => fwd(P, 1.4 * t), wind: 0 },          // 1.4 m/s
      turn: { spot: 'dense', at: (P, t) => ({ ...P, yaw: P.yaw + t * Math.PI / 3 }), wind: 0 }, // 60 deg/s
      wind: { spot: 'dense', at: (P) => P, wind: 1 },                              // still head, plants move
      close: { spot: 'dense', at: (P, t) => fwd(P, 0.7 * t), wind: 1 },           // slow walk through foliage with wind
    };
    const res = {};
    // the frame with the motion-vector pass on is the frame with it off
    { const P = R.scene.presets.dense; S.swSub = null; PF.frame(P); const A = readC(); S.swSub = sub; PF.frame(P); const B = readC(); let d = 0; for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) d++; res.colourUnchangedBytesDiff = d; S.swSub = null; }
    const pick = {};
    for (const [name, sc] of Object.entries(SC)) {
      S.bfOpt = { ...base }; S.wind = sc.wind; R.swPrev = null; R.swTimePrev = undefined;
      const P0 = R.scene.presets[sc.spot], T0 = 30;
      S.swSub = sub; S.time = T0; PF.frame(sc.at(P0, 0));          // A (previous)
      S.time = T0 + dt; PF.frame(sc.at(P0, dt)); const B = readC(); const M = [readMV(0), readMV(1)]; S.swSub = null;
      S.time = T0 + 1.5 * dt; PF.frame(sc.at(P0, 1.5 * dt)); const T = readC(); // truth at the in-between display time
      const W2 = 2 * EW, pred = new Uint8Array(B.length), filled = new Uint8Array(W2 * EH), mag = new Float32Array(W2 * EH).fill(-1);
      for (let L = 0; L < 2; L++) {
        const mv = M[L];
        for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
          const mi = ((y >> 1) * MW + (x >> 1)) * 4, mx = mv[mi], my = mv[mi + 1], m = Math.hypot(mx, my);
          const dx = Math.round(x + 0.5 * mx * EW / 2), dy = Math.round(y + 0.5 * my * EH / 2);
          if (dx < 0 || dy < 0 || dx >= EW || dy >= EH) continue;
          const di = dy * W2 + dx + L * EW; if (m < mag[di]) continue;
          mag[di] = m; filled[di] = 1; const s = (y * W2 + x + L * EW) * 4; pred[di * 4] = B[s]; pred[di * 4 + 1] = B[s + 1]; pred[di * 4 + 2] = B[s + 2]; pred[di * 4 + 3] = 255;
        }
      }
      let holes = 0; for (let y = 0; y < EH; y++) for (let x = 0; x < W2; x++) { const i = y * W2 + x; if (!filled[i]) { holes++; const j = (x % EW) ? i - 1 : i + 1; for (let k = 0; k < 3; k++) pred[i * 4 + k] = pred[j * 4 + k]; } }
      const cmp = (X) => { const e = [0, 0]; for (let i = 0; i < W2 * EH; i++) { const L = (i % W2) >= EW ? 1 : 0; let m = 0; for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(X[i * 4 + k] - T[i * 4 + k])); if (m > 24) e[L]++; } return e.map((v) => +(100 * v / (EW * EH)).toFixed(2)); };
      // grid stability: share of the truth's art-cell edges (colour steps between neighbours) found at the same place in the prediction
      const edges = (X) => { const E = new Uint8Array(W2 * EH); for (let y = 0; y < EH; y++) for (let x = 1; x < W2; x++) { const i = y * W2 + x; let m = 0; for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(X[i * 4 + k] - X[(i - 1) * 4 + k])); E[i] = m > 24 ? 1 : 0; } return E; };
      const ET = edges(T), agree = (X) => { const EX = edges(X); let n = 0, s = 0; for (let i = 0; i < ET.length; i++) if (ET[i]) { n++; if (EX[i]) s++; } return +(100 * s / n).toFixed(1); };
      res[name] = { spot: sc.spot, aswWrongPctLR: cmp(pred), holdWrongPctLR: cmp(B), holesPct: +(100 * holes / (W2 * EH)).toFixed(2), edgeKeptAsw: agree(pred), edgeKeptHold: agree(B) };
      pick[name] = { B, pred, T };
    }
    S.bfOpt = base; S.wind = 0;
    // crops for the report (left eye, centre region), 3 panels per scenario: truth | emulated Space Warp | repeated frame
    const crop = (X, x0, y0, w, h, z) => { const cv = document.createElement('canvas'); cv.width = w * z; cv.height = h * z; const cx = cv.getContext('2d'), img = cx.createImageData(w * z, h * z), W2 = 2 * EW;
      for (let y = 0; y < h * z; y++) for (let x = 0; x < w * z; x++) { const sx = x0 + Math.floor(x / z), sy = EH - 1 - (y0 + Math.floor(y / z)), s = (sy * W2 + sx) * 4, d = (y * w * z + x) * 4; img.data[d] = X[s]; img.data[d + 1] = X[s + 1]; img.data[d + 2] = X[s + 2]; img.data[d + 3] = 255; }
      cx.putImageData(img, 0, 0); return cv; };
    const imgs = {};
    for (const [n, q] of Object.entries(pick)) {
      const w = 360, h = 300, x0 = (EW >> 1) - w / 2 - 120, y0 = (EH >> 1) - h / 2 + 120, z = 1;
      const cv = document.createElement('canvas'); cv.width = 3 * w + 16; cv.height = h; const cx = cv.getContext('2d'); cx.fillStyle = '#111'; cx.fillRect(0, 0, cv.width, cv.height);
      [q.T, q.pred, q.B].forEach((X, i) => cx.drawImage(crop(X, x0, y0, w, h, z), i * (w + 8), 0));
      imgs[n] = cv.toDataURL('image/png');
    }
    return { res, imgs };
  }, { EW, EH });
  for (const [n, u] of Object.entries(r.imgs)) fs.writeFileSync(`${OUT}/asw_${n}.png`, Buffer.from(u.split(',')[1], 'base64'));
  console.log(JSON.stringify(r.res, null, 1)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
