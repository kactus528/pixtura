// Stage 1: a zombie left behind (idle at the far end of the street, never called) must not block the stage's end:
// once the courtyard is quiet it comes to the player, groaning, and the stage can finish at the forest's edge.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'village';
  const { b, p } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const r = await p.evaluate(() => {
    const a = window.__app, zl = a.zl(), Z = zl.state, C = Z.camp, cam = a.cam, H = Z.horde, step = (s) => { for (let i = 0; i < s * 20; i++) { cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05); } };
    Z.pl.cfg.invulnerable = true;
    C.start('court'); Z.pl.place(0, -12, 0); step(1);
    const left = C.spawn([-8.6, 19.2], { tag: 'street', called: false, state: 'idle', yaw: Math.PI, until: 999 });
    const d = () => +Math.hypot(left.x - Z.pl.head[0], left.z - Z.pl.head[2]).toFixed(1), d0 = d();
    const kill = () => { for (const z of H.list) if (z !== left && z.state !== 'dead') { z.hp = 0; z.state = 'dead'; z.deadT = Z.world.now; } };
    let t = 0; while (t < 60 && C.beat().id === 'court') { step(1); t++; kill(); }
    const beat1 = C.beat() && C.beat().id, groans0 = left.nextGroan;
    const track = []; for (let k = 0; k < 60; k++) { step(1); track.push(d()); if (d() < 3) break; }
    const rallied = !!left.rallied, state = left.state, near = d();
    left.hp = 0; left.state = 'dead'; left.deadT = Z.world.now;
    Z.pl.place(Z.pl.rig.pos[0], -42, Math.PI * 0); step(2);
    return { spawnedCourt: C.spawned('court'), d0, courtDoneAfterS: t, beat1, rallied, state, near, track: track.filter((v, i) => i % 5 === 0), done: C.done, cleared: !!Z.clearedT };
  });
  console.log(JSON.stringify(r));
  console.log(r.rallied && r.near < 6 && r.done ? 'OK: the straggler came to the player and the stage ended' : 'FAIL');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
