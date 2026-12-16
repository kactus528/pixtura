// Zombie Lab gore stills: a body hit, a headshot mid-spray, and the aftermath (pools, splats, a dropped box).
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zombie';
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { window.__app.switchScene('zombie'); window.__wt = async (s) => { const W = window.__app.zl().state.world, t0 = W.now; for (let i = 0; i < 600 && W.now - t0 < s; i++) await new Promise((r) => setTimeout(r, 50)); }; });
  await p.waitForTimeout(1500);
  const shots = {};
  const snap = async (name, pitch) => { shots[name] = await p.evaluate((pitch) => { const a = window.__app, z = a.zl(), P = z.state.pl; z.capture(); const pose = { pos: P.head, yaw: a.cam.yaw, pitch }; for (let i = 0; i < 3; i++) window.__pf.frame(pose); return window.__pf.png(0.9); }, pitch); };
  await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world;
    H.update = () => {}; // frozen for the stills (posing, gore and pickups still run)
    Z.zc.dropChance = 1; Object.assign(Z.gore.cfg, Z.zc); P.cfg.invulnerable = true; P.cfg.unlimited = true;
    const fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw), rx = Math.cos(a.cam.yaw), rz = -Math.sin(a.cam.yaw);
    for (const o of H.list) { o.x = 45; o.z = 45; o.y = W.H(45, 45); o.state = 'idle'; o.until = W.now + 999; o.interest = 999; }
    const put = (z, f, r) => { let x = P.head[0] + fx * f + rx * r, zz = P.head[2] + fz * f + rz * r; [x, zz] = W.collide(x, zz, 0.3); Object.assign(z, { x, z: zz, y: W.H(x, zz), state: 'idle', until: W.now + 999, hp: 100, interest: 999, shapes: null }); z.yaw = Math.atan2(P.head[0] - x, P.head[2] - zz); };
    put(H.list[0], 3.4, -0.8); put(H.list[1], 4.6, 1.0); window.__A = H.list[0]; window.__B = H.list[1]; await window.__wt(0.3);
    const aim = (q) => { const t = [q[0] - P.head[0], q[1] - P.head[1], q[2] - P.head[2]], l = Math.hypot(...t); return { o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: t.map((v) => -v / l) }; };
    window.__fire = (q) => { P.lastShot = -9; P.reloadUntil = 0; const h = P.trigger(aim(q), H, []); return h && h.what; };
    const A = H.list[0]; window.__fire([A.x, A.y + 1.2 * A.h / 1.75, A.z]); await window.__wt(0.05); window.__fire([A.x, A.y + 1.0 * A.h / 1.75, A.z]); A.state = 'idle'; await window.__wt(1.5); });
  await snap('wounded', 0.08);
  await p.evaluate(async () => { const B = window.__B, hc = B.shapes.find((c) => c[5] === 'head'); window.__fire(hc[0]); await window.__wt(0.12); });
  await snap('headshot', 0.05);
  await p.evaluate(async () => { const A = window.__A; window.__fire([A.x, A.y + 1.62 * A.h / 1.75, A.z]); await window.__wt(4); });
  await snap('aftermath', 0.45);
  const st = await p.evaluate(() => { const Z = window.__app.zl().state; return { marks: Z.gore.marks.length, loot: Z.gore.loot.length, shapes: Z.st.shapes }; });
  console.log(JSON.stringify(st), 'errors', JSON.stringify(logs));
  for (const [k, d] of Object.entries(shots)) require('fs').writeFileSync(`${OUT}/gore_${k}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
  await b.close();
})();
