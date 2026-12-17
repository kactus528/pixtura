// Frame-time diagnostics: rolling frame intervals, CPU submit time and GPU time (where the browser exposes a timer),
// with average and 95th / 99th percentiles, plus a small text panel that can be shown inside the headset.
const BUDGET_72 = 1000 / 72;

export class Perf {
  constructor(n = 720) { this.n = n; this.reset(); }
  reset() { this.k = 0; this.len = 0; this.iv = new Float32Array(this.n); this.cpu = new Float32Array(this.n); this.gpu = new Float32Array(this.n); this.gpuN = 0; this.t0 = performance.now(); }
  // one displayed frame: interval since the previous frame, CPU time spent submitting it, GPU time (NaN if unknown)
  frame(intervalMs, cpuMs, gpuMs) {
    const i = this.k; this.iv[i] = intervalMs; this.cpu[i] = cpuMs; this.gpu[i] = isFinite(gpuMs) ? gpuMs : NaN;
    this.k = (i + 1) % this.n; this.len = Math.min(this.n, this.len + 1);
  }
  static pct(arr, len, p) {
    const a = []; for (let i = 0; i < len; i++) if (isFinite(arr[i])) a.push(arr[i]);
    if (!a.length) return null; a.sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1) + 0.5))];
  }
  static avg(arr, len) { let s = 0, n = 0; for (let i = 0; i < len; i++) if (isFinite(arr[i])) { s += arr[i]; n++; } return n ? s / n : null; }
  stats() {
    const L = this.len, f = (a) => ({ avg: Perf.avg(a, L), p95: Perf.pct(a, L, 0.95), p99: Perf.pct(a, L, 0.99), max: Perf.pct(a, L, 1) });
    let late = 0; for (let i = 0; i < L; i++) if (this.iv[i] > BUDGET_72 * 1.5) late++; // a 72 Hz frame missed (shown twice or reprojected)
    return { frames: L, interval: f(this.iv), cpu: f(this.cpu), gpu: f(this.gpu), missed72: L ? late / L : 0 };
  }
}

const fmt = (v) => (v == null ? '–' : v < 10 ? v.toFixed(1) : v.toFixed(0));
export function perfLines(st, extra = {}) {
  const r = (k) => `${fmt(st[k].avg)} / ${fmt(st[k].p95)} / ${fmt(st[k].p99)}`;
  return [
    `frame ms  ${r('interval')}  (avg/p95/p99)`,
    `cpu   ms  ${r('cpu')}`,
    `gpu   ms  ${st.gpu.avg == null ? 'no timer' : r('gpu')}`,
    `missed 72 Hz ${(st.missed72 * 100).toFixed(1)} %  · ${st.frames} frames`,
    ...(extra.lines || []),
  ];
}

// a 512 x 320 text panel for the headset (drawn by the present pass when the meter is on). A line may start with a
// tag: "M " measured (timers, frame intervals), "C " counted exactly (draws, triangles, instances), "E " estimated.
const TAG_COL = { M: '#ece6da', C: '#8fd3e8', E: '#f2b33d', H: '#b9e07a' };
export class HudText {
  constructor(gl) {
    this.gl = gl; this.W = 512; this.H = 320; this.cv = document.createElement('canvas'); this.cv.width = this.W; this.cv.height = this.H;
    this.cx = this.cv.getContext('2d'); this.tex = gl.createTexture(); this.at = 0;
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.W, this.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  update(lines, now) { // at most twice a second: a canvas upload is not free
    if (now - this.at < 500) return; this.at = now;
    const c = this.cx; c.fillStyle = 'rgba(12,10,18,0.88)'; c.fillRect(0, 0, this.W, this.H);
    c.font = '17px monospace'; c.textBaseline = 'top';
    lines.filter(Boolean).slice(0, 14).forEach((l, i) => {
      if (l.startsWith('B ')) { const f = Math.max(0, Math.min(1, +l.slice(2) || 0)), y = 7 + i * 22; // progress bar line
        c.fillStyle = '#33304a'; c.fillRect(8, y, this.W - 16, 14); c.fillStyle = TAG_COL.H; c.fillRect(8, y, (this.W - 16) * f, 14); return; }
      const t = /^[MCEH] /.test(l) ? l[0] : 'M'; c.fillStyle = TAG_COL[t]; c.fillText(l, 8, 5 + i * 22); });
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.cv); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
}

// the in-headset overlay: 72 Hz budget, measured timings, exact counts, estimates (each line tagged)
export function hudLines(st, x) {
  const ms = (v) => (v == null ? '–' : v.toFixed(1));
  const L = [`H 72 Hz budget ${BUDGET_72.toFixed(1)} ms · M meas. C count E est.`];
  const fpsv = st.interval.avg ? 1000 / st.interval.avg : null;
  L.push(`M frame ${ms(st.interval.avg)} avg  ${ms(st.interval.p95)} p95 ms  ${fpsv ? fpsv.toFixed(0) : '–'} fps`);
  L.push(`M cpu ${ms(st.cpu.avg)} avg  ${ms(st.cpu.p95)} p95 ms (JS submit)`);
  L.push(st.gpu.avg == null ? 'M gpu: no timer in this browser' : `M gpu ${ms(st.gpu.avg)} avg  ${ms(st.gpu.p95)} p95 ms`);
  if (x.pass) L.push(`M gpu ${x.pass}`);
  L.push(`M over 1.5x budget: ${(st.missed72 * 100).toFixed(0)} % of ${st.frames} frames`);
  if (x.res && x.res.length) L.push(...x.res); // adaptive pixel density: mode, tier, load, last adjustment (replaces the render line)
  L.push(`C ${x.dc} draws · ${(x.tris / 1e3).toFixed(0)} k tris (both eyes)`);
  if (x.trees) { const t = x.trees.tiers || [];
    L.push(`C trees ${x.trees.visible}/${x.trees.total}: cards ${(t[0] || 0) + (t[4] || 0)} · 50% ${t[1] || 0} · 25% ${t[2] || 0}`);
    L.push(`C clusters ${t[5] || 0}/${t[6] || 0}/${t[7] || 0} · impostors ${t[3] || 0}`); }
  if (x.ug) L.push(`C plants ${x.ug.plants.toLocaleString()} (${x.ug.cards.toLocaleString()} cards, ${x.ug.chunks} chunks)`);
  if (!(x.res && x.res.length)) { L.push(`C render ${x.internal} (2 eyes)${x.display ? ` -> display ${x.display}` : ''}`); L.push(`E texture memory ≈ ${x.texMB} MB`); }
  if (x.opts) L.push(`H ${x.opts}`);
  if (x.sw) L.push(`H ${x.sw.slice(0, 60)}`);
  return L;
}
