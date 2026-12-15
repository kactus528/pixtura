// listening clips for the report (binaural: headphones), rendered offline from the real engine
const { open, render, wav, levels } = require('./lib.js'), { execSync } = require('child_process');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/atmo/clips';
const loop = `((t, H) => { const L = (tt) => { const a = 0.05 + tt * 1.4 / 27.5; const r = 27 + 6 * Math.sin(3 * a + 0.7) + 2.5 * Math.sin(5 * a); return [r * Math.cos(a), r * Math.sin(a)]; };
    const [x, z] = L(t), [x2, z2] = L(t + 0.3), yaw = Math.atan2(-(x2 - x), -(z2 - z)), g = H(x, z); return { pos: [x, g + 1.65, z], yaw, pitch: 0, feet: [x, g, z] }; })`;
const still = (x, z, yaw, look = 0) => `((t, H) => { const g = H(${x}, ${z}); return { pos: [${x}, g + 1.65, ${z}], yaw: ${yaw} + ${look} * Math.sin(t * 0.25), pitch: 0, feet: [${x}, g, ${z}] }; })`;
const jump = `((t, H) => { const P = t < 10 ? [-12, 18, 0.9] : [10, -14, 2.6]; const g = H(P[0], P[1]); return { pos: [P[0], g + 1.65, P[1]], yaw: P[2], pitch: 0, feet: [P[0], g, P[1]] }; })`;
const CLIPS = [
  ['1_trail_walk', 'A walk along the trail at 15:30, light wind: your steps on the path and the litter beside it, birds in the trees', { dur: 30, hour: 15.5, wind: 0.6, path: loop, seed: 7 }],
  ['2_dawn_dense', 'Dawn (05:50) in the dense woods, standing still: the dawn chorus', { dur: 25, hour: 5.85, wind: 0.25, path: still(-12, 18, 0.9), seed: 11 }],
  ['3_night_glade', 'Night (23:00) in the glade: crickets around you, an owl', { dur: 25, hour: 23, wind: 0.2, path: still(10, -14, 2.6), seed: 5 }],
  ['4_snap_walker', 'Dense woods at 09:30, the walker about 35 m off. At 10 s a branch snaps under you: birds take off and call, the forest goes quiet, the walker comes closer', { dur: 45, hour: 9.5, wind: 0.35, walker: true, path: still(-12, 18, 0.9), seed: 7, events: `((t, at) => { if (t < 0.1 && !at.__w) { at.__w = 1; at.eco.spawnWalker(t, [-12, 0, 18], [32, 40]); } if (t >= 10 && !at.__s) { at.__s = 1; at.snap(undefined, undefined, 'clip'); } })` }],
  ['5_gale_rain', 'Dense woods: the wind rises to a gale (creaks), then rain on the canopy, then drips after it stops', { dur: 35, hour: 14, wind: 0.3, path: still(-12, 18, 0.9), seed: 9, events: `((t, at, S) => { S.wind = t < 15 ? 0.3 + 0.8 * t / 15 : Math.max(0.35, 1.1 - (t - 15) * 0.1); at.cfg.rain = t > 14 && t < 27 ? Math.min(1, (t - 14) / 3) : 0; })` }],
  ['6_dense_to_glade', 'A teleport at 10 s from the dense woods to the glade (11:00): the woods open up', { dur: 20, hour: 11, wind: 0.6, path: jump, seed: 4 }],
];
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const { b, p, logs } = await open(); const meta = [];
  for (const [name, desc, sc] of CLIPS) {
    const r = await render(p, sc); wav(`${OUT}/${name}.wav`, r);
    execSync(`ffmpeg -y -loglevel error -i ${OUT}/${name}.wav -c:a libmp3lame -b:a 160k ${OUT}/${name}.mp3`);
    execSync(`ffmpeg -y -loglevel error -i ${OUT}/${name}.wav -lavfi "showspectrumpic=s=900x260:legend=0:color=intensity:scale=log:fscale=lin:stop=12000" ${OUT}/${name}.png`);
    const lv = levels(r, 1), mean = lv.reduce((a, l) => a + (l.L + l.R) / 2, 0) / lv.length, pk = Math.max(...lv.map((l) => l.pk));
    meta.push({ name, desc, dur: sc.dur, rms: +mean.toFixed(1), peak: +pk.toFixed(1), plays: r.stats.plays, virt: r.stats.virt, events: r.events, tick: +r.tickMean.toFixed(3), log: r.log.filter((l) => !/calm again/.test(l.text)).slice(0, 14).map((l) => `${l.t.toFixed(1)} s ${l.text}`), life: r.samples.filter((_, i) => i % 2 === 0).map((s) => Math.round(s.life * 100)), wd: r.samples.filter((_, i) => i % 2 === 0).map((s) => s.w) });
    console.log(name, 'rms', mean.toFixed(1), 'peak', pk.toFixed(1), 'plays', r.stats.plays, 'virt', r.stats.virt);
  }
  require('fs').writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta, null, 1));
  console.log('errors', logs.filter((l) => !l.startsWith('log')));
  await b.close();
})();
