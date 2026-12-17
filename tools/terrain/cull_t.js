// Terrain chunk culling: per preset, culling off vs on must give pixel-identical stereo frames; reports triangles, chunks, ranges, ms.
// (Each side is rendered twice first: frame-history state otherwise differs between the two orders.)
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  const md = await p.evaluate(() => !!window.__app.R.gl.getExtension('WEBGL_multi_draw'));
  console.log('WEBGL_multi_draw', md);
  const keys = await p.evaluate(() => Object.keys(window.__app.scene().presets));
  let bad = 0;
  for (const k of keys) {
    const r = await p.evaluate((k) => { const a = window.__app, gl = a.R.gl, P0 = a.scene().presets[k], P = { ...P0, pitch: -P0.pitch }, W = 2 * 1440, H = 1584;
      const run = (on) => { a.S.terrainCull = on; window.__pf.frame(P); window.__pf.frame(P); const ms = []; for (let i = 0; i < 3; i++) ms.push(window.__pf.frame(P).ms); ms.sort((x, y) => x - y);
        gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const d = a.R.drawRanges; return { px, ms: Math.round(ms[1]), tris: Math.round(a.R.tris), dc: a.R.dc, ch: d ? `${d.chunks}/${d.of} chunks in ${d.n} ranges` : 'all' }; };
      const A = run(false), B = run(true); let n = 0; for (let i = 0; i < A.px.length; i++) if (A.px[i] !== B.px[i]) n++;
      return { off: { ms: A.ms, tris: A.tris, dc: A.dc }, on: { ms: B.ms, tris: B.tris, dc: B.dc, ch: B.ch }, diffBytes: n }; }, k);
    if (r.diffBytes) bad++;
    console.log(k.padEnd(8), `tris ${r.off.tris} -> ${r.on.tris} (${Math.round(100 - r.on.tris / r.off.tris * 100)}% fewer), ${r.on.ch}, draws ${r.off.dc} -> ${r.on.dc}, ms ${r.off.ms} -> ${r.on.ms}, ${r.diffBytes ? 'DIFFERENT ' + r.diffBytes : 'pixel-identical'}`);
  }
  console.log(bad ? 'FAIL' : 'PASS', 'errors', JSON.stringify(logs)); await b.close();
})();
