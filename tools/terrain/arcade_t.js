// Arcade on a volume map (SwiftShader: correctness only, timings are not Quest timings).
// The Zombie Lab entered on the Terrain Lab's prototype map: the floor layer (src/terrain/floor.js), zombies that come
// through the cave and the tunnel to the player, sight blocked by rock overhead and by the ridge, the tunnel walls stopping
// the walker, and the actor pass drawing on the deferred path. Writes stills to OUT.
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/tarcade';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.scene() && window.__app.scene().terrain, null, { timeout: 300000 });
  const ent = await p.evaluate(() => { const a = window.__app, z = a.zl(); z.enter(); const Z = z.state, W = Z.world, F = W.vol && W.vol.F;
    let closed = 0; for (const c of W.cost) if (!isFinite(c)) closed++;
    return { active: z.active, vol: !!W.vol, floorMs: F && +F.ms.toFixed(0), reached: F && F.reached, covered: F && F.covered, cells: W.cost.length, closed, zombies: Z.horde.list.length, bake: +W.bakeMs.toFixed(0) }; });
  console.log('enter', JSON.stringify(ent));
  // 1. the floor layer: inside the tunnel and the chamber, under the arch, and never on the arch top
  const fl = await p.evaluate(() => { const a = window.__app, sc = a.scene(), m = sc.terrain.map, W = a.zl().state.world, F = W.vol.F, P = sc.presets, out = {};
    for (const k of ['start', 'tunnel', 'arch']) { const q = P[k].pos; out[k] = { H: +F.H(q[0], q[2]).toFixed(2), ceil: +F.C(q[0], q[2]).toFixed(1), reach: F.R(q[0], q[2]) }; }
    const A = m.doc.features.find((f) => f.id === 'arch'); const mx = (A.a[0] + A.b[0]) / 2, mz = A.a[2];
    out.underArch = { H: +F.H(mx, mz).toFixed(2), ceil: +F.C(mx, mz).toFixed(1), ground: +m.heightAt(mx, mz).toFixed(2) };
    return out; });
  console.log('floor', JSON.stringify(fl));
  // 2. sight: through rock (the ridge between the tunnel and the open ground) is zero; in the open it is not
  const si = await p.evaluate(() => { const a = window.__app, sc = a.scene(), W = a.zl().state.world, P = sc.presets, H = W.H;
    const t = P.tunnel.pos, s = P.start.pos, ar = P.arch.pos;
    const tunnelToOutside = W.sight(t[0], H(t[0], t[2]) + 1.6, t[2], t[0], H(t[0], t[2] - 10) + 1.6, t[2] - 10, 60); // north, through the tunnel wall onto the hill
    const tunnelAlong = W.sight(t[0], H(t[0], t[2]) + 1.6, t[2], t[0] + 4, H(t[0] + 4, t[2] - 1) + 1.6, t[2] - 1, 60);
    const open = W.sight(s[0], H(s[0], s[2]) + 1.6, s[2], s[0] + 6, H(s[0] + 6, s[2] - 4) + 1.6, s[2] - 4, 60);
    const throughRoof = W.sight(t[0], H(t[0], t[2]) + 1.6, t[2], t[0], H(t[0], t[2]) + 14, t[2], 60); // straight up out of the tunnel
    return { tunnelToOutside: +tunnelToOutside.toFixed(2), tunnelAlong: +tunnelAlong.toFixed(2), open: +open.toFixed(2), throughRoof: +throughRoof.toFixed(2), archFromStart: +W.sight(s[0], H(s[0], s[2]) + 1.6, s[2], ar[0], H(ar[0], ar[2]) + 1.6, ar[2], 60).toFixed(2) }; });
  console.log('sight', JSON.stringify(si));
  // 3. the walker in the tunnel: walking into the side wall is stopped; along the tunnel works
  const wk = await p.evaluate(() => { const a = window.__app, sc = a.scene(), Z = a.zl().state, P = Z.pl, W = Z.world, t = sc.presets.tunnel.pos, m = sc.terrain.map;
    P.place(t[0], t[2], 0); const h0 = [P.rig.pos[0], P.rig.pos[2]];
    for (let i = 0; i < 120; i++) P.locomote(1 / 60, [P.rig.pos[0], P.rig.pos[1] + 1.7, P.rig.pos[2]], [0, -2.5]); // north, into the wall
    const side = { moved: +Math.hypot(P.rig.pos[0] - h0[0], P.rig.pos[2] - h0[1]).toFixed(2), inRock: m.d(P.rig.pos[0], P.rig.pos[1] + 1, P.rig.pos[2]) < 0 };
    P.place(t[0], t[2], 0); const y0 = P.rig.pos[1];
    for (let i = 0; i < 120; i++) P.locomote(1 / 60, [P.rig.pos[0], P.rig.pos[1] + 1.7, P.rig.pos[2]], [2.5, 0]); // east, along the tunnel
    return { side, along: { moved: +(P.rig.pos[0] - t[0]).toFixed(2), dy: +(P.rig.pos[1] - y0).toFixed(2), headroom: +(W.vol.F.C(P.rig.pos[0], P.rig.pos[2]) - P.rig.pos[1]).toFixed(2) } }; });
  console.log('walker', JSON.stringify(wk));
  // 4. a zombie at the cave mouth, called to a player inside the tunnel: it walks the cave and the tunnel to reach him
  const ch = await p.evaluate(async () => { const a = window.__app, sc = a.scene(), Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world, m = sc.terrain.map;
    for (const z of H.list) z.state = 'dead';
    const t = sc.presets.tunnel.pos, mo = sc.presets.mouth.pos; P.place(t[0] + 6, t[2] - 1, Math.PI / 2); P.hp = 1e6;
    const z = H.spawnAt(mo[0], mo[2] - 3, { called: true, state: 'investigate' });
    const F = W.flow(P.head[0], P.head[2], 0), k0 = Math.floor((z.z + 48) / 2) * 48 + Math.floor((z.x + 48) / 2);
    const path = []; let inRock = 0, onTop = 0, best = 99;
    const t0 = W.now; while (W.now - t0 < 70) { await new Promise((r) => setTimeout(r, 250));
      path.push([+z.x.toFixed(1), +z.z.toFixed(1), +z.y.toFixed(1)]); if (m.d(z.x, z.y + 1, z.z) < 0) inRock++; if (W.vol.F.C(z.x, z.z) - z.y < 1.7) onTop++;
      const d = Math.hypot(z.x - P.head[0], z.z - P.head[2]); best = Math.min(best, d); if (d < 2) break; }
    return { flowFrom: isFinite(F.d[k0]) ? +F.d[k0].toFixed(0) : 'unreachable', reached: best < 2, best: +best.toFixed(1), secs: +(W.now - t0).toFixed(0), inRock, lowHead: onTop, state: z.state, path: path.filter((_, i) => i % 8 === 0) }; });
  console.log('chase', JSON.stringify(ch));
  // 5. the actor pass on the deferred path: a zombie in front of the player at the arch
  const sh = await p.evaluate(() => { const a = window.__app, sc = a.scene(), Z = a.zl().state, P = Z.pl, H = Z.horde, W = Z.world, A = sc.presets.arch;
    H.list.length = 0;
    P.place(A.pos[0], A.pos[2], A.yaw); const z = H.spawnAt(A.pos[0] - Math.sin(A.yaw) * 5, A.pos[2] - Math.cos(A.yaw) * 5, { yaw: A.yaw, state: 'idle' }); z.until = W.now + 99;
    const zl = a.zl(); zl.capture(); const f0 = a.R.actorFrames || 0;
    P.head = [P.rig.pos[0], P.rig.pos[1] + 1.7, P.rig.pos[2]]; zl.capture(); const V = { pos: P.head.slice(), yaw: A.yaw, pitch: 0.1 }; window.__pf.frame(V); window.__pf.frame(V);
    return { shapes: a.R.actors && a.R.actors.n, actorFrames: (a.R.actorFrames || 0) - f0, png: window.__pf.png(0.9) }; });
  require('fs').writeFileSync(OUT + '/arch_zombie.jpg', Buffer.from(sh.png.split(',')[1], 'base64'));
  console.log('actors', JSON.stringify({ shapes: sh.shapes, actorFrames: sh.actorFrames }), OUT + '/arch_zombie.jpg');
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
