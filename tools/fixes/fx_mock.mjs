// offline run of the fix check flow with a synthetic cost model (steps, report text)
import { QuestTest } from '../../src/questtest.js';
const S = { artRows: 180, alignSS: 3, bfOpt: { leaves: true, bark: true, ground: true, sky: true, understory: true }, population: 500, locomotion: true, snapTurn: true };
let spot = 'trail'; const q = new QuestTest(S, (s) => { spot = s; }, 'fixes'); q.start(0);
const cost = () => { const o = S.bfOpt, k = spot === 'dense' ? 1.2 : spot === 'glade' ? 1.1 : 1; let w = 6;
  if (o.leaves !== false) w += 40 * k * (o.mvDirect ? 0.7 : 1) * (S.lodRows ? S.lodRows / 270 : 1); if (o.bark !== false) w += 12 * k; if (o.understory !== false) w += 5; if (o.ground !== false) w += 3; if (o.sky !== false) w += 2; if (S.rtRows) w *= S.rtRows / 400; if (o.spec) w *= 0.85; if (o.idxBark) w -= 3; return w; };
let now = 0, n = 0;
while (q.active && now < 600000) { const w = cost(); now += Math.max(w, 13.9); q.mvOk = true; q.seg = S.profile ? { leaves: 30, bark: 10 } : null; q.frame(now, Math.ceil(w / 13.9) * 13.9, w); n++; }
console.log(`${q.steps.length} steps, ${(now / 1000).toFixed(0)} s, art rows during: 270 expected; restored to ${S.artRows}`);
console.log(q.text()); console.log(q.lines(now).join('\n'));
