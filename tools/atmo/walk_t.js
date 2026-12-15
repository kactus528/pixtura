const { open, render, wav, levels } = require('./lib.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/atmo';
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const { b, p, logs } = await open();
  // walk along the forest loop at 1.4 m/s from the trail spot
  const path = `((t, H) => { const L = (tt) => { const a = 0.05 + tt * 1.4 / 27.5; const r = 27 + 6 * Math.sin(3 * a + 0.7) + 2.5 * Math.sin(5 * a); return [r * Math.cos(a), r * Math.sin(a)]; };
    const [x, z] = L(t), [x2, z2] = L(t + 0.3), yaw = Math.atan2(-(x2 - x), -(z2 - z)), g = H(x, z); return { pos: [x, g + 1.65, z], yaw, pitch: 0, feet: [x, g, z] }; })`;
  const r = await render(p, { dur: +(process.env.DUR || 20), hour: 15.5, wind: 0.6, path, walker: false });
  wav(OUT + '/walk.wav', r);
  console.log(JSON.stringify({ loadMs: r.loadMs, synthMs: r.synthMs, bakeMs: r.bakeMs, renderMs: r.renderMs, tickMean: r.tickMean, maxTick: r.maxTick, events: r.events }, null, 0));
  console.log(JSON.stringify(r.stats));
  console.log(levels(r, 2).map((l) => `${l.t}s ${l.L.toFixed(1)}/${l.R.toFixed(1)} pk ${l.pk.toFixed(1)}`).join('\n'));
  console.log(r.samples.filter((_, i) => i % 4 === 0).map((s) => JSON.stringify(s)).join('\n'));
  console.log(r.log.map((l) => `${l.t.toFixed(1)} ${l.text}`).join('\n'));
  console.log('logs', logs.filter((l) => !l.startsWith('log')).slice(0, 10));
  await b.close();
})();
