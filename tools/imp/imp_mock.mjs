// offline run of the impostor check flow with a synthetic cost model (steps, jumps, report text); also checks that the
// fix check and visibility check never see the new flags (every step resets them)
import { QuestTest } from '../../src/questtest.js';
const S = { artRows: 180, alignSS: 3, bfOpt: { leaves: true, bark: true, ground: true, sky: true, understory: true, vimp: true, vimpAgg: true }, population: 500, locomotion: true, snapTurn: true };
let spot = 'trail', jumps = 0, leak = 0; const place = (s, off) => { spot = s; if (off) jumps++; };
const cost = () => { const o = S.bfOpt, k = spot === 'dense' ? 1.2 : spot === 'glade' ? 1.1 : 1; let w = 6 + 52 * k * (o.vis ? 0.82 : 1) * (o.visAgg ? 0.9 : 1) * (o.vimp ? (o.vimpAgg ? 0.7 : 0.85) : 1);
  if (S.rtRows) w *= 0.45; if (o.spec) w *= 0.88; return w; };
for (const mode of ['imp', 'fixes', 'vis']) {
  const q = new QuestTest(S, place, mode); q.start(0); let now = 0;
  while (q.active && now < 900000) { const w = cost(); now += Math.max(w, 13.9); if (mode !== 'imp' && (S.bfOpt.vimp || S.bfOpt.vimpAgg)) leak++;
    q.vimpSt = S.bfOpt.vimp ? { n: 80, swaps: Math.random() < 0.1 ? 2 : 0, dirSw: Math.random() < 0.2 ? 1 : 0 } : null; q.seg = S.profile ? { leaves: 30, bark: 10, impostors: 1.2 } : null; q.frame(now, Math.ceil(w / 13.9) * 13.9, w); }
  console.log(`${mode}: ${q.steps.length} steps, ${(now / 1000).toFixed(0)} s, jumps ${jumps}, experiment flags seen by the step: ${leak}, restored vimp=${S.bfOpt.vimp}`);
  if (mode === 'imp') { console.log(q.text()); console.log(q.lines(now).join('\n')); }
  jumps = 0; leak = 0;
}
