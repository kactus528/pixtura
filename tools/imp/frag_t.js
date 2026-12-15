// geometry and fragment costs separately (counts, not SwiftShader time): triangles drawn, fragments rasterised and fragments
// that survive (per category: ground, bark, leaves incl. sprites, understory), for the six Impostor-check settings; and the
// SwiftShader time at 270 and at 90 rows (same geometry, a ninth of the pixels)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/imp';
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async () => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets;
    Object.defineProperty(S, 'time', { get: () => 0, set() {}, configurable: true });
    const base = { ...S.bfOpt, imp: false };
    S.bfOpt = { ...base, vis: true, vimp: true }; PF.frame(PR.trail);
    for (let i = 0; i < 100 && R.visStatus === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    for (let k = 0; k < 40 && !R.vimpReady; k++) PF.frame(PR.trail);
    const FX = { fullClear: true, idxCards: true, idxBark: true, spec: true };
    const SET = [['ref', {}], ['vis', { vis: true }], ['visAgg', { vis: true, visAgg: true }], ['impC', { vis: true, vimp: true }], ['impA', { vis: true, visAgg: true, vimp: true, vimpAgg: true }], ['allImp', { ...FX, vis: true, visAgg: true, vimp: true, vimpAgg: true }]];
    const ms = (P) => { const m = []; for (let i = 0; i < 3; i++) m.push(PF.frame(P).ms); m.sort((x, y) => x - y); return Math.round(m[1]); };
    const out = {};
    for (const nm of ['trail', 'dense', 'glade']) { const P = PR[nm]; out[nm] = {};
      for (const [k, o] of SET) {
        S.bfOpt = { ...base, ...o }; R.bfLevelPrev = null; if (R.vis) R.vis.cur = -1; PF.frame(P); PF.frame(P);
        const tris = Math.round(R.tris / 1000), t270 = ms(P), st = R.bfStats;
        const f = R.bfCountFragments(PF.eyes(P).map((e) => e), S);
        S.artRows = 90; S.lodRows = 270; S.rtRows = 90; PF.frame(P); PF.frame(P); const t90 = ms(P); const tris90 = Math.round(R.tris / 1000);
        S.artRows = 270; S.lodRows = 0; S.rtRows = 0;
        out[nm][k] = { tris, tris90, t270, t90, drawn: st.visible, sprites: st.vimp ? st.vimp.n : 0, raster: f.raster, out: f.out };
      } }
    S.bfOpt = base; return out;
  });
  fs.writeFileSync(`${OUT}/frag.json`, JSON.stringify(res, null, 1));
  const k1 = (x) => (x / 1e6).toFixed(2) + 'M';
  for (const [nm, r] of Object.entries(res)) for (const [k, x] of Object.entries(r)) console.log(nm.padEnd(6), k.padEnd(7), `tris ${x.tris}k (${x.tris90}k@90) t270 ${x.t270} t90 ${x.t90} sprites ${x.sprites} raster bark ${k1(x.raster.bark)} leaves ${k1(x.raster.leaves)} out bark ${k1(x.out.bark)} leaves ${k1(x.out.leaves)} ug ${k1(x.raster.understory)}`);
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
