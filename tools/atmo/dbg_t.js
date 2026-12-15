const { open, render, levels } = require('./lib.js');
(async () => {
  const { b, p } = await open();
  const path = `((t, H) => { const L = (tt) => { const a = 0.05 + tt * 1.4 / 27.5; const r = 27 + 6 * Math.sin(3 * a + 0.7) + 2.5 * Math.sin(5 * a); return [r * Math.cos(a), r * Math.sin(a)]; };
    const [x, z] = L(t), [x2, z2] = L(t + 0.3), yaw = Math.atan2(-(x2 - x), -(z2 - z)), g = H(x, z); return { pos: [x, g + 1.65, z], yaw, pitch: 0, feet: [x, g, z] }; })`;
  for (const v of [{}, { birds: false, insects: false }, { steps: false }, { reverb: false }]) {
    const r = await render(p, { dur: 16, hour: 15.5, wind: 0.6, path, ...v });
    console.log(JSON.stringify(v), levels(r, 1).map((l) => l.L.toFixed(0)).join(' '));
  }
  await b.close();
})();
