// Stage 1's end: the results card is the headset panel by itself (no performance overlay needed), it counts down, and
// 12 s later the campaign loads Stage 2 by itself (the headset report: "No panel appeared, I didn't know it ended").
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'village';
  const { b, p } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const r = await p.evaluate(() => {
    const a = window.__app, zl = a.zl(), Z = zl.state, C = Z.camp, cam = a.cam, H = Z.horde, step = (s) => { for (let i = 0; i < s * 20; i++) { cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05); } };
    a.S.meter = false;
    C.start('court'); Z.pl.cfg.invulnerable = true; Z.pl.place(0, -12, 0); let t = 0;
    while (C.beat() && C.beat().id === 'court' && t < 90) { step(1); t++; for (const q of H.list) if (q.state !== 'dead' && C.spawned('court') === 5) { q.hp = 0; q.state = 'dead'; q.deadT = Z.world.now; } }
    Z.pl.place(5, -27, 0); step(2);
    const card = zl.gameHud(); step(5); const card5 = zl.gameHud();
    step(8);
    return { done: C.done, card: card && card.slice(0, 2).concat(card.slice(-2)), countdown: card5 && card5.slice(-2, -1)[0] };
  });
  console.log(JSON.stringify(r));
  await p.waitForFunction(() => { const s = window.__app.scene(); return s.bf && s.bf.layout === 'woods' && window.__app.zl().active && window.__app.zl().state.camp && window.__app.zl().state.camp.key === 'woods'; }, null, { timeout: 300000 }).catch(() => null);
  const w = await p.evaluate(() => { const s = window.__app.scene(), Z = window.__app.zl().state; return { layout: s.bf && s.bf.layout, stage: Z.camp && Z.camp.key, beat: Z.camp && Z.camp.beat().id, reserve: Z.pl.reserve }; });
  console.log(JSON.stringify(w));
  console.log(r.done && r.card && w.stage === 'woods' ? 'OK: the card shows by itself, and Stage 2 loads after the countdown' : 'FAIL');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
