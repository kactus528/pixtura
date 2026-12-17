// Atmospheric sound (experiment): every sound is synthesised here, once, when the system is switched on.
// No recordings: deterministic procedural synthesis (seeded), so the same world always sounds the same and nothing has
// to be downloaded. Each function returns a Float32Array (mono) at the given sample rate; the engine copies them into
// AudioBuffers that are reused for every play (one-shots) or looped (beds).
//
// Families: wind (pink noise for the canopy roar, granular crackle for leaf rustle), insects (cricket chorus, single
// cricket, grasshopper buzz), birds (warbler, thrush, wren, dove, owl, jay, alarm chip, wing flutter, woodpecker drum),
// trees (creak), player (footsteps on dirt / leaf litter / moss / grass / needles, vegetation brush, branch snap,
// breathing, clothing), the walker (dragged steps, groan), rain (on leaves, on the ground, single drips) and room
// responses (forest, cave, structure) for the shared reverb.

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;

// ---- filters (RBJ biquads, in place)
function biq(type, f, q, sr, gainDb = 0) {
  const w = TAU * Math.min(f, sr * 0.49) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; } // 0 dB peak
  else { const A = 10 ** (gainDb / 40); b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; } // peaking
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function filt(x, type, f, q, sr, g) {
  const [b0, b1, b2, a1, a2] = biq(type, f, q, sr, g); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
// a resonator bank excited by x (sum of band-passes with their own Q), for wood, voices and creaks
function resonate(x, bank, sr) {
  const out = new Float32Array(x.length);
  for (const [f, q, g] of bank) { const y = filt(Float32Array.from(x), 'bp', f, q, sr); for (let i = 0; i < y.length; i++) out[i] += y[i] * g; }
  return out;
}
function normalize(x, peak = 0.9) { let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i])); if (m > 0) { const k = peak / m; for (let i = 0; i < x.length; i++) x[i] *= k; } return x; }
function fadeEdges(x, sr, a = 0.002, d = 0.01) { const na = Math.max(1, Math.round(a * sr)), nd = Math.max(1, Math.round(d * sr)); for (let i = 0; i < na && i < x.length; i++) x[i] *= i / na; for (let i = 0; i < nd && i < x.length; i++) x[x.length - 1 - i] *= i / nd; return x; }
const raised = (t) => (t <= 0 || t >= 1 ? 0 : 0.5 - 0.5 * Math.cos(TAU * t)); // raised-cosine window on 0..1
const ad = (t, a, d) => (t < 0 ? 0 : t < a ? t / a : Math.exp(-(t - a) / d)); // attack, exponential decay

// a seamless loop: generate len + fade samples, cross-fade the tail into the head (equal power)
function loop(len, F, gen) {
  const a = gen(len + F), out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = a[i];
  for (let i = 0; i < F; i++) { const w = i / F; out[i] = a[i] * Math.sin(w * Math.PI / 2) + a[len + i] * Math.cos(w * Math.PI / 2); }
  return out;
}
function pink(n, r) { // Paul Kellet's refined pink filter
  const o = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; o[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  return o;
}
const white = (n, r) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = r() * 2 - 1; return o; };
// micro-impulses: short decaying noise grains added into x (crackle of leaves, grit, rain)
function grain(x, at, len, amp, r) { const n = Math.max(2, len | 0); for (let k = 0; k < n && at + k < x.length; k++) if (at + k >= 0) x[at + k] += amp * (r() * 2 - 1) * Math.exp(-4 * k / n); }

// ---- wind
export const windRoar = (sr, seed) => loop(Math.round(4 * sr), Math.round(0.4 * sr), (n) => { const r = rng(seed), x = pink(n, r); return normalize(filt(x, 'lp', 2200, 0.6, sr), 0.6); });
export function leafRustle(sr, seed) { // granular: many tiny leaf contacts, the density fluttering a few times a second
  return loop(Math.round(4 * sr), Math.round(0.3 * sr), (n) => {
    const r = rng(seed), x = new Float32Array(n), ph = [r() * TAU, r() * TAU, r() * TAU];
    for (let i = 0; i < n;) {
      const t = i / sr, dens = 700 * (0.55 + 0.25 * Math.sin(TAU * 0.7 * t + ph[0]) + 0.2 * Math.sin(TAU * 1.9 * t + ph[1]) * Math.sin(TAU * 0.31 * t + ph[2]));
      const amp = 0.15 + 0.85 * r() ** 3; grain(x, i, sr * (0.0004 + 0.0025 * r()), amp, r);
      i += Math.max(1, Math.round(-Math.log(1 - r() * 0.999) * sr / Math.max(60, dens)));
    }
    filt(x, 'hp', 1300, 0.7, sr); filt(x, 'lp', 9000, 0.7, sr);
    return normalize(x, 0.6);
  });
}

// ---- insects
function cricketTrain(x, sr, r, { f, period, pulses, amp, t0 = 0 }) {
  const pulseLen = 0.016, pulseGap = 0.034;
  for (let t = t0; t < x.length / sr; t += period * (0.92 + 0.16 * r())) {
    const np = pulses + (r() < 0.3 ? 1 : 0);
    for (let p = 0; p < np; p++) {
      const s0 = Math.round((t + p * pulseGap) * sr), L = Math.round(pulseLen * sr), ff = f * (1 + 0.004 * (r() - 0.5));
      for (let k = 0; k < L && s0 + k < x.length; k++) x[s0 + k] += amp * raised(k / L) * Math.sin(TAU * ff * k / sr) * (p === np - 1 ? 0.8 : 1);
    }
  }
}
export function cricketChorus(sr, seed) { // a field of crickets: 14 individuals, each its own pitch, rate and distance
  return loop(Math.round(6 * sr), Math.round(0.5 * sr), (n) => {
    const r = rng(seed), x = new Float32Array(n);
    for (let k = 0; k < 14; k++) cricketTrain(x, sr, r, { f: 4300 + 800 * r(), period: 1 / (1.8 + 0.5 * r()), pulses: 3, amp: 0.12 + 0.88 * r() ** 2, t0: r() });
    filt(x, 'lp', 7000, 0.7, sr);
    return normalize(x, 0.5);
  });
}
export function cricketNear(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(3 * sr)); cricketTrain(x, sr, r, { f: 4400 + 600 * r(), period: 0.48, pulses: 3, amp: 1, t0: 0.05 }); return normalize(fadeEdges(x, sr), 0.8); }
export function grasshoppers(sr, seed) { // daytime: dry stridulation bursts in sunlit grass
  return loop(Math.round(6 * sr), Math.round(0.5 * sr), (n) => {
    const r = rng(seed), x = new Float32Array(n);
    for (let k = 0; k < 8; k++) {
      const amp = 0.15 + 0.85 * r() ** 2, rate = 40 + 50 * r();
      for (let t = r() * 2; t < n / sr; t += 0.4 + 2.5 * r()) {
        const d = 0.3 + 0.9 * r(), s0 = Math.round(t * sr), L = Math.round(d * sr);
        for (let i = 0; i < L && s0 + i < n; i++) { const tt = i / sr, am = Math.abs(Math.sin(Math.PI * rate * tt)) ** 4; x[s0 + i] += amp * am * Math.sin(Math.PI * i / L) * (r() * 2 - 1); }
      }
    }
    filt(x, 'bp', 7200, 1.4, sr); filt(x, 'hp', 3500, 0.7, sr);
    return normalize(x, 0.45);
  });
}

