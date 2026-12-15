// offline run of the Quest adaptive test's state machine with a synthetic GPU (checks the flow and the report text)
import { AdaptiveRes } from '../../src/adaptive.js';
import { QuestAdapt } from '../../src/questadapt.js';
const S = { artRows: 270, rtRows: 0 }, AR = new AdaptiveRes({ mode: 'manual' });
let spot = 'glade'; const cost = { glade: [4, 7], trail: [4.5, 9], dense: [5, 13] };
const q = new QuestAdapt(S, (s) => { spot = s; }, AR, () => [810, 270]);
let now = 0, rows = 810; const B = 1000 / 72; q.start(now); let cpu = 10, rnd = 3;
const noise = () => { rnd = (rnd * 16807) % 2147483647; return 0.93 + 0.14 * rnd / 2147483647; };
while (q.active && now < 400000) {
  const r = q.adaptiveStep ? rows : S.rtRows, [f, s] = cost[spot], w = (f + s * (r / 810) ** 2) * noise();
  const iv = Math.ceil(w / B - 0.02) * B; now += iv;
  q.frame(now, iv, w);
  if (q.adaptiveStep) rows = AR.update({ now, iv, gpu: null, work: AR.wantProbe() ? w : null });
}
console.log(`ended at ${(now / 1000).toFixed(0)} s`); console.log(q.text()); console.log(q.lines(now).join('\n'));
