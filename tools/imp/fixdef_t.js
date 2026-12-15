// fixes 1-4 on by default: same pixels as with them off, at the three Forest Walk spots
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets, o = a.S.bfOpt, out = {};
    out.defaults = [o.fullClear, o.idxCards, o.idxBark, o.spec];
    const shot = () => { const h = []; for (const k of ['trail', 'dense', 'glade']) { a.S.time = 0; window.__pf.frame(PR[k]); const d = window.__pf.png(1); let x = 0; for (let i = 0; i < d.length; i++) x = (x * 31 + d.charCodeAt(i)) | 0; h.push(x); } return h; };
    shot(); out.on = shot(); Object.assign(o, { fullClear: false, idxCards: false, idxBark: false, spec: false }); shot(); out.off = shot(); return out; });
  console.log(JSON.stringify(r), 'identical:', JSON.stringify(r.on) === JSON.stringify(r.off), 'errors', logs);
  await b.close();
})();