// ---- birds: a sine with a frequency contour (phase accumulator, so glides never click) and a few harmonics
function tone(x, sr, s0, dur, fn, amp, harm = [1], vib = 0, vibF = 0) {
  const L = Math.round(dur * sr); let ph = 0;
  for (let i = 0; i < L; i++) {
    const t = i / L, f = fn(t) * (1 + vib * Math.sin(TAU * vibF * i / sr)); ph += TAU * f / sr;
    const e = Math.sin(Math.PI * Math.min(1, t * 1.0)) ** 0.6 * (t < 0.08 ? t / 0.08 : 1) * (t > 0.85 ? (1 - t) / 0.15 : 1);
    let v = 0; for (let h = 0; h < harm.length; h++) v += harm[h] * Math.sin(ph * (h + 1));
    if (s0 + i < x.length) x[s0 + i] += amp * e * v;
  }
  return s0 + L;
}
const SHAPES = {
  up: (a, b) => (t) => a * (b / a) ** t,
  down: (a, b) => (t) => b * (a / b) ** t,
  hook: (a, b) => (t) => (t < 0.5 ? a + (b - a) * (t * 2) : b - (b - a) * 0.6 * (t * 2 - 1)),
  dip: (a, b) => (t) => b - (b - a) * Math.sin(Math.PI * t),
  flat: (a) => () => a,
};
function syll(r, lo, hi) {
  const keys = Object.keys(SHAPES), k = keys[Math.floor(r() * keys.length)], a = lo + (hi - lo) * r(), b = lo + (hi - lo) * r();
  return { fn: SHAPES[k](Math.min(a, b), Math.max(a, b) * (k === 'flat' ? 1 : 1)), dur: 0.05 + 0.09 * r(), harm: [1, 0.12 * r()] };
}
export function warblerSong(sr, seed) { // robin-like: phrases of 2-3 repeated motifs, 2.2-4.8 kHz
  const r = rng(seed), x = new Float32Array(Math.round(2.8 * sr)), motifs = [0, 1, 2].map(() => [syll(r, 2200, 4800), syll(r, 2200, 4800)]);
  let s = Math.round(0.02 * sr); const order = [0, 0, 1, 1, 2, r() < 0.5 ? 0 : 2, 1];
  for (const m of order.slice(0, 5 + Math.floor(r() * 3))) for (const sy of motifs[m]) { s = tone(x, sr, s, sy.dur, sy.fn, 0.8 + 0.2 * r(), sy.harm); s += Math.round((0.02 + 0.04 * r()) * sr); }
  return normalize(fadeEdges(x.subarray(0, Math.min(x.length, s + Math.round(0.05 * sr))).slice(), sr), 0.9);
}
export function thrushSong(sr, seed) { // flutey: a held introductory note, then a quick arpeggio with a second harmonic
  const r = rng(seed), x = new Float32Array(Math.round(2.0 * sr)), f0 = 2200 + 1000 * r();
  let s = Math.round(0.02 * sr); s = tone(x, sr, s, 0.3 + 0.12 * r(), () => f0, 0.8, [1, 0.25, 0.05], 0.004, 6);
  s += Math.round(0.03 * sr); const base = 3000 + 1500 * r(), up = r() < 0.5;
  for (let k = 0, N = 6 + Math.floor(r() * 5); k < N; k++) { const f = base * (1 + 0.06 * (up ? k : N - k) * (0.8 + 0.4 * r())); s = tone(x, sr, s, 0.035 + 0.025 * r(), (t) => f * (1 + 0.05 * Math.sin(Math.PI * t)), 0.6 + 0.3 * r(), [1, 0.3, 0.08]); s += Math.round(0.008 * sr); }
  return normalize(fadeEdges(x.subarray(0, Math.min(x.length, s + Math.round(0.08 * sr))).slice(), sr), 0.85);
}
export function wrenSong(sr, seed) { // loud fast trills in sections of different pitch
  const r = rng(seed), x = new Float32Array(Math.round(2.6 * sr)); let s = Math.round(0.02 * sr);
  for (let sec = 0, N = 3 + Math.floor(r() * 3); sec < N; sec++) {
    const sy = syll(r, 4000, 7500), rate = 12 + 8 * r(), reps = 4 + Math.floor(r() * 6), d = Math.min(sy.dur, 0.8 / rate);
    for (let k = 0; k < reps; k++) { s = tone(x, sr, s, d, sy.fn, 0.7 + 0.3 * r(), [1, 0.08]); s += Math.max(1, Math.round((1 / rate - d) * sr)); }
  }
  return normalize(fadeEdges(x.subarray(0, Math.min(x.length, s + Math.round(0.04 * sr))).slice(), sr), 0.95);
}
export function doveCoo(sr, seed) { // "hoo-OOO hoo hoo": low, soft, a breathy rise into each note
  const r = rng(seed), x = new Float32Array(Math.round(2.6 * sr)), f = 470 + 90 * r(), notes = [[0.28, 0.8], [0.55, 1], [0.32, 0.7], [0.32, 0.65]].slice(0, 3 + (r() < 0.6 ? 1 : 0));
  let s = Math.round(0.03 * sr);
  for (const [d, a] of notes) { s = tone(x, sr, s, d, (t) => f * (0.9 + 0.1 * Math.min(1, t * 4)), a, [1, 0.18, 0.05]); s += Math.round((0.08 + 0.1 * r()) * sr); }
  const n = white(x.length, r); filt(n, 'lp', 900, 0.7, sr); for (let i = 0; i < x.length; i++) x[i] += n[i] * 0.04 * Math.abs(x[i]) * 8;
  return normalize(fadeEdges(filt(x, 'lp', 1800, 0.7, sr), sr), 0.85);
}
export function owlHoot(sr, seed) { // a hoot, a pause, then a tremulous pair
  const r = rng(seed), x = new Float32Array(Math.round(3.2 * sr)), f = 360 + 60 * r(); let s = Math.round(0.05 * sr);
  s = tone(x, sr, s, 0.55, (t) => f * (1.02 - 0.06 * t), 1, [1, 0.12]); s += Math.round(0.45 * sr);
  const L = Math.round(0.9 * sr), s0 = s; s = tone(x, sr, s, 0.9, (t) => f * (1 - 0.05 * t), 0.85, [1, 0.12]);
  for (let i = 0; i < L; i++) x[s0 + i] *= 0.65 + 0.35 * Math.sin(TAU * 11 * i / sr);
  return normalize(fadeEdges(filt(x, 'lp', 1200, 0.7, sr), sr), 0.85);
}
export function jayCall(sr, seed) { // harsh "jeeah jeeah": buzzy harmonics, rough amplitude
  const r = rng(seed), x = new Float32Array(Math.round(1.3 * sr)); let s = Math.round(0.02 * sr);
  for (let c = 0, N = 2 + (r() < 0.4 ? 1 : 0); c < N; c++) {
    const L = Math.round((0.3 + 0.1 * r()) * sr), f0 = 750 + 200 * r(); let ph = 0;
    for (let i = 0; i < L && s + i < x.length; i++) {
      const t = i / L, f = f0 * (1.15 - 0.35 * t); ph += TAU * f / sr; let v = 0; for (let h = 1; h <= 9; h++) v += Math.sin(ph * h) / h ** 0.7;
      x[s + i] += v * (0.6 + 0.4 * r()) * Math.sin(Math.PI * t) ** 0.5;
    }
    s += L + Math.round((0.12 + 0.08 * r()) * sr);
  }
  filt(x, 'bp', 2200, 0.8, sr);
  return normalize(fadeEdges(x, sr), 0.9);
}
export function alarmChip(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.07 * sr)), a = 7000 + 1500 * r(), b = 3800 + 800 * r(); tone(x, sr, 0, 0.03 + 0.01 * r(), (t) => a + (b - a) * t, 1, [1, 0.2]); grain(x, 0, sr * 0.002, 0.4, r); return normalize(fadeEdges(x, sr, 0.0005, 0.005), 0.9); }
export function wingFlutter(sr, seed) { // take-off: wing beats slowing as the bird climbs away, with a few claps
  const r = rng(seed), d = 0.6 + 0.5 * r(), L = Math.round(d * sr), x = white(L, r); let ph = 0; const f0 = 20 + 6 * r();
  for (let i = 0; i < L; i++) { const t = i / L; ph += TAU * f0 * (1 - 0.35 * t) / sr; x[i] *= Math.abs(Math.sin(ph / 2)) ** 3 * Math.exp(-2.2 * t) * Math.min(1, t * 40); }
  for (let k = 0; k < 2; k++) grain(x, Math.round(r() * 0.1 * sr), sr * 0.004, 2.5, r);
  filt(x, 'bp', 1100, 0.5, sr);
  return normalize(fadeEdges(x, sr), 0.85);
}
export function woodpeckerDrum(sr, seed) { // 18-28 strikes on resonant dead wood, a little faster and softer at the end
  const r = rng(seed), N = 18 + Math.floor(r() * 10), x = new Float32Array(Math.round(2 * sr)); let t = 0.02, iv = 0.055 + 0.01 * r();
  for (let k = 0; k < N; k++) { grain(x, Math.round(t * sr), sr * 0.0015, 1 - 0.5 * k / N, r); t += iv; iv *= 0.993; }
  const f = 650 + 300 * r();
  return normalize(fadeEdges(resonate(x, [[f, 9, 1], [f * 1.8, 11, 0.6], [f * 3.4, 14, 0.3], [160, 3, 0.5]], sr), sr), 0.9);
}

