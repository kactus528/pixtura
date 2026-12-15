// full phase 1 bake for the Forest Walk at population 500: every 2 m over +-44 m, six 256 px faces per sample;
// writes assets/vis/forest-<signature>.txt (base64 of the binary table) (the page fetches it when baked visibility is switched on)
process.env.SCENE = 'forest'; process.env.EW = '720'; process.env.EH = '792';
const fs = require('fs'), path = require('path');
const { open } = require('../cell/pf_lib_r.js');
const DST = path.join(__dirname, '../../assets/vis');
(async () => {
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { window.__app.R.visBakeState = null; });
  let st;
  for (;;) {
    st = await p.evaluate(() => { const a = window.__app, B = a.R.visBakeStep(a.S, 20000); return { i: B.i, n: B.n * B.n, s: Math.round(B.ms / 1000), done: !!B.done, sig: B.sig }; });
    console.log(`${st.i}/${st.n} samples, ${st.s} s`);
    if (st.done) break;
  }
  const r = await p.evaluate(() => { const R = window.__app.R, u = R.visEncode(R.visBakeState); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return { b64: btoa(s), sig: R.visBakeState.sig, stats: R.vis.stats }; });
  fs.mkdirSync(DST, { recursive: true });
  const f = path.join(DST, `forest-${r.sig}.txt`); fs.writeFileSync(f, r.b64); // base64: the artifact host serves text, not .bin
  console.log('wrote', f, fs.statSync(f).size, 'bytes', JSON.stringify(r.stats)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
