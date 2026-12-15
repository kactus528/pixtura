// reference regression: the deciduous Forest Walk (500 trees) rendered from the four presets, raw pixels to a file
process.env.SCENE = 'forest'; process.env.EW = '720'; process.env.EH = '792';
const fs = require('fs'); const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, R = a.R, gl = R.gl, PR = R.scene.presets, out = {};
    for (const k of ['trail', 'dense', 'canopy', 'glade']) { for (let i = 0; i < 4; i++) window.__pf.frame(PR[k]);
      const raw = new Uint8Array(1440 * 792 * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); gl.readPixels(0, 0, 1440, 792, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let s = ''; for (let i = 0; i < raw.length; i += 8192) s += String.fromCharCode(...raw.subarray(i, i + 8192)); out[k] = btoa(s); out[k + 'J'] = window.__pf.png(0.9); }
    return out; });
  fs.writeFileSync(process.env.OUTF, JSON.stringify(r)); console.log('ok', logs.slice(0, 5)); await b.close();
})();
