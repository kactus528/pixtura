// Zombie Lab: the level results screen and ranking, the dread (howls and drone), and a far straggler moved closer.
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/zombie';
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { window.__app.switchScene('zombie'); window.__wt = async (s) => { const W = window.__app.zl().state.world, t0 = W.now; for (let i = 0; i < 4000 && W.now - t0 < s; i++) await new Promise((r) => setTimeout(r, 50)); }; });
  await p.waitForTimeout(1500);
  // dread with sound on, peaking after 30 s (so the test is short)
  const dr = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state; Z.zc.dreadTime = 30; const ok = await a.atmo.enable(a.scene(), a.R, a.S);
    const w0 = Z.wails || 0; await window.__wt(20); return { ok, wailBank: !!a.atmo.buf.wail, droneBank: !!a.atmo.buf.dread, drone: !!Z.dread, dreadK: +Z.dreadK.toFixed(2), howls: (Z.wails || 0) - w0 }; });
  console.log('dread', JSON.stringify(dr));
  // a far straggler: all but one die, the last is put in a far corner; it should be moved to 18-32 m within ~10 s
  const far = await p.evaluate(async () => { const a = window.__app, Z = a.zl().state, H = Z.horde, P = Z.pl, W = Z.world, A = W.A; P.cfg.invulnerable = true;
    const live = H.list.filter((q) => q.state !== 'dead'), last = live[0];
    // a level played: 5 headshots, 3 body kills (2 shots each), 2 misses
    for (const q of live.slice(1, 6)) { P.shots++; P.hits++; H.hit(q, 'head', 34, [q.x, q.y + 1.6, q.z], P.head, 3, [0, 0, 1]); }
    for (const q of live.slice(6)) { for (let k = 0; k < 4 && q.state !== 'dead'; k++) { P.shots++; P.hits++; H.hit(q, 'body', 34, [q.x, q.y + 1.2, q.z], P.head, 0, [0, 0, 1]); } }
    P.shots += 2;
    const [x, zz] = W.collide(-P.head[0] > 0 ? A.half - 8 : -A.half + 8, -P.head[2] > 0 ? A.half - 8 : -A.half + 8, 0.35); Object.assign(last, { x, z: zz, y: W.H(x, zz), state: 'idle', until: W.now + 999, called: false });
    const d0 = Math.round(Math.hypot(x - P.head[0], zz - P.head[2])); await window.__wt(12);
    return { start: d0, after12s: Math.round(last.dP), called: !!last.called, hud: a.zl().hudLines().slice(0, 3) }; });
  console.log('far straggler', JSON.stringify(far));
  // kill it: the results screen
  const res = await p.evaluate(async () => { const a = window.__app, z = a.zl(), Z = z.state, H = Z.horde, P = Z.pl; const q = H.list.find((x) => x.state !== 'dead'); P.shots++; P.hits++; H.hit(q, 'head', 34, [q.x, q.y + 1.6, q.z], P.head, 3, [0, 0, 1]);
    await window.__wt(0.5); return { summary: Z.summary, lines: z.hudLines().filter((l) => l.startsWith('H')), droneSilenced: Z.dreadK === 0 }; });
  console.log('results', JSON.stringify(res, null, 1));
  await p.evaluate(() => { const r = window.__app.R; }); await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + '/results.png' });
  const nx = await p.evaluate(async () => { const z = window.__app.zl(), Z = z.state; await window.__wt(1.6); z.nextLevel(); await window.__wt(0.3); return { level: Z.level, zombies: Z.horde.list.length, summary: Z.summary, dreadK: Z.dreadK }; });
  console.log('next', JSON.stringify(nx));
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
