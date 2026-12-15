// end to end: the page fetches assets/vis/forest-<sig>.bin itself; then reference vs safe vs aggressive tiers at the study
// spots and at random places and headings across the whole map (pixels changed, triangles, trees drawn, relative time)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/vis', NR = +(process.env.NR || 9);
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async (NR) => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets, H = R.scene.height;
    const base = { ...S.bfOpt, imp: false };
    S.bfOpt = { ...base, vis: true }; PF.frame(PR.trail);
    for (let i = 0; i < 100 && R.visStatus === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    const status = R.visStatus, stats = R.vis && R.vis.stats;
    if (!R.vis) return { status };
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const run = (P, o) => { S.bfOpt = { ...base, ...o }; R.vis.cur = -1; PF.frame(P); PF.frame(P); const m = []; for (let i = 0; i < 2; i++) m.push(PF.frame(P).ms); return { ms: Math.round(Math.min(...m)), tris: Math.round(R.tris / 1000), px: grab(), st: R.bfStats }; };
    const dif = (A, B) => { let d = 0; for (let i = 0; i < A.px.length; i += 4) if (A.px[i] !== B.px[i] || A.px[i + 1] !== B.px[i + 1] || A.px[i + 2] !== B.px[i + 2]) d++; return +(100 * d / (A.px.length / 4)).toFixed(2); };
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const poses = [['trail', PR.trail], ['dense', PR.dense], ['glade', PR.glade]];
    for (let k = 0; k < NR; k++) { const x = (rnd() * 2 - 1) * 40, z = (rnd() * 2 - 1) * 40; poses.push([`rand${k}`, { pos: [x, H(x, z) + 1.7, z], yaw: rnd() * 6.283, pitch: (rnd() - 0.5) * 0.4 }]); }
    const out = [];
    for (const [nm, P] of poses) { const A = run(P, {}), Sf = run(P, { vis: true }), Ag = run(P, { vis: true, visAgg: true });
      out.push({ nm, pos: P.pos.map((c) => +c.toFixed(1)), ms: [A.ms, Sf.ms, Ag.ms], tris: [A.tris, Sf.tris, Ag.tris], drawn: [A.st.visible, Sf.st.visible, Ag.st.visible], listed: Sf.st.vis ? Sf.st.vis.listed : null, diff: [dif(A, Sf), dif(A, Ag)] }); }
    S.bfOpt = base; return { status, stats, out };
  }, NR);
  fs.writeFileSync(`${OUT}/e2e.json`, JSON.stringify(res, null, 1));
  console.log('table', res.status, JSON.stringify(res.stats));
  for (const r of res.out || []) console.log(`${r.nm.padEnd(6)} ms ${r.ms.join('/')} tris ${r.tris.join('/')}k drawn ${r.drawn.join('/')} listed ${r.listed} diff safe ${r.diff[0]}% aggr ${r.diff[1]}%`);
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
