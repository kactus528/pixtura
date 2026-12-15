// image-identical fixes: each must render the reference's exact pixels (SwiftShader, Quest-sized stereo) at the study spots;
// also counts (triangles, draws) and a relative SwiftShader time (not Quest ms)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/fixes';
const CFG = JSON.parse(process.env.CFG || '{"fullClear":{"fullClear":true},"idxCards":{"idxCards":true},"idxBark":{"idxBark":true},"spec":{"spec":true},"all":{"fullClear":true,"idxCards":true,"idxBark":true,"spec":true}}');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async (CFG) => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets, base = { ...S.bfOpt }, out = {};
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const run = (o, v) => { S.bfOpt = { ...base, sky: true, interior: true, imp: false, mvDirect: false, earlyCut: false, ...o }; S.lodRows = 0; S.rtRows = 0; S.profile = false; S.artRows = 270; S.alignSS = 3;
      const P = PR[v]; PF.frame(P); PF.frame(P); const m = []; for (let i = 0; i < 3; i++) m.push(PF.frame(P).ms); m.sort((x, y) => x - y);
      return { ms: Math.round(m[1]), tris: Math.round(R.tris / 1000), dc: R.dc, px: grab() }; };
    for (const v of ['trail', 'dense', 'glade']) {
      const ref = run({}, v); out[v] = { ref: { ms: ref.ms, tris: ref.tris, dc: ref.dc } };
      for (const [k, o] of Object.entries(CFG)) {
        const r = run(o, v); let diff = 0, maxd = 0;
        for (let i = 0; i < ref.px.length; i += 4) { const d = Math.abs(ref.px[i] - r.px[i]) + Math.abs(ref.px[i + 1] - r.px[i + 1]) + Math.abs(ref.px[i + 2] - r.px[i + 2]); if (d) { diff++; maxd = Math.max(maxd, d); } }
        out[v][k] = { ms: r.ms, tris: r.tris, dc: r.dc, diffPx: diff, maxd };
      }
    }
    S.bfOpt = base; const bI = R.bfR && R.bfR.barkI;
    return { out, barkI: bI ? { verts: bI.verts, unique: bI.unique, ms: Math.round(bI.ms) } : null };
  }, CFG);
  fs.writeFileSync(`${OUT}/fx_sw.json`, JSON.stringify(res, null, 1));
  for (const [v, r] of Object.entries(res.out)) for (const [k, x] of Object.entries(r)) console.log(v.padEnd(6), k.padEnd(10), `${x.ms}ms ${x.tris}k ${x.dc}dc`, x.diffPx != null ? `diff ${x.diffPx}px max ${x.maxd}` : '');
  console.log('barkI', JSON.stringify(res.barkI));
  console.log('logs', logs.slice(0, 8)); await b.close();
})();
