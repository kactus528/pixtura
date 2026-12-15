// quick look: a biome from the four Forest Walk viewpoints plus a raised view (left eye, SwiftShader)
const BIOME = process.env.BIOME || 'dense';
process.env.SCENE = 'biome&biome=' + BIOME;
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/conifer';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const { b, p, logs } = await open(+process.env.POP || 100000);
  await p.evaluate(({ bj, lod }) => { window.__BJ = bj; window.__LOD = lod; }, { bj: process.env.BJ ? JSON.parse(process.env.BJ) : null, lod: +(process.env.LOD || 1) });
  const r = await p.evaluate((views) => {
    const a = window.__app; if (window.__BJ) { a.S.biome = window.__BJ; a.switchScene('biome'); } a.S.bfOpt = { ...a.S.bfOpt, coniferLod: window.__LOD || 1 };
    for (let i = 0; i < 600; i++) { const f = window.__pf.frame(a.R.scene.presets.trail); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; }
    const R = a.R, PR = R.scene.presets, H = a.scene().bf.H, PF = window.__pf, out = {};
    const extra = { high: { pos: [30, H(30, 30) + 14, 30], yaw: Math.PI * 1.25, pitch: 0.3 }, edge: { pos: [0, H(0, 24) + 1.7, 24], yaw: Math.PI, pitch: -0.12 }, meadow: { pos: [0, H(0, 9) + 1.7, 9], yaw: 0, pitch: 0.04 } };
    const T = a.scene().bf.trees, logs = T.filter((t) => t.log);
    logs.slice(0, 2).forEach((t, i) => { const yw = 0.7 + i * 2.1, d = 3.2; const x = t.pos[0] + Math.sin(yw) * d, z = t.pos[2] + Math.cos(yw) * d; extra['log' + i] = { pos: [x, H(x, z) + 1.6, z], yaw: yw, pitch: 0.5 }; });
    { const x = 6, z = -20; extra.floor = { pos: [x, H(x, z) + 1.6, z], yaw: 0.9, pitch: 0.6 }; }
    for (const k of views) { const P = PR[k] || extra[k]; if (!P) continue; for (let i = 0; i < 4; i++) PF.frame(P); out[k] = PF.png(0.85); }
    const bf = a.scene().bf;
    return { out, err: R.gl.getError(), info: { trees: bf.trees.length, pop: bf.population, protos: bf.protos.length, atlasH: bf.atlas.h } };
  }, (process.env.VIEWS || 'trail,dense,canopy,glade,high,edge').split(','));
  for (const [k, u] of Object.entries(r.out)) fs.writeFileSync(`${OUT}/${process.env.TAG || BIOME}_${k}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
  console.log(JSON.stringify({ err: r.err, info: r.info })); console.log('logs', logs.slice(0, 8)); await b.close();
})();