// ---- trees
export function creak(sr, seed) { // stick-slip: an impulse train whose rate glides, exciting the trunk's resonances
  const r = rng(seed), d = 0.6 + 1.0 * r(), L = Math.round(d * sr), x = new Float32Array(L), ra = 22 + 20 * r(), rb = 45 + 30 * r();
  for (let t = 0; t < d;) { const u = t / d, rate = ra + (rb - ra) * Math.sin(Math.PI * u) + 4 * (r() - 0.5); x[Math.round(t * sr)] += (0.4 + 0.6 * r()) * Math.sin(Math.PI * u) ** 0.7; t += 1 / rate; }
  const f1 = 160 + 110 * r();
  const y = resonate(x, [[f1, 14, 1], [f1 * 2.6 + 60 * r(), 18, 0.7], [f1 * 5.3 + 200 * r(), 20, 0.35]], sr);
  return normalize(fadeEdges(filt(y, 'lp', 2500, 0.7, sr), sr, 0.02, 0.08), 0.85);
}

// ---- footsteps (heel, then toe ~60-90 ms later)
function crackles(x, sr, r, n, t0, t1, amp, lenMs = [0.3, 1.5]) { for (let k = 0; k < n; k++) { const t = t0 + (t1 - t0) * r() ** 1.3; grain(x, Math.round(t * sr), sr * (lenMs[0] + (lenMs[1] - lenMs[0]) * r()) / 1000, amp * (0.1 + 0.9 * r() ** 3), r); } }
function thump(x, sr, r, t0, dur, f, amp) { const L = Math.round(dur * sr), n = white(L, r); filt(n, 'lp', f, 0.9, sr); const s0 = Math.round(t0 * sr); for (let i = 0; i < L && s0 + i < x.length; i++) x[s0 + i] += amp * n[i] * ad(i / sr, 0.004, dur / 4); }
export function footstep(sr, seed, surf) {
  const r = rng(seed), x = new Float32Array(Math.round(0.35 * sr)), toe = 0.055 + 0.035 * r();
  if (surf === 'litter') { // dry leaves: many sharp crackles at heel and toe over a soft thud
    thump(x, sr, r, 0, 0.05, 180, 0.5); const y = new Float32Array(x.length); crackles(y, sr, r, 50, 0, 0.09, 1); crackles(y, sr, r, 45, toe, toe + 0.16, 0.9);
    filt(y, 'hp', 900, 0.7, sr); filt(y, 'lp', 8500, 0.7, sr); for (let i = 0; i < x.length; i++) x[i] += y[i];
  } else if (surf === 'dirt') { // packed trail: a firm heel and fine grit
    thump(x, sr, r, 0, 0.06, 260, 1); thump(x, sr, r, toe, 0.05, 320, 0.55); const y = new Float32Array(x.length); crackles(y, sr, r, 26, 0, toe + 0.09, 0.5, [0.2, 0.8]);
    filt(y, 'bp', 1800, 0.6, sr); for (let i = 0; i < x.length; i++) x[i] += y[i];
    const sc = white(Math.round(0.06 * sr), r); filt(sc, 'lp', 3000, 0.7, sr); for (let i = 0; i < sc.length; i++) x[Math.round(toe * sr) + i] += sc[i] * 0.12 * Math.sin(Math.PI * i / sc.length);
  } else if (surf === 'moss') { // soft, damp: a low thud and a squish, no crackle
    thump(x, sr, r, 0, 0.09, 130, 1); thump(x, sr, r, toe, 0.07, 160, 0.6);
    const sq = white(Math.round(0.11 * sr), r); filt(sq, 'bp', 550, 1.2, sr); for (let i = 0; i < sq.length; i++) x[Math.round(0.01 * sr) + i] += sq[i] * 0.35 * Math.sin(Math.PI * i / sq.length);
  } else if (surf === 'grass') { // stems swishing round the boot over a soft thud
    thump(x, sr, r, 0, 0.07, 160, 0.6); const sw = white(Math.round(0.24 * sr), r); filt(sw, 'bp', 3800, 0.6, sr);
    for (let i = 0; i < sw.length; i++) x[i + Math.round(0.005 * sr)] += sw[i] * 0.45 * ad(i / sr, 0.035, 0.06);
    const y = new Float32Array(x.length); crackles(y, sr, r, 10, 0.02, 0.2, 0.4); filt(y, 'hp', 1500, 0.7, sr); for (let i = 0; i < x.length; i++) x[i] += y[i];
  } else { // needles: a damped carpet, fewer, finer crackles
    thump(x, sr, r, 0, 0.07, 170, 0.8); const y = new Float32Array(x.length); crackles(y, sr, r, 24, 0, toe + 0.1, 0.6, [0.2, 0.7]);
    filt(y, 'bp', 4000, 0.7, sr); for (let i = 0; i < x.length; i++) x[i] += y[i];
  }
  return normalize(fadeEdges(x, sr, 0.001, 0.03), 0.9);
}
export function brush(sr, seed) { // legs pushing through ferns and herbs
  const r = rng(seed), d = 0.25 + 0.2 * r(), L = Math.round(d * sr), x = white(L, r), fl = rng(seed + 7);
  let am = 0; for (let i = 0; i < L; i++) { if (i % 64 === 0) am = 0.4 + 0.6 * fl() ** 2; x[i] *= am * Math.sin(Math.PI * i / L) ** 0.8; }
  filt(x, 'bp', 2600 + 800 * r(), 0.7, sr); filt(x, 'hp', 900, 0.7, sr);
  return normalize(fadeEdges(x, sr), 0.8);
}
export function snap(sr, seed) { // a dry stick breaking: a crack, the wood's ring, splinters
  const r = rng(seed), x = new Float32Array(Math.round(0.4 * sr));
  grain(x, 0, sr * 0.0012, 3, r); grain(x, Math.round(0.012 * sr), sr * 0.001, 1.5, r);
  const ring = resonate(Float32Array.from(x), [[1300 + 900 * r(), 12, 1], [2900 + 900 * r(), 16, 0.5]], sr);
  const y = new Float32Array(x.length); crackles(y, sr, r, 22, 0.01, 0.16, 0.6); filt(y, 'hp', 1500, 0.7, sr);
  thump(x, sr, r, 0, 0.04, 220, 0.6);
  for (let i = 0; i < x.length; i++) x[i] += ring[i] * 0.8 + y[i];
  return normalize(fadeEdges(x, sr, 0.0002, 0.05), 0.95);
}
export function breath(sr, seed, out) { // inhale (higher, shorter) or exhale (lower, longer); no voice
  const r = rng(seed), d = out ? 0.7 + 0.25 * r() : 0.55 + 0.2 * r(), L = Math.round(d * sr), n = white(L, r);
  const x = resonate(n, out ? [[750, 2.5, 1], [1600, 3, 0.6], [2600, 4, 0.25]] : [[1200, 2.5, 1], [2500, 3, 0.7], [3800, 4, 0.3]], sr);
  for (let i = 0; i < L; i++) { const t = i / L; x[i] *= Math.sin(Math.PI * Math.min(1, out ? t * 1.15 : t)) ** (out ? 1.4 : 1); }
  return normalize(fadeEdges(x, sr), 0.6);
}
export function cloth(sr, seed) { const r = rng(seed), L = Math.round((0.08 + 0.08 * r()) * sr), x = white(L, r); let am = 0; for (let i = 0; i < L; i++) { if (i % 48 === 0) am = r() ** 2; x[i] *= am * Math.sin(Math.PI * i / L); } filt(x, 'bp', 2400, 0.6, sr); return normalize(fadeEdges(x, sr), 0.6); }

