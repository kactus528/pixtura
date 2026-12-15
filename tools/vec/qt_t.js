// Vector check run through in the page (simulated clock), default image identity with vec off
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(async () => { const a = window.__app, R = a.R, S = a.S, PR = R.scene.presets;
    const shot = () => ['trail', 'dense', 'glade'].map((k) => { S.time = 0; window.__pf.frame(PR[k]); const d = window.__pf.png(1); let x = 0; for (let i = 0; i < d.length; i++) x = (x * 31 + d.charCodeAt(i)) | 0; return x; });
    shot(); const before = shot();
    const { QuestTest } = await import('./src/questtest.js');
    let spot = 'trail'; const place = (s) => { spot = s; };
    const qt = new QuestTest(S, place, 'vec'); S.vecWarm = true; let t = 0; qt.start(t); let n = 0;
    while (qt.active && n < 4000) { t += 100; window.__pf.frame(PR[spot] || PR.trail, false); qt.vecSt = R.vecStats; qt.frame(t, 14, 12); n++; }
    S.vecWarm = false; S.bfOpt.vec = false; S.bfDiag.forceVec = null; S.bfDiag.forceLevel = null;
    shot(); const after = shot();
    return { before, after, steps: qt.steps.length, frames: n, done: qt.done, text: qt.text().slice(0, 2600), lines: qt.lines(t).slice(0, 4) }; });
  console.log(r.text, '\n', JSON.stringify(r.lines), '\nsteps', r.steps, 'frames', r.frames, 'done', r.done, '\nidentical before/after', JSON.stringify(r.before) === JSON.stringify(r.after), JSON.stringify(r.before), '\nerrors', logs);
  await b.close();
})();
