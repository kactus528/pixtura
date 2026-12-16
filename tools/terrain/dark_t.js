// Black-ground diagnosis: render one preset under several settings and report the share of near-black pixels.
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/terrain';
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  const view = process.env.VIEW || 'start';
  const cases = JSON.parse(process.env.CASES || '[["deferred",{}],["forward",{}]]');
  for (const [arch, extra] of cases) {
    const r = await p.evaluate(([view, arch, extra]) => { const a = window.__app; a.S.arch = arch; Object.assign(a.S, extra); const P0 = a.scene().presets[view], P = { ...P0, pitch: -P0.pitch };
      window.__pf.frame(P); window.__pf.frame(P); const url = window.__pf.png(0.9);
      const gl = a.R.gl; return { url }; }, [view, arch, extra]);
    const tag = `${view}_${arch}_${Object.entries(extra).map(e => e.join('')).join('_')}`;
    fs.writeFileSync(`${OUT}/dark_${tag}.jpg`, Buffer.from(r.url.split(',')[1], 'base64'));
    console.log(tag);
  }
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