// ---- the walker (placeholder for a future zombie): heavy dragged steps, a low groan
export function scuff(sr, seed) {
  const r = rng(seed), d = 0.45 + 0.25 * r(), x = new Float32Array(Math.round(d * sr));
  thump(x, sr, r, 0, 0.08, 140, 1); const y = new Float32Array(x.length); crackles(y, sr, r, 70, 0.02, d - 0.05, 0.7, [0.4, 2]);
  filt(y, 'bp', 1500, 0.5, sr); for (let i = 0; i < x.length; i++) x[i] += y[i] * (1 - 0.6 * i / x.length);
  return normalize(fadeEdges(x, sr), 0.9);
}
export function groan(sr, seed) { // a glottal pulse train with jitter through 'uh' formants, with breath
  const r = rng(seed), d = 1.0 + 1.4 * r(), L = Math.round(d * sr), x = new Float32Array(L), f0 = 72 + 35 * r();
  let next = 0;
  for (let i = 0; i < L; i++) if (i >= next) { const t = i / L; x[i] = Math.sin(Math.PI * Math.min(1, t * 1.3)) ** 0.8 * (0.8 + 0.4 * r()); next = i + Math.round(sr / (f0 * (1 - 0.15 * t) * (1 + 0.04 * (r() - 0.5)))); }
  const y = resonate(x, [[560 + 80 * r(), 6, 1], [980 + 120 * r(), 8, 0.6], [2450, 10, 0.25], [120, 2, 0.6]], sr);
  const n = white(L, r); filt(n, 'bp', 900, 0.8, sr); for (let i = 0; i < L; i++) y[i] += n[i] * 0.25 * Math.sin(Math.PI * i / L);
  return normalize(fadeEdges(filt(y, 'lp', 2800, 0.7, sr), sr, 0.05, 0.2), 0.85);
}

