// offline check of the adaptive pixel density controller against a synthetic GPU: cost = fixed + perPixel * rows^2,
// with noise, scene changes (open terrain <-> dense forest), and three signal types (GPU timer, sync probe, interval only)
import { AdaptiveRes } from '../../src/adaptive.js';
const run = (name, signal, scenes, opts = {}) => {
  const A = new AdaptiveRes({ mode: 'auto', hz: 72, signal, ...opts }); A.ladder(810, 270);
  const B = 1000 / 72; let t = 0, rows = 810, missed = 0, frames = 0, changes = 0, prev = 810, rng = 1;
  const rnd = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
  const timeline = [];
  for (const [dur, fixed, perPx] of scenes) {
    const t0 = t; let mis = 0, n = 0, firstDown = null;
    while (t - t0 < dur * 1000) {
      const work = (fixed + perPx * (rows / 810) ** 2) * (0.92 + 0.16 * rnd()) + (rnd() < 0.01 ? 6 : 0); // spikes
      const iv = Math.ceil(work / B) * B; // vsync: a frame over budget waits for the next refresh
      t += iv; frames++; n++; if (iv > B * 1.5) { missed++; mis++; }
      const gpu = signal === 'gpu' ? work : null, probe = signal === 'probe' && A.wantProbe() ? work : null;
      rows = A.update({ now: t, iv, gpu, work: probe });
      if (rows !== prev) { changes++; if (firstDown == null && rows < prev) firstDown = t - t0; prev = rows; }
    }
    timeline.push(`${dur}s fixed ${fixed} px ${perPx}: end ${rows} rows, missed ${(100 * mis / n).toFixed(1)} %, first down after ${firstDown == null ? '-' : firstDown.toFixed(0) + ' ms'}`);
  }
  console.log(`${name} [${signal}] learned elasticity ${A.el.toFixed(2)} (true at the top tier of the last scene ${(scenes[scenes.length - 1][2] / (scenes[scenes.length - 1][1] + scenes[scenes.length - 1][2])).toFixed(2)}) changes ${changes} · missed ${(100 * missed / frames).toFixed(1)} %`); timeline.forEach((l) => console.log('   ' + l));
  return A;
};
// scenes: [seconds, fixed ms, ms of the scaled part at 810 rows]
const walk = [[20, 4, 7], [20, 5, 13], [20, 4, 7], [20, 6, 16], [30, 4, 6]]; // open, dense, open, very dense, open
for (const sig of ['gpu', 'probe', 'interval']) run('walk', sig, walk);
const A = run('marginal (oscillation check)', 'probe', [[60, 4, 9.2]]); console.log('   log:', A.log.map((e) => `${(e.t / 1000).toFixed(1)}s ${e.from}->${e.to}`).join(', '));
console.log('tiers', A.tiers.join(' '));
