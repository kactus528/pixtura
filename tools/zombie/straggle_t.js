// Zombie Lab: the last zombies of a level come for the player from anywhere on the map; the floating magazine still.
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zombie';
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { window.__app.switchScene('zombie'); window.__wt = async (s) => { const W = window.__app.zl().state.world, t0 = W.now; for (let i = 0; i < 3000 && W.now - t0 < s; i++) await new Promise((r) => setTimeout(r, 50)); }; });
  await p.waitForTimeout(1500);
  const r = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state, H = Z.horde, P = Z.pl, W = Z.world, A = W.A;
    P.cfg.invulnerable = true; const live = H.list.slice(); for (const q of live.slice(3)) H.hit(q, 'head', 100, [q.x, q.y + 1.6, q.z], P.head, 3, [0, 0, 1]);
    const far = [[A.half - 8, A.half - 8], [-A.half + 8, A.half - 8], [A.half - 8, -A.half + 8]], left = live.slice(0, 3);
    left.forEach((q, i) => { const [x, zz] = W.collide(far[i][0], far[i][1], 0.35); Object.assign(q, { x, z: zz, y: W.H(x, zz), state: 'idle', until: W.now + 999, interest: 999, called: false }); });
    const d0 = left.map((q) => Math.round(Math.hypot(q.x - P.head[0], q.z - P.head[2]))); const track = [];
    for (let k = 0; k < 6; k++) { await window.__wt(5); track.push(left.map((q) => Math.round(q.dP)).join('/') + ' ' + left.map((q) => q.state[0]).join('')); }
    return { start: d0, track, called: left.map((q) => !!q.called), hud: z.hudLines().slice(0, 3) }; });
  console.log('stragglers', JSON.stringify(r, null, 1));
  // a box with its floating magazine, seen from 3 m
  const still = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state, P = Z.pl, W = Z.world, fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw);
    for (const q of Z.horde.list) { q.x = 45; q.z = 45; q.y = W.H(45, 45); } Z.horde.update = () => {};
    Z.gore.loot.length = 0; Z.gore.drop([P.head[0] + fx * 3, P.head[1], P.head[2] + fz * 3], 12); await window.__wt(1.2);
    z.capture(); const pose = { pos: P.head, yaw: a.cam.yaw, pitch: 0.12 }; for (let i = 0; i < 3; i++) window.__pf.frame(pose); return window.__pf.png(0.9); });
  require('fs').writeFileSync(`${OUT}/mag_float.jpg`, Buffer.from(still.split(',')[1], 'base64'));
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
