// Stage 1's end, from the headset log of 2026-12-17: every zombie down, the player 27 m north of the courtyard (where the
// road still looks like open grass) and then back at the well. The stage must end in both places.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'village';
  const { b, p } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const r = await p.evaluate(() => {
    const a = window.__app, zl = a.zl(), Z = zl.state, C = Z.camp, cam = a.cam, H = Z.horde, step = (s) => { for (let i = 0; i < s * 20; i++) { cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05); } };
    const run = (x, z) => { Z.clearedT = 0; C.done = false; C.start('court'); Z.pl.cfg.invulnerable = true; Z.pl.place(0, -12, 0); let t = 0;
      while (C.beat() && C.beat().id === 'court' && t < 90) { step(1); t++; for (const q of H.list) if (q.state !== 'dead' && C.spawned('court') === 5) { q.hp = 0; q.state = 'dead'; q.deadT = Z.world.now; } }
      if (!C.beat() || C.beat().id !== 'depart') return { stuckIn: C.beat() && C.beat().id };
      Z.pl.place(x, z, 0); const t0 = Z.world.now; let k = 0; while (!C.done && k < 60) { step(1); Z.pl.place(x, z, 0); k++; }
      return { at: [x, z], done: C.done, after: +(Z.world.now - t0).toFixed(0) }; };
    return [run(5, -27), run(0.5, -14.4)];
  });
  console.log(JSON.stringify(r));
  console.log(r[0].done && r[0].after <= 2 && r[1].done && r[1].after <= 45 ? 'OK: the stage ends on the north road at once, and at the well 40 s after the village is clear' : 'FAIL');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
