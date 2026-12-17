// Arcade Campaign: the hand-over from stage 1 to stage 2. The village stage is ended, "continue" is pressed, and the
// woods must load with the campaign running from its start: armed, with the ammunition carried (at least the stage's own
// 48 rounds plus a full magazine). Sound is not tested here (no audio device under the harness).
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'village';
  const { b, p, logs } = await open(350);
  await p.keyboard.press('p');
  const before = await p.evaluate(() => { const a = window.__app, zl = a.zl(), Z = zl.state;
    Z.pl.armed = true; Z.pl.mag = 9; Z.pl.reserve = 70; // as if the village had been played: 79 rounds left
    Z.camp.L.end(); const card = zl.hudLines().join(' | '); zl.nextLevel();
    return { layout: a.scene().bf.layout, card: card.slice(0, 400) }; });
  console.log('village end', JSON.stringify(before));
  await p.waitForFunction(() => { const a = window.__app; return a.scene().bf && a.scene().bf.layout === 'woods' && a.zl().active; }, null, { timeout: 600000, polling: 1000 });
  const after = await p.evaluate(() => { const a = window.__app, Z = a.zl().state, P = Z.pl;
    return { layout: a.scene().bf.layout, stage: Z.camp.key, beat: Z.camp.beat().id, armed: P.armed, mag: P.mag, reserve: P.reserve, at: [+P.head[0].toFixed(1), +P.head[2].toFixed(1)], carry: Z.carry }; });
  console.log('woods start', JSON.stringify(after), after.stage === 'woods' && after.armed && after.mag + after.reserve === 79 ? 'OK' : 'CHECK');
  console.log('errors', JSON.stringify(logs));
  await b.close();
})();