// ---- rain (the renderer has no rain yet: these are driven by the sound panel's rain control)
export function rainLeaves(sr, seed) {
  return loop(Math.round(4 * sr), Math.round(0.3 * sr), (n) => { const r = rng(seed), x = new Float32Array(n); for (let i = 0; i < n;) { grain(x, i, sr * (0.0002 + 0.0008 * r()), 0.1 + 0.9 * r() ** 4, r); i += Math.max(1, Math.round(-Math.log(1 - r() * 0.999) * sr / 2600)); }
    filt(x, 'hp', 1800, 0.7, sr); const h = pink(n, r); for (let i = 0; i < n; i++) x[i] += h[i] * 0.15; return normalize(filt(x, 'lp', 11000, 0.7, sr), 0.5); });
}
export function rainGround(sr, seed) {
  return loop(Math.round(4 * sr), Math.round(0.3 * sr), (n) => { const r = rng(seed), x = new Float32Array(n); for (let i = 0; i < n;) { grain(x, i, sr * (0.0006 + 0.002 * r()), 0.1 + 0.9 * r() ** 3, r); i += Math.max(1, Math.round(-Math.log(1 - r() * 0.999) * sr / 1300)); }
    filt(x, 'bp', 1400, 0.5, sr); const h = pink(n, r); filt(h, 'lp', 1200, 0.7, sr); for (let i = 0; i < n; i++) x[i] += h[i] * 0.3; return normalize(x, 0.5); });
}
export function drip(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.12 * sr)), a = 900 + 700 * r(); let ph = 0; for (let i = 0; i < x.length; i++) { const t = i / sr; ph += TAU * a * (1 + Math.min(1, t / 0.015)) / sr; x[i] = Math.sin(ph) * Math.exp(-t / 0.03); } grain(x, 0, sr * 0.0006, 0.5, r); return normalize(fadeEdges(x, sr, 0.0003, 0.01), 0.8); }

// ---- room responses (stereo: [left, right]): early reflections off trunks or walls, then a darkening diffuse tail
export function impulse(sr, kind, seed = 11) {
  const P = { forest: { rt: 0.9, len: 1.2, taps: 34, tapEnd: 0.07, lp0: 8000, lp1: 1500, early: 0.55 }, cave: { rt: 2.6, len: 2.8, taps: 60, tapEnd: 0.05, lp0: 5000, lp1: 600, early: 0.7 },
    structure: { rt: 1.1, len: 1.4, taps: 40, tapEnd: 0.04, lp0: 9000, lp1: 2200, early: 0.8, flutter: 0.009 } }[kind] || null;
  const p = P || { rt: 0.9, len: 1.2, taps: 34, tapEnd: 0.07, lp0: 8000, lp1: 1500, early: 0.55 };
  const L = Math.round(p.len * sr), ch = [0, 1].map((c) => {
    const r = rng(seed * 7 + c * 101), x = new Float32Array(L), tau = p.rt / 6.9;
    let y = 0; for (let i = 0; i < L; i++) { const t = i / sr, cut = lerp(p.lp0, p.lp1, Math.min(1, t / p.len)), a = 1 - Math.exp(-TAU * cut / sr); y += a * ((r() * 2 - 1) - y); x[i] = y * Math.exp(-t / tau) * Math.min(1, t / 0.02) * 0.5; }
    for (let k = 0; k < p.taps; k++) { const t = 0.003 + (p.tapEnd - 0.003) * r() ** 1.5, at = Math.round(t * sr); x[at] += p.early * (0.3 + 0.7 * r()) * (1 - t / p.tapEnd * 0.6) * (r() < 0.5 ? -1 : 1); }
    if (p.flutter) for (let t = p.flutter, a = 0.5; t < 0.3; t += p.flutter, a *= 0.82) x[Math.round(t * sr)] += a * (c ? -1 : 1);
    return x;
  });
  let e = 0; for (const x of ch) for (let i = 0; i < L; i++) e += x[i] * x[i];
  const k = 1 / Math.sqrt(e / 2 + 1e-9); for (const x of ch) for (let i = 0; i < L; i++) x[i] *= k * 0.5;
  return ch;
}

