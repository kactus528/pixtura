// Arcade Campaign: the hand-over from stage 2 to stage 3. The woods stage is ended, "continue" is pressed, and the
// ravine (a volume map) must load with the campaign running from its start: armed, with the ammunition carried.
// Sound is not tested here (no audio device under the harness).
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'woods';
  const { b, p, logs } = await open(350);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  const before = await p.evaluate(() => { const a = window.__app, zl = a.zl(), Z = zl.state;
    Z.pl.armed = true; Z.pl.mag = 9; Z.pl.reserve = 70; // as if the woods had been played: 79 rounds left
    Z.camp.L.end(); const card = zl.hudLines().join(' | '); zl.nextLevel();
    return { layout: a.scene().bf.layout, card: card.slice(0, 400) }; });
  console.log('woods end', JSON.stringify(before));
  await p.waitForFunction(() => { const a = window.__app; return a.scene().bf && a.scene().bf.stage === 'ravine' && a.zl().active; }, null, { timeout: 900000, polling: 1000 });
  const after = await p.evaluate(() => { const a = window.__app, Z = a.zl().state, P = Z.pl;
    return { name: a.scene().name, stage: Z.camp.key, beat: Z.camp.beat().id, armed: P.armed, mag: P.mag, reserve: P.reserve, at: [+P.head[0].toFixed(1), +P.head[1].toFixed(1), +P.head[2].toFixed(1)], carry: Z.carry }; });
  console.log('ravine start', JSON.stringify(after), after.stage === 'ravine' && after.armed && after.mag + after.reserve === 79 ? 'OK' : 'CHECK');
  console.log('errors', JSON.stringify(logs));
  await b.close();
})();
