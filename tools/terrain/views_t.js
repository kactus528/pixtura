// Terrain Lab: load, render each preset (Quest-like stereo through R.render), save left-eye stills, report build stats.
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/terrain';
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  const info = await p.evaluate(() => { const a = window.__app, T = a.scene().terrain; a.S.arch = 'deferred'; a.S.align = 0; a.S.alignSS = 1; return { build: T.build, tris: Math.round(T.tris), presets: Object.keys(a.scene().presets), stats: a.tl().state && a.R.count }; });
  console.log('build', JSON.stringify(info));
  for (const k of (process.env.VIEWS || 'start,arch,mouth,chamber,tunnel,over').split(',')) {
    const r = await p.evaluate((k) => { const a = window.__app, P0 = a.scene().presets[k], P = { ...P0, pitch: -P0.pitch }; window.__pf.frame(P); const f = window.__pf.frame(P); return { ms: +f.ms.toFixed(0), tris: Math.round(a.R.tris), dc: a.R.dc, png: window.__pf.png(0.9) }; }, k);
    fs.writeFileSync(`${OUT}/view_${k}.jpg`, Buffer.from(r.png.split(',')[1], 'base64'));
    console.log(k, r.ms + ' ms (SwiftShader)', r.tris + ' tris', r.dc + ' draws');
  }
  // a stereo pair (both eyes side by side) of the arch
  const sp = await p.evaluate(() => { const a = window.__app, P0 = a.scene().presets.arch; window.__pf.frame({ ...P0, pitch: -0.12 }); const gl = a.R.gl, W = 2880, H = 1584, raw = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const cv = document.createElement('canvas'); cv.width = W / 2; cv.height = H / 2; const cx = cv.getContext('2d'), img = cx.createImageData(W / 2, H / 2);
    for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) { const s = ((H - 1 - y * 2) * W + x * 2) * 4, d = (y * W / 2 + x) * 4; for (let c = 0; c < 3; c++) img.data[d + c] = raw[s + c]; img.data[d + 3] = 255; }
    cx.putImageData(img, 0, 0); return cv.toDataURL('image/jpeg', 0.88); });
  fs.writeFileSync(`${OUT}/stereo_arch.jpg`, Buffer.from(sp.split(',')[1], 'base64'));
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
