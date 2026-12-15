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

// a 512 x 160 text panel for the headset (drawn by the present pass when the meter is on)
export class HudText {
  constructor(gl) {
    this.gl = gl; this.cv = document.createElement('canvas'); this.cv.width = 512; this.cv.height = 160;
    this.cx = this.cv.getContext('2d'); this.tex = gl.createTexture(); this.at = 0;
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 160, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  update(lines, now) { // at most twice a second: a canvas upload is not free
    if (now - this.at < 500) return; this.at = now;
    const c = this.cx; c.fillStyle = 'rgba(12,10,18,0.88)'; c.fillRect(0, 0, 512, 160);
    c.fillStyle = '#ece6da'; c.font = '20px monospace'; c.textBaseline = 'top';
    lines.slice(0, 7).forEach((l, i) => c.fillText(l, 10, 6 + i * 22));
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.cv); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
}