// ---- the bank: name -> [variants]. Built in slices (an await between assets) so a headset frame is never held long.
export const BANK = [
  ['roar', 3, windRoar], ['rustle', 3, leafRustle], ['crickets', 2, cricketChorus], ['cricket', 3, cricketNear], ['hoppers', 2, grasshoppers],
  ['warbler', 6, warblerSong], ['thrush', 5, thrushSong], ['wren', 4, wrenSong], ['dove', 3, doveCoo], ['owl', 3, owlHoot], ['jay', 3, jayCall],
  ['chip', 4, alarmChip], ['flutter', 4, wingFlutter], ['drum', 3, woodpeckerDrum], ['creak', 5, creak],
  ['step_litter', 6, (sr, s) => footstep(sr, s, 'litter')], ['step_dirt', 6, (sr, s) => footstep(sr, s, 'dirt')], ['step_moss', 4, (sr, s) => footstep(sr, s, 'moss')],
  ['step_grass', 4, (sr, s) => footstep(sr, s, 'grass')], ['step_needles', 4, (sr, s) => footstep(sr, s, 'needles')], ['brush', 4, brush], ['snap', 4, snap],
  ['inhale', 3, (sr, s) => breath(sr, s, false)], ['exhale', 3, (sr, s) => breath(sr, s, true)], ['cloth', 4, cloth],
  ['scuff', 4, scuff], ['groan', 4, groan], ['rainLeaves', 2, rainLeaves], ['rainGround', 2, rainGround], ['drip', 6, drip],
];
// ---- the Zombie Lab's extra sounds (built only when the Zombie Lab asks for them; the Forest Walk bank is unchanged)
export function gunshot(sr, seed) { // a handgun: the muzzle blast's crack, a low boom, the action's metal, a few early reflections
  const r = rng(seed), x = new Float32Array(Math.round(0.6 * sr));
  grain(x, 0, sr * 0.0009, 4, r); grain(x, Math.round(0.0004 * sr), sr * 0.0025, 2.2, r);
  thump(x, sr, r, 0, 0.11, 160 + 40 * r(), 2.4); thump(x, sr, r, 0.002, 0.05, 900, 1.1);
  const m = new Float32Array(x.length); grain(m, Math.round(0.018 * sr), sr * 0.0008, 0.7, r); grain(m, Math.round(0.052 * sr), sr * 0.0008, 0.5, r);
  const ring = resonate(m, [[3100 + 400 * r(), 30, 1], [5200 + 500 * r(), 40, 0.6]], sr);
  for (let k = 0; k < 6; k++) { const at = Math.round((0.02 + 0.09 * r()) * sr), g = 0.35 * (1 - k / 7); for (let i = 0; i < 300 && at + i < x.length; i++) x[at + i] += x[i] * g * 0.4; }
  for (let i = 0; i < x.length; i++) x[i] += ring[i] * 0.25;
  return normalize(fadeEdges(filt(x, 'lp', 9000, 0.7, sr), sr, 0.0002, 0.15), 0.98);
}
export function dryFire(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.08 * sr)); grain(x, 0, sr * 0.0006, 1, r); const y = resonate(x, [[2600 + 300 * r(), 25, 1], [4700, 30, 0.5]], sr); return normalize(fadeEdges(y, sr, 0.0002, 0.02), 0.7); }
export function reloadClack(sr, seed) { // magazine out, a pause, magazine in, the slide
  const r = rng(seed), x = new Float32Array(Math.round(0.9 * sr));
  for (const [t, a] of [[0.02, 0.6], [0.45, 1], [0.47, 0.5], [0.72, 0.9], [0.76, 0.7]]) grain(x, Math.round((t + 0.01 * r()) * sr), sr * 0.0008, a, r);
  const y = resonate(x, [[1800 + 200 * r(), 18, 1], [3600 + 300 * r(), 25, 0.6], [700, 10, 0.4]], sr);
  return normalize(fadeEdges(y, sr, 0.0002, 0.05), 0.75);
}
// the zombies' own call (heard nowhere else in the forest): a dissonant howl, two voices a semitone and a half apart
// that rise into a strained cry and break down into a rattling moan, with a breathy rasp and a hollow throat
export function zombieWail(sr, seed) {
  const r = rng(seed), d = 2.2 + 0.8 * r(), L = Math.round(d * sr), x = new Float32Array(L), f0 = 150 + 50 * r();
  for (const [k, amp] of [[1, 1], [1.09, 0.8], [0.5, 0.35]]) { let ph = 0;
    for (let i = 0; i < L; i++) { const t = i / L, bend = t < 0.35 ? 1 + 1.4 * (t / 0.35) ** 1.5 : 2.4 - 1.9 * ((t - 0.35) / 0.65) ** 0.7, vib = 1 + 0.03 * Math.sin(i / sr * 6.283 * (5.5 + 3 * t)) + 0.02 * (r() - 0.5);
      ph += 6.283 * f0 * k * bend * vib / sr; const saw = (ph / 6.283 % 1) * 2 - 1, env = Math.min(1, t / 0.08) * Math.min(1, (1 - t) / 0.25);
      x[i] += amp * env * (saw * 0.7 + Math.sin(ph) * 0.3) * (t > 0.55 ? 0.6 + 0.4 * (Math.sin(i / sr * 6.283 * 23) > 0 ? 1 : 0.2) : 1); } } // the rattle as it breaks
  const y = resonate(x, [[650 + 120 * r(), 4, 1], [1100 + 150 * r(), 5, 0.8], [2500 + 300 * r(), 7, 0.5], [3400, 9, 0.3]], sr), n = white(L, r); filt(n, 'bp', 2200, 0.5, sr);
  for (let i = 0; i < L; i++) { const t = i / L; y[i] = y[i] * 0.8 + x[i] * 0.15 + n[i] * 0.35 * Math.sin(Math.PI * t) ** 2; }
  return normalize(fadeEdges(filt(y, 'lp', 5200, 0.7, sr), sr, 0.02, 0.3), 0.95);
}
// dread: an 8 s seamless loop under a level (its volume rises with the level's time): two low drones beating against
// each other, a slow heartbeat, a thin metallic whine that swells and fades. Every period divides 8 s, so it loops clean.
export function dread(sr, seed) {
  const TAU = 2 * Math.PI, r = rng(seed), T = 8, L = Math.round(T * sr), x = new Float32Array(L), F = (f) => Math.round(f * T) / T;
  const fa = F(55), fb = F(58.3), fw = F(1864), fw2 = F(1977);
  for (let i = 0; i < L; i++) { const t = i / sr, sw = 0.5 - 0.5 * Math.cos(TAU * t / T);
    x[i] = 0.5 * Math.sin(TAU * fa * t) + 0.45 * Math.sin(TAU * fb * t + 1) + 0.15 * Math.sin(TAU * 2 * fb * t) + 0.04 * sw * sw * (Math.sin(TAU * fw * t) + Math.sin(TAU * fw2 * t)); }
  for (let b = 0; b < 7; b++) for (const [o, a] of [[0, 1], [0.24, 0.6]]) { const s0 = Math.round((b * T / 7 + o) * sr); for (let i = 0; i < 0.18 * sr; i++) { const t = i / sr; x[(s0 + i) % L] += a * 0.9 * Math.sin(TAU * (48 - 60 * t) * t) * Math.exp(-t * 22); } }
  const N = Math.round(0.5 * sr), n = white(L + N, r); filt(n, 'lp', 180, 0.7, sr); // the rumble: its head crossfaded with its overrun, so it wraps without a seam
  for (let i = 0; i < L; i++) x[i] += 0.25 * (i < N ? n[i] * (i / N) + n[L + i] * (1 - i / N) : n[i]);
  return normalize(x, 0.8);
}
// the reload in three parts, played in time with the reload (player.js): magazine out, magazine in, the slide racked
export function magOut(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.25 * sr)); grain(x, 0, sr * 0.0007, 0.8, r); grain(x, Math.round(0.035 * sr), sr * 0.0012, 0.5, r); const n = white(Math.round(0.12 * sr), r); filt(n, 'bp', 2400, 1.2, sr); for (let i = 0; i < n.length; i++) x[Math.round(0.04 * sr) + i] += n[i] * 0.12 * Math.exp(-i / (0.03 * sr));
  return normalize(fadeEdges(resonate(x, [[1500 + 200 * r(), 16, 1], [3300 + 300 * r(), 22, 0.5]], sr), sr, 0.0002, 0.04), 0.7); }
