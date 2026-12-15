// old tests untouched: frame hashes of the Fix-check and Visibility-check settings (and the classic distance impostors)
// at the three spots; run once with ROOT = the build before the impostor experiment, once with the current build, compare
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async () => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets;
    Object.defineProperty(S, 'time', { get: () => 0, set() {}, configurable: true }); // frozen clock: frames comparable across runs
    R.bfK = null; for (let i = 0; i < 400; i++) { const f = PF.frame(PR.trail); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; } // rebake (sky included) on the frozen clock
    const base = { ...S.bfOpt, imp: false };
    S.bfOpt = { ...base, vis: true }; PF.frame(PR.trail);
    for (let i = 0; i < 100 && R.visStatus === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    const hash = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let x = 2166136261; const u = new Uint32Array(px.buffer); for (let i = 0; i < u.length; i++) { x ^= u[i]; x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
    const FX = { fullClear: true, idxCards: true, idxBark: true, spec: true };
    const SET = { ref: {}, clear: { fullClear: true }, idxC: { idxCards: true }, idxB: { idxBark: true }, spec: { spec: true }, all: FX, vis: { vis: true }, visFix: { ...FX, vis: true }, visAgg: { ...FX, vis: true, visAgg: true }, classicImp: { imp: true }, tiny: 'T' };
    const out = {};
    for (const nm of ['trail', 'dense', 'glade']) for (const [k, o] of Object.entries(SET)) {
      if (o === 'T') { S.bfOpt = { ...base, ...FX }; S.artRows = 90; S.lodRows = 270; S.rtRows = 90; } else S.bfOpt = { ...base, ...o };
      if (R.vis) R.vis.cur = -1; R.bfLevelPrev = null; R.bfImpDirs = null; // no history: LOD hysteresis from earlier frames (the page's own loop too) would make runs differ
      PF.frame(PR[nm]); PF.frame(PR[nm]); out[nm + '.' + k] = hash();
      if (nm === 'glade' && k === 'ref') out.png = PF.png(0.99);
      S.artRows = 270; S.lodRows = 0; S.rtRows = 0;
    }
    return out;
  });
  fs.writeFileSync(process.argv[2] + '.jpg', Buffer.from(res.png.split(',')[1], 'base64')); delete res.png; fs.writeFileSync(process.argv[2], JSON.stringify(res, null, 1)); console.log(Object.keys(res).length, 'hashes', 'logs', logs.slice(0, 4)); await b.close();
})();
