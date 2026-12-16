// Atmospheric sound: builds the sound bank off the main thread (so VR frames are never held), posting each sound back
// as it is made (transferred, not copied).
import { bankList } from './synth.js';
self.onmessage = (e) => {
  const sr = e.data.sr, list = bankList(e.data.extra), t0 = performance.now(); let n = 0; const total = list.reduce((a, b) => a + b[1], 0);
  for (const [name, count, fn] of list) for (let v = 0; v < count; v++) {
    const a = fn(sr, (name.length * 7919 + v * 104729) >>> 0); n++;
    self.postMessage({ name, v, a, n, total }, [a.buffer]);
  }
  self.postMessage({ done: true, ms: performance.now() - t0 });
};
