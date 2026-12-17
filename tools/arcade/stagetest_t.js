// The Ravine's Quest stage test, run on the desktop with a simulated clock (SwiftShader: the frame numbers here are made
// up; this checks the sequence, the teleports, the held campaign, the standing horde, the report and the reset after).
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/stagetest';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  process.env.SCENE = 'ravine';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const r = await p.evaluate(async () => {
    const a = window.__app, zl = a.zl(), Z = zl.state, cam = a.cam, { StageTest } = await import('./src/stagetest.js');
    const before = { beat: Z.camp.i, mag: Z.pl.mag, reserve: Z.pl.reserve, inv: Z.pl.cfg.invulnerable, pos: Z.pl.rig.pos.map((v) => +v.toFixed(1)) };
    const qt = new StageTest(a.S, zl, a.scene().presets, a.AR, () => a.autoBounds(270 * 3), { name: 'Ravine (harness)' });
    let now = 1000; qt.start(now); const seen = [], stills = {}; let last = '', n = 0, campStepped = false, maxHorde = 0, beat0 = Z.camp.i;
    while (qt.active && now < 400000) {
      now += 50; n++;
      qt.frame(now, 13.9 + (a.S.rtRows > 500 ? 4 : 0), 9 + a.S.rtRows / 100);
      if (a.S.profile) qt.seg = { geom: 1.2, shade: 3.4, resolve: 0.8 };
      cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05);
      if (Z.camp.i !== beat0) campStepped = true;
      maxHorde = Math.max(maxHorde, Z.horde.list.filter((z) => z.state !== 'dead').length);
      const key = qt.phase + ':' + (qt.phase === 'fixed' ? qt.steps[qt.i] && qt.steps[qt.i].s + '/' + qt.steps[qt.i].kind : qt.autoPlan[qt.i] && qt.autoPlan[qt.i][0]);
      if (key !== last) { last = key; seen.push({ key, at: Z.pl.rig.pos.map((v) => +v.toFixed(1)), yaw: +Z.pl.rig.yaw.toFixed(2), rows: a.S.rtRows, horde: Z.horde.list.length, hp: Z.pl.hp });
        if (key.endsWith('/horde') && !stills[key]) { for (let k = 0; k < 30; k++) { now += 50; qt.frame(now, 13.9, 9); cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05); }
          window.__pf.frame({ pos: Z.pl.head, yaw: Z.pl.rig.yaw, pitch: 0.02 }); stills[key] = window.__pf.png(0.8); } }
    }
    const after = { done: qt.done, error: qt.error || null, beat: Z.camp.i, mag: Z.pl.mag, reserve: Z.pl.reserve, inv: Z.pl.cfg.invulnerable, hold: !!Z.hold, horde: Z.horde.list.length, pos: Z.pl.rig.pos.map((v) => +v.toFixed(1)), rows: a.S.rtRows, mode: a.AR.cfg.mode };
    return { before, after, seen, campStepped, maxHorde, simS: (now - 1000) / 1000, frames: n, text: qt.text(), lines: qt.lines(), stills };
  });
  for (const [k, u] of Object.entries(r.stills)) fs.writeFileSync(`${OUT}/${k.replace(/[^a-z]+/gi, '_')}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
  delete r.stills;
  console.log(JSON.stringify({ before: r.before, after: r.after, campStepped: r.campStepped, maxHorde: r.maxHorde, simS: r.simS, frames: r.frames }));
  console.log(r.seen.map((s) => JSON.stringify(s)).join('\n'));
  console.log(r.lines.join('\n')); console.log(r.text);
  const errs = logs.filter((l) => /error/i.test(l)); if (errs.length) console.log('page errors:', errs.slice(0, 5).join('\n'));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
