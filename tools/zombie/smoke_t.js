// Zombie Lab smoke test (SwiftShader: correctness only, timings are not Quest timings).
// 1. the Forest Walk renders identically before and after a visit to the Zombie Lab (it puts back what it changed)
// 2. the lab runs from the page's own loop: bake, zombies, perception without sound, the weapon, the actor pass
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zombie';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const hash = async () => { await p.waitForTimeout(20000); return p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets, out = [], R = a.R;
    R.bfLevelPrev = null; R.bfImpDirs = null; R.vecPrev = null; R.vimpPrev = null; // level hysteresis depends on earlier views: start clean
    const skip = new Set(['time', 'fps', 'badgeUntil', 'fireBoost', 'rtRows', 'swSub', 'sw', 'cacheScene', 'res']);
    window.__Sjson = JSON.stringify(Object.keys(a.S).filter((k) => !skip.has(k)).sort().map((k) => [k, a.S[k]]), (k, v) => (v === undefined ? null : v));
    for (let rep = 0; rep < 2; rep++) for (const k of ['trail', 'dense', 'glade']) { a.S.time = 0; for (let j = 0; j < 3; j++) window.__pf.frame(PR[k]); const d = window.__pf.png(1); let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) | 0; out.push(h); } return out.slice(3); }); };
  const h0 = await hash(); console.log('forest before', JSON.stringify(h0)); const S0 = await p.evaluate(() => window.__Sjson);
  const ent = await p.evaluate(() => { const a = window.__app; a.switchScene('zombie'); const z = a.zl(), Z = z.state; return { active: z.active, bake: Z.world.bakeMs.toFixed(0), pop: Z.world.pop, trunks: Z.world.ob.circ.length, logs: Z.world.ob.caps.length, zombies: Z.horde.list.length, ears: Z.world.eco.ears.length, birds: Z.world.eco.birds.length, issues: z.issues() }; });
  console.log('enter', JSON.stringify(ent));
  await p.waitForTimeout(2500);
  const run = await p.evaluate(() => { const a = window.__app, Z = a.zl().state; return { now: Z.world.now.toFixed(2), shapes: Z.st.shapes, actorFrames: a.R.actorFrames || 0, states: Z.horde.list.map((z) => z.state).join(','), ms: Z.st.ms.toFixed(2), head: Z.pl.head.map((v) => v.toFixed(1)).join(','), events: Z.world.st.events }; });
  console.log('running', JSON.stringify(run));
  // perception without sound: a shot is heard by zombies (through the ecosystem's propagation) with the audio off
  const hear = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, H = Z.horde;
    const before = H.st.heard; P.trigger({ o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: [0, -0.2, 1] }, H, []);
    const t0 = Z.world.now; for (let i = 0; i < 100 && Z.world.now - t0 < 2; i++) await new Promise((r) => setTimeout(r, 200));
    return { worldDt: +(Z.world.now - t0).toFixed(2), soundState: a.atmo.state, heard: H.st.heard - before, investigating: H.list.filter((z) => z.state === 'investigate' || z.state === 'pursue').length, of: H.list.length, insectsSilenced: Z.world.eco.insects.filter((i) => i.silentUntil > Z.world.now).length, birdsAlert: Z.world.eco.birds.filter((b) => b.state !== 'idle').length }; });
  console.log('hearing (sound off)', JSON.stringify(hear));
  const snd = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, W = Z.world;
    const ok = await a.atmo.enable(a.scene(), a.R, a.S); const p0 = W.st.played;
    P.lastShot = -9; P.reloadUntil = 0; P.cfg.unlimited = true; P.trigger({ o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: [0, -0.2, 1] }, Z.horde, []);
    const t0 = W.now; for (let i = 0; i < 100 && W.now - t0 < 3; i++) await new Promise((r) => setTimeout(r, 200));
    const s = a.atmo.stats(); return { ok, state: a.atmo.state, shotBank: !!a.atmo.buf.shot, sameEco: a.atmo.eco === W.eco, sameBake: a.atmo.A === W.A, played: W.st.played - p0, plays: s.plays, voices: s.voices, zone: s.zone }; });
  console.log('sound on', JSON.stringify(snd));
  // a zombie in front: sight, pursuit, attack and damage; then the gun kills it
  const fight = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world;
    const fx = -Math.sin(a.cam.yaw), fz = -Math.cos(a.cam.yaw), z = H.list[0];
    z.x = P.head[0] + fx * 6; z.z = P.head[2] + fz * 6; z.y = W.H(z.x, z.z); z.yaw = Math.atan2(-fx, -fz); z.state = 'idle'; z.until = W.now + 99; z.aware = 0; z.hp = 100;
    for (const o of H.list.slice(1)) { o.x = 40; o.z = 40; o.y = W.H(40, 40); o.state = 'idle'; o.until = W.now + 99; o.interest = 99; }
    const seen0 = H.st.seen, hp0 = P.hp; let st = []; for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 200)); st.push(z.state[0]); if (P.hp < hp0) break; }
    const vis = W.sight(z.x, z.y + 1.6, z.z, P.head[0], P.head[1], P.head[2], 30);
    const aimAt = (q) => { const t = [q[0] - P.head[0], q[1] - P.head[1], q[2] - P.head[2]], l = Math.hypot(...t); return { o: P.head.slice(), X: [1, 0, 0], Y: [0, 1, 0], Z: t.map((v) => -v / l) }; };
    const hits = []; P.cfg.unlimited = true;
    for (let k = 0; k < 6 && z.state !== 'dead'; k++) { P.lastShot = -9; P.reloadUntil = 0; const h = P.trigger(aimAt([z.x, z.y + 1.15 * z.h / 1.75, z.z]), H, []); hits.push(h ? h.what + (h.killed ? '+kill' : '') : 'miss'); await new Promise((r) => setTimeout(r, 120)); }
    return { states: st.join(''), sightValue: +vis.toFixed(2), saw: H.st.seen - seen0, hpLost: hp0 - P.hp, hits, zombieState: z.state, kills: H.st.kills, shapes: Z.st.shapes }; });
  console.log('fight', JSON.stringify(fight));
  await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + '/desk.png' });
  // stills at the Quest-like stereo size (left eye): zombies near, mid and far, the gun with its flash
  const stills = await p.evaluate(() => { const a = window.__app, z = a.zl(), Z = z.state, P = Z.pl, H = Z.horde, W = Z.world, out = {};
    const yaw = a.cam.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const put = (q, f, r, state, ph) => { let x = P.head[0] + fx * f + rx * r, zz = P.head[2] + fz * f + rz * r; [x, zz] = W.collide(x, zz, 0.3); Object.assign(q, { x, z: zz, y: W.H(x, zz), state, hp: 100, until: W.now + 99, speed: state === 'pursue' ? 1.5 : 0.5, phase: ph, shapes: null, attackT: W.now - 0.25 });
      q.yaw = Math.atan2(P.head[0] - q.x, P.head[2] - q.z); q.dP = Math.hypot(q.x - P.head[0], q.z - P.head[2]); };
    const live = H.list.filter((q) => q.state !== 'dead'); for (const q of live) { q.x = 45; q.z = 45; q.dP = 99; }
    const shoot = (name, f) => { z.capture(); const pose = { pos: P.head, yaw, pitch: -0.04 }; for (let i = 0; i < 3; i++) window.__pf.frame(pose); out[name] = window.__pf.png(0.9); };
    put(live[0], 2.6, 0.3, 'attack', 1.1); put(live[1], 7, -2.2, 'pursue', 2.3); put(live[2], 13, 2.4, 'investigate', 0.4); put(live[3], 22, -4, 'wander', 3.0);
    shoot('near');
    P.flashUntil = W.now + 5; P.recoil = 0.7; shoot('flash'); P.flashUntil = 0; P.recoil = 0;
    live[0].state = 'dead'; live[0].deadT = W.now - 2; live[0].fallDir = -1; shoot('dead');
    return out; });
  for (const [k, d] of Object.entries(stills)) require('fs').writeFileSync(`${OUT}/still_${k}.jpg`, Buffer.from(d.split(',')[1], 'base64'));
  // presets apply, compatibility notes are stated
  const pre = await p.evaluate(() => { const a = window.__app, z = a.zl(), out = {};
    for (const k of Object.keys(z.presets)) { const sel = document.getElementById('zlPreset'); sel.value = k; sel.dispatchEvent(new Event('change')); document.getElementById('zlApply').click(); out[k] = { vec: !!a.S.bfOpt.vec, dist: a.S.bfOpt.vecDist, near: a.S.bfOpt.vecNear, rows: a.S.artRows, pop: a.scene().bf.population, issues: z.issues().length }; }
    z.state.rs.shading = 'cell'; z.applyRender(); out.cellIssues = z.issues().map((x) => x[0]).join(','); z.state.rs.shading = 'direct'; z.applyRender();
    const sel = document.getElementById('zlPreset'); sel.value = 'original'; sel.dispatchEvent(new Event('change')); document.getElementById('zlApply').click();
    return out; });
  console.log('presets', JSON.stringify(pre));
  await p.waitForFunction(() => window.__app.zl().state.world.st.bakes >= 2, null, { timeout: 60000 }).catch(() => {});
  const rb = await p.evaluate(() => { const Z = window.__app.zl().state; return { pop: Z.world.pop, bakes: Z.world.st.bakes, zombies: Z.horde.list.length, ears: Z.world.eco.ears.length }; });
  console.log('after rebake', JSON.stringify(rb));
  await p.evaluate(() => { document.getElementById('tabZ').click(); });
  await p.screenshot({ path: OUT + '/panel.png' });
  // leave: back to the Forest Walk, identical frames
  await p.evaluate(() => { const a = window.__app; a.switchScene('forest'); a.S.mode = 4; a.S.arch = 'direct'; a.S.align = 1; a.S.alignSS = 3; a.S.artRows = 270; a.S.surfPerFrame = 60; a.S.wind = 0; a.setPopulation(500);
    const PR = a.R.scene.presets; for (let i = 0; i < 400; i++) { const f = window.__pf.frame(PR.trail); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; } });
  const h1 = await hash(); console.log('forest after', JSON.stringify(h1), 'identical:', JSON.stringify(h0) === JSON.stringify(h1));
  const S1 = await p.evaluate(() => window.__Sjson);
  { const A = new Map(JSON.parse(S0)), B = new Map(JSON.parse(S1)), diff = []; for (const k of new Set([...A.keys(), ...B.keys()])) if (JSON.stringify(A.get(k)) !== JSON.stringify(B.get(k))) diff.push(`${k}: ${JSON.stringify(A.get(k))} -> ${JSON.stringify(B.get(k))}`); console.log('settings changed by the visit:', diff.length ? diff.join(' | ') : 'none'); }
  console.log('errors', JSON.stringify(logs));
  await b.close();
})();