export function magIn(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.22 * sr)); grain(x, 0, sr * 0.0006, 1, r); grain(x, Math.round((0.018 + 0.006 * r()) * sr), sr * 0.0005, 0.9, r); thump(x, sr, r, 0, 0.03, 320, 0.5);
  return normalize(fadeEdges(resonate(x, [[2000 + 200 * r(), 20, 1], [4200 + 300 * r(), 28, 0.6], [800, 10, 0.3]], sr), sr, 0.0002, 0.04), 0.85); }
export function slideRack(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.3 * sr)); grain(x, 0, sr * 0.0008, 0.7, r); const n = white(Math.round(0.05 * sr), r); filt(n, 'bp', 3000, 1, sr); for (let i = 0; i < n.length; i++) x[i] += n[i] * 0.2; grain(x, Math.round((0.075 + 0.01 * r()) * sr), sr * 0.0006, 1, r);
  return normalize(fadeEdges(resonate(x, [[2500 + 300 * r(), 24, 1], [5200 + 400 * r(), 34, 0.6], [1100, 12, 0.4]], sr), sr, 0.0002, 0.06), 0.9); }
export function ammoPick(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.35 * sr)); for (let k = 0; k < 7; k++) grain(x, Math.round((0.01 + 0.2 * r()) * sr), sr * 0.0004, 0.4 + 0.6 * r(), r);
  return normalize(fadeEdges(resonate(x, [[3800 + 500 * r(), 40, 1], [6200 + 500 * r(), 50, 0.7], [2300, 30, 0.4]], sr), sr, 0.0002, 0.05), 0.75); }
export function hitFlesh(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.18 * sr)); thump(x, sr, r, 0, 0.06, 240 + 80 * r(), 1); const n = white(Math.round(0.08 * sr), r); filt(n, 'bp', 700, 0.9, sr); for (let i = 0; i < n.length; i++) x[i] += n[i] * 0.4 * Math.exp(-i / (0.02 * sr)); return normalize(fadeEdges(x, sr, 0.0005, 0.04), 0.85); }
export function hitWood(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.3 * sr)); grain(x, 0, sr * 0.001, 2, r); const y = resonate(Float32Array.from(x), [[420 + 160 * r(), 10, 1], [1150 + 300 * r(), 14, 0.5]], sr); const c = new Float32Array(x.length); crackles(c, sr, r, 14, 0.005, 0.08, 0.5); filt(c, 'hp', 1800, 0.7, sr); for (let i = 0; i < x.length; i++) x[i] += y[i] * 0.7 + c[i]; return normalize(fadeEdges(x, sr, 0.0002, 0.05), 0.85); }
export function zombieAttack(sr, seed) { // a rasping snarl: a faster, rougher groan with a breathy rush
  const r = rng(seed), d = 0.55 + 0.35 * r(), L = Math.round(d * sr), x = new Float32Array(L), f0 = 120 + 40 * r(); let next = 0;
  for (let i = 0; i < L; i++) if (i >= next) { const t = i / L; x[i] = Math.sin(Math.PI * Math.min(1, t * 2)) * (0.6 + 0.8 * r()); next = i + Math.round(sr / (f0 * (1 + 0.25 * t) * (1 + 0.12 * (r() - 0.5)))); }
  const y = resonate(x, [[700 + 100 * r(), 5, 1], [1200 + 150 * r(), 6, 0.7], [2600, 8, 0.35]], sr); const n = white(L, r); filt(n, 'bp', 1600, 0.6, sr);
  for (let i = 0; i < L; i++) y[i] += n[i] * 0.5 * Math.sin(Math.PI * i / L);
  return normalize(fadeEdges(filt(y, 'lp', 4000, 0.7, sr), sr, 0.01, 0.08), 0.9);
}
export function zombieFall(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.8 * sr)); thump(x, sr, r, 0, 0.12, 120, 1); thump(x, sr, r, 0.18 + 0.05 * r(), 0.1, 150, 0.7); const y = new Float32Array(x.length); crackles(y, sr, r, 60, 0.0, 0.45, 0.5, [0.4, 2]); filt(y, 'bp', 1400, 0.6, sr); for (let i = 0; i < x.length; i++) x[i] += y[i]; return normalize(fadeEdges(x, sr, 0.001, 0.1), 0.85); }
export function hurt(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.35 * sr)); thump(x, sr, r, 0, 0.09, 200, 1); const b = breath(sr, seed + 3, true); for (let i = 0; i < x.length && i < b.length; i++) x[i] += b[i] * 0.6 * Math.exp(-i / (0.12 * sr)); return normalize(fadeEdges(x, sr, 0.001, 0.05), 0.8); }
// the arcade's kill sounds (Arcade Campaign and Zombie Lab): a kill is a wet, heavy crunch; a headshot a sharp pop and a spray;
// a run of quick kills a bright struck-metal ring (played faster, so higher, the longer the run)
export function killCrunch(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.5 * sr));
  thump(x, sr, r, 0, 0.09, 180 + 40 * r(), 1.3); thump(x, sr, r, 0.012, 0.05, 520, 0.6);
  const c = new Float32Array(x.length); crackles(c, sr, r, 70, 0.0, 0.12, 0.9, [0.2, 1.2]); filt(c, 'bp', 1900 + 400 * r(), 0.7, sr); // bone
  const n = white(Math.round(0.3 * sr), r); for (let i = 0; i < n.length; i++) { const t = i / sr; n[i] *= Math.exp(-t / 0.08) * (0.6 + 0.4 * Math.sin(t * 6.283 * (30 + 50 * r()))); } filt(n, 'lp', 900, 1.4, sr); // the squelch
  for (let i = 0; i < x.length; i++) x[i] += c[i] * 0.9 + (i < n.length ? n[i] * 1.1 : 0);
  return normalize(fadeEdges(x, sr, 0.0003, 0.12), 0.95); }
