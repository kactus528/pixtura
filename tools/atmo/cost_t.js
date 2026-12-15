const { open, render } = require('./lib.js');
const pc = (a, q) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
(async () => {
  const { b, p } = await open();
  const still = `((t, H) => { const g = H(-12, 18); return { pos: [-12, g + 1.65, 18], yaw: 0.9, pitch: 0, feet: [-12, g, 18] }; })`;
  for (const [name, sc] of [['day', { hour: 9.5, wind: 0.6 }], ['stress', { hour: 6.2, wind: 1.1, rain: 1, walker: true, voices: 16, events: `((t, at) => { if (t >= 3 && !at.__s) { at.__s = 1; at.snap(); } })` }], ['night', { hour: 23, wind: 0.3 }]]) {
    const r = await render(p, { dur: 30, path: still, seed: 3, ...sc });
    const f = r.fastMs, s = r.slowMs;
    console.log(`${name}: per frame mean ${r.tickMean.toFixed(3)} · fast (20 Hz) median ${pc(f, 0.5).toFixed(3)} p95 ${pc(f, 0.95).toFixed(3)} max ${Math.max(...f).toFixed(2)} · slow (5 Hz) median ${pc(s, 0.5).toFixed(3)} p95 ${pc(s, 0.95).toFixed(3)} max ${Math.max(...s).toFixed(2)} · render ${(r.renderMs / 30).toFixed(0)} ms per audio second`);
  }
  await b.close();
})();
