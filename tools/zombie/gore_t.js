// Zombie Lab gore, pickups, levels and reload sounds (SwiftShader: correctness only, not Quest timings).
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zombie';
require('fs').mkdirSync(OUT, { recursive: true });
const wait = (p, ms) => p.waitForTimeout(ms);
// waits are in world seconds (SwiftShader frames are slow: wall-clock waits would see too few frames)
const WT = `window.__wt = async (s) => { const Z = window.__app.zl().state, W = Z.world, t0 = W.now; for (let i = 0; i < 600 && W.now - t0 < s; i++) await new Promise((r) => setTimeout(r, 50)); };`;
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { const a = window.__app; a.switchScene('zombie'); }); await p.evaluate(WT);
  await wait(p, 1500);
  // sound on, and a record of what is played on the head (reload stages, pickup)
  const snd = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state; const ok = await a.atmo.enable(a.scene(), a.R, a.S);
    window.__heads = []; const ph = a.atmo.playHead.bind(a.atmo); a.atmo.playHead = (n, db, r) => { window.__heads.push([n, +Z.world.now.toFixed(2)]); return ph(n, db, r); };
    return { ok, banks: ['mag_out', 'mag_in', 'slide', 'ammo', 'reload'].map((k) => k + ':' + (a.atmo.buf[k] ? a.atmo.buf[k].length : 0)).join(' ') }; });
  console.log('sound', JSON.stringify(snd));
  const rel = await p.evaluate(async () => { const Z = window.__app.zl().state, P = Z.pl; P.mag = 3; P.reserve = 30; window.__heads.length = 0; const t0 = Z.world.now; const ok = P.reload(P.gun);
    while (Z.world.now - t0 < 1.7) await new Promise((r) => setTimeout(r, 100)); return { ok, played: window.__heads.map(([n, t]) => `${n}@${(t - t0).toFixed(2)}`).join(' '), mag: P.mag, reserve: P.reserve }; });
  console.log('reload', JSON.stringify(rel));
  // shots: body (wound + spray + splats), head (one-shot kill, head gone), ground and tree (holes)
  const shots = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world, G = Z.gore;
    const fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw), rx = Math.cos(a.cam.yaw), rz = -Math.sin(a.cam.yaw);
    const put = (z, f, r) => { let x = P.head[0] + fx * f + rx * r, zz = P.head[2] + fz * f + rz * r; [x, zz] = W.collide(x, zz, 0.3); Object.assign(z, { x, z: zz, y: W.H(x, zz), state: 'idle', until: W.now + 99, hp: 100, aware: 0, interest: 99 }); z.yaw = Math.atan2(P.head[0] - x, P.head[2] - zz); };
    for (const o of H.list) { o.x = 40; o.z = 40; o.y = W.H(40, 40); o.state = 'idle'; o.until = W.now + 99; o.interest = 99; }
    const A = H.list[0], B = H.list[1]; put(A, 4, -0.5); put(B, 5, 0.8); A.shapes = null; B.shapes = null; Z.zc.dropChance = 1; Object.assign(G.cfg, Z.zc);
    await window.__wt(0.3);
    const aim = (q) => { const t = [q[0] - P.head[0], q[1] - P.head[1], q[2] - P.head[2]], l = Math.hypot(...t); return { o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: t.map((v) => -v / l) }; };
    const fire = (q) => { P.lastShot = -9; P.reloadUntil = 0; const h = P.trigger(aim(q), H, []); return h ? h.what + (h.killed ? '+kill' : '') : 'miss'; };
    const m0 = G.marks.length, out = {};
    for (const [f, r] of [[4, -0.5], [3, 0], [3, 1], [2.5, -1], [4, 1.5]]) { put(A, f, r); A.shapes = null; await window.__wt(0.15); out.body = fire([A.x, A.y + 1.15 * A.h / 1.75, A.z]); if (out.body !== 'tree' && out.body !== 'ground') break; } out.dropsInFlight = G.drops.length; out.woundsA = (A.wounds || []).length; out.hpA = A.hp;
    const hc = B.shapes.find((c) => c[5] === 'head'); out.head = fire(hc[0]); out.headlessB = !!B.headless; out.stateB = B.state; out.dropsAfterHead = G.drops.length;
    out.ground = fire([P.head[0] + fx * 3, W.H(P.head[0] + fx * 3, P.head[2] + fz * 3), P.head[2] + fz * 3]);
    await window.__wt(2);
    out.marks = G.marks.length - m0; out.kinds = [...new Set(G.marks.map((m) => m.tones[1][0].toFixed(2)))].join(','); out.loot = G.loot.length; out.lootRest = G.loot.filter((l) => l.rest).length;
    return out; });
  console.log('shots', JSON.stringify(shots));
  // a still of the result: wounded zombie, headless corpse, splats, the ammo box
  const still = await p.evaluate(() => { const a = window.__app, z = a.zl(), P = z.state.pl; z.capture(); const pose = { pos: P.head, yaw: a.cam.yaw, pitch: -0.32 }; for (let i = 0; i < 3; i++) window.__pf.frame(pose); return window.__pf.png(0.9); });
  require('fs').writeFileSync(`${OUT}/gore_still.jpg`, Buffer.from(still.split(',')[1], 'base64'));
  // a closer look at the wounded zombie
  const still2 = await p.evaluate(() => { const a = window.__app, z = a.zl(), Z = z.state, P = Z.pl, A = Z.horde.list[0]; A.state = 'idle'; A.until = Z.world.now + 99; A.shapes = null; z.capture();
    const yaw = Math.atan2(P.head[0] - A.x, P.head[2] - A.z) + Math.PI, pos = [A.x - Math.sin(yaw) * -1.6, A.y + 1.5, A.z - Math.cos(yaw) * -1.6];
    const pose = { pos, yaw: Math.atan2(pos[0] - A.x, pos[2] - A.z), pitch: -0.2 }; for (let i = 0; i < 3; i++) window.__pf.frame(pose); return window.__pf.png(0.9); });
  require('fs').writeFileSync(`${OUT}/gore_close.jpg`, Buffer.from(still2.split(',')[1], 'base64'));
  // pick up the box by walking onto it
  const pick = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, G = Z.gore; const box = G.loot[0]; if (!box) return 'no box';
    const r0 = P.reserve, n0 = G.loot.length; window.__heads.length = 0; a.player.pos[0] += box.x - P.head[0]; a.player.pos[2] += box.z - P.head[2];
    await window.__wt(0.5); return { reserveGain: P.reserve - r0, boxesLeft: G.loot.length, of: n0, sounds: window.__heads.map((h) => h[0]).join(',') }; });
  console.log('pickup', JSON.stringify(pick));
  // clear the level: everything dies, the next level has more zombies
  const lvl = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state, H = Z.horde, P = Z.pl;
    P.cfg.invulnerable = true; for (const q of H.list) if (q.state !== 'dead') H.hit(q, 'head', 100, [q.x, q.y + 1.6, q.z], P.head, 3, [0, 0, 1]);
    await window.__wt(0.4); const cleared = !!Z.clearedT, line = z.hudLines()[1];
    await window.__wt(1.7); const n1 = H.list.length; window.__pf && 0; z.nextLevel();
    return { cleared, line, before: n1, level: Z.level, after: H.list.length, alive: H.list.filter((q) => q.state !== 'dead').length, hp: P.hp }; });
  console.log('levels', JSON.stringify(lvl));
  // out of ammunition with none lying about: a zombie sheds a box
  const starve = await p.evaluate(async () => { const Z = window.__app.zl().state, P = Z.pl; P.cfg.unlimited = false; P.mag = 0; P.reserve = 0; P.reloadUntil = 0; Z.gore.loot.length = 0;
    await window.__wt(0.4); return { boxes: Z.gore.loot.length }; });
  console.log('out of ammo', JSON.stringify(starve));
  // quit goes back to the Forest Walk
  const q = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state; for (const x of Z.horde.list) if (x.state !== 'dead') Z.horde.hit(x, 'head', 100, [x.x, x.y + 1.6, x.z], Z.pl.head, 3, [0, 0, 1]);
    await window.__wt(2.2); a.keys.add('KeyQ'); for (let i = 0; i < 100 && z.active; i++) await new Promise((r) => setTimeout(r, 50)); a.keys.delete('KeyQ'); return { scene: a.scene().name, active: z.active }; });
  console.log('quit', JSON.stringify(q));
  console.log('errors', JSON.stringify(logs));
  await b.close();
})();
