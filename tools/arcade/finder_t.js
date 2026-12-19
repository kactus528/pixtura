// The settings finder, run on the desktop with a simulated clock and a made-up cost model (SwiftShader timings say
// nothing about a headset): checks the speed test's fit and limits, that only affordable settings are offered, the
// question walk against a simulated player with known tastes, the saved profile, the reset after and that the Arcade
// stage then uses the profile.  TASTE env: JSON {art, smooth, fps72} (the simulated player's preferences).
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/finder';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const STAGE = process.env.STAGE || 'ravine', KIND = STAGE === 'woods' ? 'forest' : 'terrain'; // STAGE=woods: the forest-map finder
  process.env.SCENE = STAGE;
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const taste = JSON.parse(process.env.TASTE || '{"art":320,"smooth":0.6,"fps72":0.2}');
  const r = await p.evaluate(async ([taste, KIND, COST]) => {
    const a = window.__app, zl = a.zl(), Z = zl.state, cam = a.cam;
    localStorage.removeItem('pixtura.finder.v1');
    const before = { art: a.S.artRows, ss: a.S.alignSS, hz: a.AR.cfg.hz, mode: a.AR.cfg.mode, inv: Z.pl.cfg.invulnerable, mag: Z.pl.mag };
    const Q2 = COST === 'quest2', cost = Q2 ? (rows) => 13 + 175e-6 * rows * rows : (rows) => 4 + 30e-6 * rows * rows; // ms of render work at these internal rows (made up; quest2: the fit from the Quest 2's own Ravine run)
    let profile = null; const stills = {};
    const qt = new a.SettingsFinder(a.S, zl, a.scene().presets, a.AR, () => [Q2 ? 440 : 1440, 270], { name: KIND + ' (harness)', deroll: true, kind: KIND, spots: KIND === 'forest' ? ['start', 'clearing', 'climb'] : undefined,
      onDone: (pr) => { profile = pr; a.saveProfile(pr, KIND); zl.applyRender(); } });
    const util = (c) => -Math.abs(c.art - taste.art) / 50 + taste.smooth * (c.rows / c.art) + (c.hz === 72 ? taste.fps72 : 0);
    let now = 1000; qt.start(now); const offered = [];
    const step = (ms) => { const end = now + ms; while (now < end) { now += 20; const iv = Math.max(1000 / 72, cost(a.S.rtRows || 270) * 1.05); qt.frame(now, iv, cost(a.S.rtRows || 270)); cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.02); } };
    const intro1 = qt.phase; step(1100); qt.press('go', now);
    while (qt.active && qt.phase === 'speed' && now < 200000) step(20);
    const intro2 = qt.phase; step(1100); qt.press('go', now);
    const after1 = { intro1, intro2, cap: qt.cap, fits: qt.fits, cands: qt.cands.length, levels: qt.levels };
    let guard = 0;
    while (qt.active && guard++ < 40) {
      const c = qt.cur; offered.push(c.v.map((v) => ({ ...v })));
      qt.press('1', now); step(800); if (guard === 1) { window.__pf.frame({ pos: Z.pl.head, yaw: Z.pl.rig.yaw, pitch: 0.02 }); stills.v1 = window.__pf.png(0.8); }
      qt.press('2', now); step(800); if (guard === 1) { window.__pf.frame({ pos: Z.pl.head, yaw: Z.pl.rig.yaw, pitch: 0.02 }); stills.v2 = window.__pf.png(0.8); }
      const u0 = util(c.v[0]), u1 = util(c.v[1]);
      // a tie: the grip, through the controller path
      if (Math.abs(u0 - u1) < 0.05) { const gp = (b) => ({ handedness: 'left', gamepad: { buttons: [0, 1, 2, 3, 4, 5].map((i) => ({ pressed: i === b })) } }); qt.input([gp(-1)], now); qt.input([gp(1)], now); qt.input([gp(-1)], now); }
      else { qt.press(u0 > u1 ? '1' : '2', now); step(200); qt.press('pick', now); }
      step(100);
    }
    const unaffordable = offered.flat().filter((v) => cost(v.rows * 1.1) > (1000 / v.hz) * 0.85 + 0.01);
    const after = { done: qt.done, error: qt.error || null, profile, saved: a.loadProfile(KIND), art: a.S.artRows, ss: a.S.alignSS, hz: a.AR.cfg.hz, mode: a.AR.cfg.mode, rt: a.S.rtRows, hold: !!Z.hold || !!Z.walk, inv: Z.pl.cfg.invulnerable, mag: Z.pl.mag, q: qt.qs.length };
    localStorage.removeItem('pixtura.finder.v1'); zl.applyRender();
    const cleared = { art: a.S.artRows, ss: a.S.alignSS, hz: a.AR.cfg.hz };
    return { before, after1, after, cleared, unaffordable: unaffordable.length, offered: offered.length, text: qt.text(), lines: qt.lines(), stills };
  }, [taste, KIND, process.env.COST || '']);
  for (const [k, u] of Object.entries(r.stills)) fs.writeFileSync(`${OUT}/${k}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
  delete r.stills;
  console.log(JSON.stringify({ before: r.before, after1: r.after1, after: r.after, cleared: r.cleared, offered: r.offered, unaffordable: r.unaffordable }));
  console.log(r.lines.join('\n')); console.log(r.text);
  const A = r.after, ok = r.after1.intro1 === 'intro1' && r.after1.intro2 === 'intro2' && A.done && A.profile && A.profile.kind === KIND && A.saved && A.saved.art === A.profile.art && A.art === A.profile.art && A.ss === A.profile.ss && A.hz === A.profile.hz && A.mode === 'auto' && !A.hold && A.inv === r.before.inv && r.unaffordable === 0 && r.cleared.art === r.before.art && r.cleared.hz === 36;
  console.log(ok ? 'OK' : 'FAIL');
  const errs = logs.filter((l) => /error/i.test(l)); if (errs.length) console.log('page errors:', errs.slice(0, 5).join('\n'));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
