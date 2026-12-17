// Zombie poses: a line-up of builds and gaits mid-stride, then a body hit's reaction and the three falls, frame by frame.
const { open } = require('../cell/pf_lib_r.js');
require('fs').mkdirSync(process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zp', { recursive: true });
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zp';
(async () => {
  process.env.SCENE = 'village';
  const { b, p, logs } = await open(350);
  await p.keyboard.press('p'); // the page's loop paused: the test steps the game
  await p.evaluate(() => { const zl = window.__app.zl(), Z = zl.state; Z.camp.step = () => {}; Z.pl.place(0, -5, 0); window.__app.cam.yaw = 0;
    window.__wt = async (s) => { const W = Z.world, t0 = W.now; while (W.now - t0 < s) zl.deskStep(1 / 60); }; });
  const shots = {};
  const snap = async (name, pitch = 0.1) => { shots[name] = await p.evaluate((pitch) => { const a = window.__app, z = a.zl(), P = z.state.pl; z.capture(); a.S.time = z.state.world.now; const pose = { pos: P.head, yaw: a.cam.yaw, pitch }; for (let i = 0; i < 2; i++) window.__pf.frame(pose); return window.__pf.png(0.9); }, pitch); };
  await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world;
    H.update = () => {}; P.armed = true; P.mag = 12; P.cfg.invulnerable = true; P.cfg.unlimited = true; Z.zc.dropChance = 0; Object.assign(Z.gore.cfg, Z.zc);
    const fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw), rx = Math.cos(a.cam.yaw), rz = -Math.sin(a.cam.yaw);
    H.clear(); for (let i = 0; i < 6; i++) H.spawn(P.head, 0, [0, 0]);
    window.__put = (z, f, r, face = 0) => { const x = P.head[0] + fx * f + rx * r, zz = P.head[2] + fz * f + rz * r; Object.assign(z, { x, z: zz, y: W.H(x, zz), state: 'pursue', hp: 100, shapes: null, speed: 1.3 }); z.yaw = Math.atan2(P.head[0] - x, P.head[2] - zz) + face; };
    H.list.forEach((z, i) => { window.__put(z, 5.2, (i - 2.5) * 1.1, i % 2 ? 0.5 : -0.5); z.phase = i * 1.1; });
    const aim = (q) => { const t = [q[0] - P.head[0], q[1] - P.head[1], q[2] - P.head[2]], l = Math.hypot(...t); return { o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: t.map((v) => -v / l) }; };
    window.__fire = (q) => { P.lastShot = -9; P.reloadUntil = 0; const h = P.trigger(aim(q), H, []); return h && h.what; };
    window.__traits = H.list.map((z) => ({ limp: +z.tr.limp.toFixed(2), arms: z.tr.arms, hunch: +z.tr.hunch.toFixed(2) })); });
  await snap('lineup', 0.22);
  console.log(JSON.stringify(await p.evaluate(() => window.__traits)));
  // a body hit (the reaction), then a kill of each kind
  for (const [name, part] of [['hit', 'body'], ['thrown', 'body'], ['head', 'head']]) {
    await p.evaluate(({ name, part }) => { const H = window.__app.zl().state.horde; H.clear(); const Q = window.__app.zl().state.pl; Q.place(0, -5, 0); window.__app.cam.yaw = 0; Q.hp = 100; const z = H.spawn(null, 0, [0, 0]); window.__put(z, 4.5, 0.3); z.speed = 0; z.state = 'idle'; z.hp = name === 'hit' ? 100 : 20; window.__Z = z; window.__part = part; }, { name, part });
    await p.evaluate(async () => { await window.__wt(0.05); window.__app.zl().capture(); const z = window.__Z, c = z.shapes.find((c) => c[5] === window.__part); window.__res = window.__fire(window.__part === 'head' ? c[0] : [(c[0][0] + c[2][0]) / 2 + 0.05, (c[0][1] + c[2][1]) / 2, (c[0][2] + c[2][2]) / 2]); });
    console.log(name, JSON.stringify(await p.evaluate(() => { const z = window.__Z, P = window.__app.zl().state.pl; return { alive: P.alive, armed: P.armed, now: P.W.now, ls: P.lastShot, ru: P.reloadUntil, res: window.__res, state: z.state, hp: z.hp, dk: z.dk, z: [z.x.toFixed(1), z.z.toFixed(1)], head: P.head.map((v) => v.toFixed(1)), yaw: window.__app.cam.yaw }; })));
    for (const dt of name === 'hit' ? [0.08, 0.25] : [0.1, 0.35, 0.7, 1.4]) { await p.evaluate(async (dt) => { const W = window.__app.zl().state.world, t0 = window.__Z.hitT; while (W.now - t0 < dt) window.__app.zl().deskStep(1 / 60); }, dt); await snap(`${name}_${dt}`, 0.3); }
  }
  console.log('errors', JSON.stringify(logs));
  for (const [k, d] of Object.entries(shots)) require('fs').writeFileSync(`${OUT}/${k}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
  await b.close();
})();
