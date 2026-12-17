// Arcade Campaign, stage 3 (the Ravine, a volume map): build, render, concealment and a scripted run (SwiftShader:
// correctness and pacing only; frame times here are not Quest times).
//   1 the scene builds (volume chunks, triangles, trees, the walking floor) and the campaign starts armed
//   2 stills from the presets and from the player's eye at each beat (OUT/*.jpg)
//   3 every spawn point is hidden from where its beat releases it, and reachable (a finite flow-field distance)
//   4 a bot plays the stage: walks the road, picks up the pistol and ammunition, shoots what it sees (with aim error),
//     and reports each beat's start, each spawn (distance, visibility), deaths, ammunition and the stage's length
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/ravine';
fs.mkdirSync(OUT, { recursive: true });
const save = (name, url) => fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
(async () => {
  process.env.SCENE = 'ravine';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p'); // pause the page's loop: the test steps the game itself
  const info = await p.evaluate(() => { const a = window.__app, sc = a.scene(), Z = a.zl().state, W = Z.world, F = W.vol.F; let closed = 0; for (const c of W.cost) if (!isFinite(c)) closed++;
    return { tris: Math.round(sc.count / 3), chunks: sc.terrain.build.chunks, buildMs: Math.round(sc.terrain.build.totalMs), trees: sc.bf.trees.length, population: sc.bf.population, floor: { reached: F.reached, ms: Math.round(F.ms) }, navClosed: closed,
      active: a.zl().active, camp: !!Z.camp, armed: Z.pl.armed, mag: Z.pl.mag, reserve: Z.pl.reserve, loot: Z.gore.loot.map((l) => l.kind + '@' + l.x.toFixed(1) + ',' + l.y.toFixed(1) + ',' + l.z.toFixed(1)).join(' '), beat: Z.camp.beat().id, arch: [+F.H(-19.5, -18.5).toFixed(1), +F.C(-19.5, -18.5).toFixed(1)] }; });
  console.log('scene', JSON.stringify(info));
  // stills from the presets (left eye)
  if (!process.env.NOSTILLS) for (const k of ['start', 'descent', 'slot', 'basin', 'mouth', 'over']) { const url = await p.evaluate((k) => { const a = window.__app; a.S.time = 0; const PR = a.R.scene.presets; for (let j = 0; j < 3; j++) window.__pf.frame(PR[k]); return window.__pf.png(0.85); }, k); save('preset_' + k, url); }
  // concealment and reach: each spawn from where its beat releases it
  const vis = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, W = Z.world, { RAVINE, ravineAt } = await import('./src/ravine.js');
    const from = { ledgeW: ravineAt(13), ledgeE: ravineAt(13), rimW: ravineAt(22), slot1: ravineAt(50), slot2: ravineAt(52), slot3: ravineAt(55), nw1: ravineAt(84), nw2: ravineAt(84), basinW: ravineAt(84), s1: ravineAt(88), s2: ravineAt(88) }, out = {};
    for (const [k, [x, z]] of Object.entries(RAVINE.spawns)) { const f = from[k], hx = f[0], hz = f[1], hy = W.H(hx, hz) + 1.65, zy = W.H(x, z);
      const v = Math.max(W.sight(x, zy + 1.6, z, hx, hy, hz, 80), W.sight(x, zy + 1.0, z, hx, hy, hz, 80)), F = W.flow(hx, hz, 99), c = Math.floor((z + W.A.half) / W.A.cs) * W.A.n + Math.floor((x + W.A.half) / W.A.cs);
      out[k] = { d: +Math.hypot(x - hx, z - hz).toFixed(1), y: +zy.toFixed(1), seen: +v.toFixed(2), path: isFinite(F.d[c]) ? +F.d[c].toFixed(0) : 'NONE' }; }
    return out; });
  console.log('spawns (seen 0 = hidden from the trigger point; path = flow cost to the player)', JSON.stringify(vis));
  // the scripted run
  const run = await p.evaluate(async () => {
    const a = window.__app, zl = a.zl(), Z = zl.state, keys = a.keys, cam = a.cam, out = { beats: [], shots: 0, deaths: 0, stills: {}, minAmmo: 99, picked: [] };
    const { RAVINE } = await import('./src/ravine.js'), T = RAVINE.trail, route = [];
    for (const q of T) { route.push(q); if (q[0] === 15) route.push([16.4, 13.9], [15, 12]); if (q[0] === -13) route.push([-17, -15.5]); } // the ammunition: in the slot's mouth, at the arch
    route.push([-38.5, -38]);
    let wi = 0, lastBeat = null, rnd = 1; const R = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    const snap = (name, pitch = 0.05) => { const P = Z.pl; a.S.time = Z.world.now; window.__pf.frame({ pos: P.head, yaw: cam.yaw, pitch }); window.__pf.frame({ pos: P.head, yaw: cam.yaw, pitch }); out.stills[name] = window.__pf.png(0.85); };
    const dt = 1 / 20;
    for (let step = 0; step < 20 * 600; step++) {
      const P = Z.pl, W = Z.world, C = Z.camp;
      if (Z.clearedT) { out.end = { t: +(W.now - C.st.started).toFixed(1), summary: Z.summary && { rank: Z.summary.rank, score: Z.summary.score, kills: Z.summary.kills, shots: Z.summary.shots, heads: Z.summary.heads, dmg: Math.round(Z.summary.dmg) } }; break; }
      const b = C.beat(); const id = b ? b.id + (C.entered ? '' : ' (waiting)') : 'end';
      if (id !== lastBeat) { out.beats.push({ beat: id, t: +(W.now - C.st.started).toFixed(1), at: [+P.head[0].toFixed(1), +P.head[2].toFixed(1)], hp: Math.round(P.hp), ammo: P.mag + P.reserve }); lastBeat = id; }
      if (!P.alive) { out.deaths++; out.deathAt = (out.deathAt || []).concat([[+P.head[0].toFixed(1), +P.head[2].toFixed(1), b && b.id]]); keys.clear(); zl.restart(); let bi = 0; for (let i = 0; i < route.length; i++) if (Math.hypot(route[i][0] - Z.pl.head[0], route[i][1] - Z.pl.head[2]) < Math.hypot(route[bi][0] - Z.pl.head[0], route[bi][1] - Z.pl.head[2])) bi = i; wi = Math.min(route.length - 1, bi + 1); continue; } // back on the route from the checkpoint
      out.minAmmo = Math.min(out.minAmmo, P.armed ? P.mag + P.reserve : 99);
      if (b && b.id === 'cave' && C.entered) out.encl = Math.max(out.encl || 0, a.atmo.encl || 0);
      // the nearest visible zombie within 22 m
      let tgt = null, td = 1e9; for (const z of Z.horde.list) { if (z.state === 'dead') continue; const d = Math.hypot(z.x - P.head[0], z.z - P.head[2]); if (d > 22 || d > td) continue; if (W.sight(P.head[0], P.head[1], P.head[2], z.x, z.y + z.h - 0.15, z.z, 40) < 0.05) continue; tgt = z; td = d; }
      keys.clear();
      if (tgt && P.armed) {
        const hy = tgt.y + tgt.h - 0.12, aim = [tgt.x + (R() - 0.5) * 0.22, hy + (R() - 0.5) * 0.28, tgt.z + (R() - 0.5) * 0.22];
        cam.yaw = Math.atan2(-(aim[0] - P.head[0]), -(aim[2] - P.head[2])); cam.pitch = Math.atan2(aim[1] - P.head[1], td);
        if (!out.stills[b && b.id] && b) snap(b.id, -cam.pitch);
        if (P.mag === 0 && P.reserve > 0) P.reload(null);
        else if (P.mag === 0 && Z.gore.loot.length) { let l = Z.gore.loot[0]; for (const q of Z.gore.loot) if (Math.hypot(q.x - P.head[0], q.z - P.head[2]) < Math.hypot(l.x - P.head[0], l.z - P.head[2])) l = q; cam.yaw = Math.atan2(-(l.x - P.head[0]), -(l.z - P.head[2])); cam.pitch = 0; keys.add('KeyW'); out.fetch = (out.fetch || 0) + 1; }
        else if (P.mag === 0) keys.add('KeyS');
        else if (W.now - P.lastShot > 0.45 && W.now > P.reloadUntil) zl.state.fireReq = true, out.shots++;
      } else {
        if (P.armed && P.mag < P.cfg.mag && P.reserve > 0 && W.now > P.reloadUntil) P.reload(null);
        if (b && b.id === 'basin' && C.entered) { const hold = route.findIndex((q) => q[0] === -19.5); if (wi > hold) wi = hold; } // hold at the arch while the basin fight is on
        const w = route[Math.min(wi, route.length - 1)], dx = w[0] - P.head[0], dz = w[1] - P.head[2];
        if (Math.hypot(dx, dz) < 0.7 && wi < route.length - 1) wi++;
        cam.yaw = Math.atan2(-dx, -dz); cam.pitch = 0; keys.add('KeyW');
        if (b && C.entered && !out.stills[b.id] && W.now - C.beatT > (b.id === 'descent' ? 0.5 : b.id === 'cave' ? 6 : 1.5)) snap(b.id);
      }
      zl.deskStep(dt);
      if (step % 200 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    out.log = Z.camp.st.log; out.final = { hp: Math.round(Z.pl.hp), ammo: Z.pl.mag + Z.pl.reserve, beat: Z.camp.beat() ? Z.camp.beat().id : 'done', t: +(Z.world.now - Z.camp.st.started).toFixed(1), kills: Z.horde.st.kills, alive: Z.horde.list.filter((z) => z.state !== 'dead').length };
    const st = out.stills; out.stills = Object.keys(st); window.__stills = st; return out;
  });
  const st = await p.evaluate(() => window.__stills); for (const [k, v] of Object.entries(st || {})) save('beat_' + k, v);
  console.log('run', JSON.stringify(run, null, 0));
  console.log('errors', JSON.stringify(logs));
  await b.close();
})();
