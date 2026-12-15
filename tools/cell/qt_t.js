process.env.SCENE = 'forest';
const { open } = require('./pf_lib_r.js');
(async () => { const { b, p, logs } = await open(100);
  const r = await p.evaluate(async () => { const a = window.__app, R = a.R, S = a.S; const m = await import('/src/questtest.js');
    let spot = 'trail'; const qt = new m.QuestTest(S, (k) => { spot = k; });
    let t = 1000; qt.start(t); let frames = 0, seen = new Set();
    while (qt.active && frames < 2000) { const f = window.__pf.frame(R.scene.presets[spot]); seen.add(`${spot}:${qt.steps[qt.i].c.k}:${S.lodRows}:${f.info.w}x${f.info.h}:${R.dc}:${Math.round(R.tris/1e3)}k`);
      t += 250; qt.frame(t, 250, f.cpu); frames++; }
    return { frames, done: qt.done, restored: [S.alignSS, S.artRows, S.bfOpt.reference, S.locomotion], seen: [...seen], lines: qt.lines(t), text: qt.text(), btn: !!document.getElementById('qtBtn'), out: !!document.getElementById('qtOut') }; });
  console.log(JSON.stringify(r, null, 1)); console.log('errors', logs); await b.close(); })();
