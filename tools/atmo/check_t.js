// the whole Atmosphere check against the real engine (offline audio), simulated 72 Hz frames and simulated pointing
const { open } = require('./lib.js');
(async () => {
  const { b, p, logs } = await open();
  const out = await p.evaluate(async () => {
    const { AtmoCheck } = await import('/src/atmocheck.js'), B = await import('/src/battlefield.js');
    const scene = window.__scene, sr = 48000, DUR = 330, ctx = new OfflineAudioContext(2, sr * DUR, sr);
    const at = new window.__E.Atmosphere(); at.yieldFn = () => Promise.resolve();
    const S = { hour: 15.5, wind: 0.6, overcast: 0, snow: 0, population: 500, time: 0, locomotion: true, snapTurn: true, artRows: 270 };
    await at.enable(scene, null, S, ctx);
    const PR = {}; for (const [k, v] of Object.entries(B.FOREST_PRESETS)) { const H = scene.bf.H(v.x, v.z); PR[k] = { pos: [v.x, H + 1.7, v.z], yaw: v.yaw }; }
    const player = { pos: [0, 0, 0], yaw: 0 }, place = (k) => { const q = PR[k]; player.pos = q.pos.slice(); player.yaw = q.yaw; };
    const qt = new AtmoCheck(S, place, at, (k) => PR[k]); let started = false, aimDelay = 0, lastNow = 0, frames = 0;
    const step = (t) => {
      const now = t * 1000, iv = now - lastNow; lastNow = now; S.time = t; frames++;
      if (!started && t > 0.5) { started = true; qt.start(now); }
      if (started && qt.active) {
        qt.frame(now, iv, 8 + Math.random());
        const st = qt.steps[qt.i];
        if (st && st.part === 'aim' && qt.tgt && !qt.ans) { if (!aimDelay) aimDelay = now + 2500; if (now > aimDelay) { // point at the bird, 10 degrees off to the right
          const o = [player.pos[0] + 0.2, player.pos[1] - 0.4, player.pos[2]], v = [qt.tgt[0] - o[0], qt.tgt[1] - o[1], qt.tgt[2] - o[2]], c = Math.cos(0.17), s = Math.sin(0.17);
          qt.aim(o, [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]); aimDelay = 0; } }
      }
      const y = player.yaw, fwd = [-Math.sin(y), 0, -Math.cos(y)], g = scene.bf.H(player.pos[0], player.pos[2]);
      at.tick({ pos: player.pos, fwd, up: [0, 1, 0] }, [player.pos[0], g, player.pos[2]], S);
    };
    for (let t = 1 / 72; t < DUR - 0.05; t += 1 / 72) ctx.suspend(t).then(() => { if (!qt.done) step(ctx.currentTime); ctx.resume(); });
    const r0 = performance.now(); await ctx.startRendering();
    return { done: qt.done, i: qt.i, steps: qt.steps.length, text: qt.text(), lines: qt.lines(performance.now()), frames, renderMs: performance.now() - r0, S: { loco: S.locomotion, snap: S.snapTurn }, cfg: at.cfg, override: at.override };
  });
  console.log(JSON.stringify({ done: out.done, i: out.i, steps: out.steps, frames: out.frames, renderMs: Math.round(out.renderMs), restored: out.S, cfg: out.cfg, override: out.override }));
  console.log(out.text);
  console.log(out.lines.join('\n'));
  console.log('errors', logs.filter((l) => !l.startsWith('log')));
  await b.close();
})();
