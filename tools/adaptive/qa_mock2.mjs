// the same mock, but with main.js's per-frame write of qt.seg, which froze the headset run
import { AdaptiveRes } from '../../src/adaptive.js';
import { QuestAdapt } from '../../src/questadapt.js';
const S = { artRows: 270, rtRows: 0 }, AR = new AdaptiveRes({ mode: 'manual' });
const q = new QuestAdapt(S, () => {}, AR, () => [810, 270]); let now = 0; q.start(0);
while (q.active && now < 400000) { now += 100; q.frame(now, 100, 120); q.seg = undefined; if (q.adaptiveStep) AR.update({ now, iv: 100, gpu: null, work: AR.wantProbe() ? 120 : null }); }
console.log('finished', q.done, (now / 1000).toFixed(0) + ' s'); console.log(q.text().split('\n').slice(-14).join('\n'));