export function headPop(sr, seed) { const r = rng(seed), x = new Float32Array(Math.round(0.6 * sr));
  grain(x, 0, sr * 0.0012, 3, r); thump(x, sr, r, 0, 0.05, 900 + 200 * r(), 1.2); thump(x, sr, r, 0.004, 0.12, 150, 0.9);
  const c = new Float32Array(x.length); crackles(c, sr, r, 50, 0.0, 0.08, 1, [0.15, 0.8]); filt(c, 'hp', 1500, 0.7, sr);
  const n = white(Math.round(0.5 * sr), r); filt(n, 'bp', 2600 + 500 * r(), 0.6, sr); // the spray: a hiss that falls away in spatters
  for (let i = 0; i < n.length; i++) { const t = i / sr; n[i] *= Math.exp(-t / 0.12) * (r() < 0.02 ? 2.5 : 0.7); }
  for (let i = 0; i < x.length; i++) x[i] += c[i] * 0.8 + (i < n.length ? n[i] * 0.55 : 0);
  return normalize(fadeEdges(x, sr, 0.0002, 0.15), 0.98); }
export function comboRing(sr, seed) { const r = rng(seed), L = Math.round(1.1 * sr), x = new Float32Array(L), f0 = 880;
  for (const [k, a, dk] of [[1, 1, 0.35], [2.76, 0.5, 0.18], [5.4, 0.3, 0.08], [1.5, 0.35, 0.25]]) { let ph = r() * 6.283; for (let i = 0; i < L; i++) { const t = i / sr; ph += 6.283 * f0 * k / sr; x[i] += a * Math.sin(ph) * Math.exp(-t / dk) * Math.min(1, t / 0.002); } }
  grain(x, 0, sr * 0.0008, 0.6, r); return normalize(fadeEdges(x, sr, 0.0002, 0.2), 0.7); }
export const ZBANK = [['shot', 3, gunshot], ['dry', 2, dryFire], ['reload', 2, reloadClack], ['mag_out', 2, magOut], ['mag_in', 2, magIn], ['slide', 2, slideRack], ['ammo', 2, ammoPick], ['wail', 4, zombieWail], ['dread', 1, dread], ['hit_flesh', 3, hitFlesh], ['hit_wood', 3, hitWood], ['zattack', 3, zombieAttack], ['zdeath', 2, zombieFall], ['hurt', 2, hurt], ['zkill', 3, killCrunch], ['zhead', 3, headPop], ['combo', 1, comboRing]];
export const bankList = (extra) => (extra === 'zombie' ? [...BANK, ...ZBANK] : BANK);
// in a worker when possible (no main-thread work at all), else on the main thread in slices of ~6 ms
export function buildBankWorker(sr, onProgress, extra = '') {
  return new Promise((resolve, reject) => {
    let w; try { w = new Worker(new URL('./synthworker.js', import.meta.url), { type: 'module' }); } catch (e) { reject(e); return; }
    const out = {}; let samples = 0, count = 0;
    w.onmessage = (e) => { const d = e.data; if (d.done) { w.terminate(); resolve({ bank: out, ms: d.ms, samples, count, worker: true }); return; }
      (out[d.name] = out[d.name] || [])[d.v] = d.a; samples += d.a.length; count++; if (onProgress) onProgress(d.n, d.total); };
    w.onerror = (e) => { w.terminate(); reject(e); };
    w.postMessage({ sr, extra });
  });
}
export async function buildBank(sr, onProgress, yieldFn = () => new Promise((res) => setTimeout(res, 0)), extra = '') {
  const list = bankList(extra), out = {}, t0 = performance.now(); let n = 0, samples = 0; const total = list.reduce((a, b) => a + b[1], 0);
  for (const [name, count, fn] of list) {
    out[name] = [];
    for (let v = 0; v < count; v++) { const a = fn(sr, (name.length * 7919 + v * 104729) >>> 0); out[name].push(a); samples += a.length; n++; if (onProgress) onProgress(n, total); if (performance.now() - (buildBank.ty || 0) > 6) { await yieldFn(); buildBank.ty = performance.now(); } }
  }
  return { bank: out, ms: performance.now() - t0, samples, count: n };
}
