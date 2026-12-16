// actor pass geometry check: known capsules in front of the eye, gravity cells on and off
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/zombie';
(async () => {
  process.env.SCENE = 'zombie';
  const { b, p, logs } = await open(350);
  const r = await p.evaluate(() => { const a = window.__app, R = a.R, PR = R.scene.presets, P = PR.trail, out = {};
    const yaw = P.yaw, F = [-Math.sin(yaw), 0, -Math.cos(yaw)], X = [Math.cos(yaw), 0, -Math.sin(yaw)], h = P.pos;
    const at = (f, x, y) => [h[0] + F[0] * f + X[0] * x, h[1] + y, h[2] + F[2] * f + X[2] * x];
    const caps = [[at(1.5, 0, 0), 0.1, at(1.5, 0, 0), 0.1, [1, 0, 0]], [at(2, -0.6, -0.2), 0.05, at(2, -0.1, -0.2), 0.05, [0, 1, 0]], [at(0.4, 0.13, -0.12), 0.02, at(0.6, 0.13, -0.12), 0.02, [0, 0, 1]], [at(3, 0.6, -1.0), 0.15, at(3, 0.6, 0.3), 0.15, [1, 1, 0]]];
    const d = new Float32Array(256 * 20); caps.forEach(([A, ra, B, rb, c], i) => { const o = i * 20; d.set([...A, ra, ...B, rb, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, 0, ...c, 0, ...c, 0], o); });
    R.actors = { data: d, n: caps.length, seq: 1 }; a.zl().leave && 0;
    for (const al of [1, 0]) { a.S.align = al; for (let i = 0; i < 3; i++) window.__pf.frame({ pos: h, yaw, pitch: 0 }); out['al' + al] = window.__pf.png(0.9); }
    return out; });
  for (const [k, d] of Object.entries(r)) require('fs').writeFileSync(`${OUT}/dbg_${k}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
  console.log(JSON.stringify(logs)); await b.close();
})();
