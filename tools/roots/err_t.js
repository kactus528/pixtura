process.env.SCENE = 'forest';
const { open } = require('../cell/pf_lib_r.js');
(async () => { const { b, p, logs } = await open(100);
  const r = await p.evaluate(() => { const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, P = R.scene.presets.dense, o = {};
    gl.getError(); const seen = [];
    for (const f of Object.getOwnPropertyNames(WebGL2RenderingContext.prototype)) { const o = gl[f]; if (typeof o !== 'function' || f === 'getError') continue;
      gl[f] = function (...x) { const r = o.apply(gl, x); const e = o === gl.getError ? 0 : WebGL2RenderingContext.prototype.getError.call(gl); if (e && seen.length < 5) seen.push(f + ':' + e + ':' + new Error().stack.split('\n')[2]); return r; }; }
    for (const fit of [false, true]) { S.bfOpt = { ...S.bfOpt, rootFit: fit }; PF.frame(P); o['fit' + fit] = gl.getError(); }
    o.seen = seen;
    return o; });
  console.log(JSON.stringify(r), logs.slice(0, 4)); await b.close(); })();
