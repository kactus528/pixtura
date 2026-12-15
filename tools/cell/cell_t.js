// per-art-cell shading: compare against the reference at the presets; shaded fraction; pointer failures
const { open, measure } = require('./pf_lib_r.js');
const fs = require('fs');
(async () => {
  const { b, p, logs } = await open(+(process.env.POP || 500));
  const poses = (process.env.POSES || 'trail,dense,glade').split(',');
  const out = {};
  for (const pose of poses) {
    const r = await p.evaluate((pose) => {
      const a = window.__app, S = a.S, R = a.R, gl = R.gl, P = R.scene.presets[pose];
      const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { w, h, px }; };
      const base = { ...S.bfOpt };
      S.bfOpt = { ...base, cellShade: false }; window.__pf.frame(P); window.__pf.frame(P); const A = grab(); const jA = window.__pf.png();
      S.bfOpt = { ...base, cellShade: true }; window.__pf.frame(P); window.__pf.frame(P); const B = grab(); const jB = window.__pf.png();
      S.bfOpt = { ...base, cellShade: true, cellDbg: true }; window.__pf.frame(P); const D = grab(); const jD = window.__pf.png();
      S.bfOpt = base;
      let diff = 0, big = 0, mag = 0, own = 0, cop = 0, n = A.w * A.h;
      for (let i = 0; i < n; i++) {
        const o = i * 4, d = Math.abs(A.px[o] - B.px[o]) + Math.abs(A.px[o + 1] - B.px[o + 1]) + Math.abs(A.px[o + 2] - B.px[o + 2]);
        if (d > 0) diff++; if (d > 48) big++;
        if (B.px[o] === 255 && B.px[o + 1] === 0 && B.px[o + 2] === 255) mag++;
        const r = D.px[o], g = D.px[o + 1]; if (r > 200 && g < 120) own++; else if (g > 160 && r < 100) cop++;
      }
      const cv = document.createElement('canvas'); cv.width = A.w / 2; cv.height = A.h; const cx = cv.getContext('2d'), im = cx.createImageData(A.w / 2, A.h);
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w / 2; x++) { const o = ((A.h - 1 - y) * A.w + x) * 4, d = (y * A.w / 2 + x) * 4;
        const dd = Math.abs(A.px[o] - B.px[o]) + Math.abs(A.px[o + 1] - B.px[o + 1]) + Math.abs(A.px[o + 2] - B.px[o + 2]);
        const g = (A.px[o] + A.px[o + 1] + A.px[o + 2]) / 6; im.data[d] = dd > 48 ? 255 : dd > 0 ? 255 : g; im.data[d + 1] = dd > 48 ? 0 : dd > 0 ? 200 : g; im.data[d + 2] = dd > 0 ? 0 : g; im.data[d + 3] = 255; }
      cx.putImageData(im, 0, 0); const jX = cv.toDataURL('image/png');
      return { jX, n, diffPct: +(100 * diff / n).toFixed(2), bigPct: +(100 * big / n).toFixed(2), magenta: mag, shadedPct: +(100 * own / (own + cop)).toFixed(1), geomPct: +(100 * (own + cop) / n).toFixed(1), jA, jB, jD };
    }, pose);
    for (const k of ['jA', 'jB', 'jD', 'jX']) { fs.writeFileSync(`cell/${pose}_${k}.jpg`, Buffer.from(r[k].split(',')[1], 'base64')); delete r[k]; }
    out[pose] = r; console.log(pose, JSON.stringify(r));
  }
  if (process.env.TIME) for (const pose of poses) {
    const ref = await measure(p, pose, { bfOpt: { ...(await p.evaluate(() => window.__app.S.bfOpt)), cellShade: false } }, 3);
    const cel = await measure(p, pose, { bfOpt: { ...(await p.evaluate(() => window.__app.S.bfOpt)), cellShade: true } }, 3);
    console.log('time', pose, 'ref', ref.ms, JSON.stringify(ref.seg), 'cell', cel.ms, JSON.stringify(cel.seg));
  }
  console.log('logs', logs.slice(0, 5));
  await b.close();
})();
