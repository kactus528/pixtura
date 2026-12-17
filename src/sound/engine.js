// Atmospheric sound (experiment, off by default): the Web Audio side. Nothing here exists until the system is switched
// on (no AudioContext, no buffers, no ticks); switching it off closes the AudioContext and drops everything, so it costs
// nothing at all while off. The renderer is never touched: the engine only reads the scene description, the clock, the
// sliders (hour, wind, overcast, snow) and the listener's pose.
//
// Signal graph
//   one-shots   pooled HRTF voices (default 8): source -> gain -> low-pass (foliage, terrain, air) -> HRTF panner -> bus
//               each voice also sends to the shared reverb. A new sound that would be inaudible (below the masking of
//               the wind and the floor) is virtualised: it still happens in the ecosystem, it just is not played. When
//               all voices are busy the quietest is replaced, or the new one is virtualised.
//   beds        4 world-anchored directions (north, east, south, west, 12 m from the listener; equal-power panners) carry
//               the wind in the canopy, leaf rustle, the insect chorus and rain, each at the level of what lies that
//               way (baked sectors) and of what the creatures there are doing. Layers that are silent stop their sources.
//   player      footsteps, brush and snaps from the feet (an HRTF panner below the head), breath and clothing in the head.
//   reverb      one convolver with a forest response; its level and brightness follow the stand around the listener.
// Update rates: listener every frame; player, moving voices and the creatures' time wheel at 20 Hz; beds, zone, insects
// and weather at 5 Hz. Creature hearing is event-driven (see grammar.js).
import { buildBank, buildBankWorker, impulse, rng } from './synth.js';
import { bakeAcoustics, propagate, cellOf, ZONES } from './acoustics.js';
import { Ecosystem, SPECIES } from './grammar.js';
import { Gait } from './gait.js';
import { understoryFor } from '../battlefield.js';
import { WIND_DIR } from '../ecology.js';

export const ATMO_DEFAULTS = { volume: 0.8, env: 1, creatures: 1, player: 1, weapon: 1, zombie: 1, rain: 0, walker: false, voices: 8, reverb: true, birds: true, insects: true, wind: true, steps: true, seed: 7 };
const REF = 80; // dB SPL that maps to 0 dBFS (before the master volume): a quiet forest (~40 dB) plays near -40 dBFS
// reverb send: the direct sound falls as 1/d (panner), the diffuse field under trees much more slowly (~d^-0.55)
const sendFor = (d, on) => (on ? 0.35 * Math.max(1, d) ** -0.55 : 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dbg = (db) => 10 ** ((db - REF) / 20);
const SECT = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // world directions of the 4 beds

export class Atmosphere {
  constructor(cfg = {}) {
    this.cfg = { ...ATMO_DEFAULTS, ...cfg }; this.state = 'off'; this.status = 'off'; this.gen = 0;
    this.yieldFn = () => new Promise((res) => setTimeout(res, 0));
    this.override = {}; // the Atmosphere check: { hour, wind } for sound-only sweeps
  }
  get on() { return this.state === 'on' || this.state === 'loading' || this.state === 'paused'; }
  // ---- a shared world (the Zombie Lab): the world owns the bake, the ecosystem, the player's gait and the clock; the
  // engine only renders sound for it. Without a world (the Forest Walk) everything below works exactly as before.
  attach(world) { this.world = world; if (this.state === 'on' || this.state === 'paused') this.rebake(world.S || {}); }
  detach() { const w = this.world; this.world = null; if (w && w.sink === this) w.sink = null; if (this.A && (this.state === 'on' || this.state === 'paused')) this.rebake(this.lastS || {}); }
  et(t) { return this.world ? this.world.now : t; } // the ecosystem's clock
  etime() { return this.ctx ? this.et(this.ctx.currentTime) : 0; }
  // ---- lifecycle
  enable(scene, R, S, ctxIn) { // call from a user gesture (creates and resumes the AudioContext synchronously)
    if (this.on) return this.ready;
    if (!scene || !scene.bf || (scene.bf.layout !== 'forest' && scene.bf.layout !== 'village' && scene.bf.layout !== 'woods' && scene.bf.stage !== 'ravine')) { this.status = 'Atmospheric sound runs in the Forest Walk.'; return Promise.resolve(false); }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!ctxIn && !AC) { this.status = 'Web Audio is not available in this browser.'; return Promise.resolve(false); }
    this.ctx = ctxIn || new AC({ latencyHint: 'interactive' }); this.offline = !!ctxIn && typeof ctxIn.startRendering === 'function';
    if (!this.offline && this.ctx.resume) this.ctx.resume().catch(() => {});
    this.state = 'loading'; const g = ++this.gen;
    this.ready = this.load(scene, R, S, g).catch((e) => { if (g === this.gen) { this.state = 'error'; this.status = 'Sound failed: ' + (e && e.message || e); console.error(e); } return false; });
    return this.ready;
  }
  async load(scene, R, S, g) {
    const sr = this.ctx.sampleRate, t0 = performance.now();
    if (this.raw && this.cfg.zombie && !this.raw.bank.shot) this.raw = null; // the Zombie Lab's extra sounds: build the bank again with them
    if (!this.raw || this.rawSr !== sr) { this.status = 'preparing sounds…'; const prog = (n, tot) => { this.status = `preparing sounds ${n}/${tot}`; };
      const extra = this.cfg.zombie ? 'zombie' : '';
      this.raw = this.offline ? null : await buildBankWorker(sr, prog, extra).catch(() => null); // a worker: nothing on the main thread
      if (!this.raw) this.raw = await buildBank(sr, prog, this.yieldFn, extra);
      this.rawSr = sr; }
    if (g !== this.gen) return false;
    this.buf = {}; let bytes = 0;
    for (const [name, list] of Object.entries(this.raw.bank)) this.buf[name] = list.map((a) => {
      const b = new AudioBuffer({ length: a.length, sampleRate: sr, numberOfChannels: 1 }); b.copyToChannel(a, 0); bytes += a.length * 4;
      let s = 0, c = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > 0.02) { s += a[i] * a[i]; c++; } b.k = 1 / Math.sqrt(s / Math.max(1, c) + 1e-9); // gain for a level stated as the active RMS
      return b;
    });
    this.bytes = bytes; this.status = 'baking the forest’s acoustics…'; await this.yieldFn();
    this.scene = scene; this.R = R; this.rebake(S);
    if (g !== this.gen) return false;
    this.graph();
    this.loadMs = performance.now() - t0; this.state = 'on'; this.status = 'on';
    return true;
  }
  rebake(S) {
    this.lastS = S;
    if (this.world) { // the world's bake and ecosystem; the world plays through this engine while it is on
      const W = this.world; this.A = W.A; this.pop = W.pop; this.bakeMs = W.bakeMs; this.eco = W.eco; W.sink = this;
    } else {
      const bf = this.scene.bf, pop = Math.min(S.population || bf.population, bf.trees.length), R = this.R;
      let ug = R && R.ugData; if (!ug || !ug.fields || !String(ug.sig).endsWith(',' + pop + ']')) ug = understoryFor(bf);
      this.A = bakeAcoustics(bf, ug, pop); this.pop = pop; this.bakeMs = this.A.ms;
      this.eco = new Ecosystem(this.A, { play: (n, p, db, o) => this.play(n, p, db, o), listener: () => this.Lpos }, { seed: this.cfg.seed, walker: this.cfg.walker });
    }
    this.r = rng(this.cfg.seed * 31 + 5); this.Lpos = this.Lpos || [0, 2, 0];
    this.gait = new Gait({ A: this.A, eco: () => this.eco, r: () => this.r(), feet: (n, db, rate) => this.playFeet(n, db, rate), head: (n, db, rate) => this.playHead(n, db, rate), st: null, cfg: this.cfg });
    this.pl = this.gait.pl;
    this.st = { plays: 0, virt: 0, dropped: 0, stolen: 0, creaks: 0, drips: 0, teleports: 0, tick: [], fastMs: [], slowMs: [], zone: -1, zoneChanges: 0, maxVoices: 0, maxStep: 0 };
    this.gait.o.st = this.st;
    this.dripMem = 0;
  }
  graph() {
    const c = this.ctx, mk = (f) => f(), cfg = this.cfg;
    this.master = c.createGain(); this.master.gain.value = cfg.volume;
    this.lim = c.createDynamicsCompressor(); Object.assign(this.lim, {}); this.lim.threshold.value = -4; this.lim.knee.value = 0; this.lim.ratio.value = 20; this.lim.attack.value = 0.002; this.lim.release.value = 0.15;
    this.master.connect(this.lim).connect(c.destination);
    this.encl = 0; this.bus = {}; for (const k of ['env', 'creatures', 'player', 'weapon', 'zombie']) { const b = c.createGain(); b.gain.value = cfg[k]; b.connect(this.master); this.bus[k] = b; }
    // reverb
    this.revIn = c.createGain(); this.conv = c.createConvolver(); this.conv.normalize = false;
    const ir = impulse(c.sampleRate, 'forest'), irb = new AudioBuffer({ length: ir[0].length, sampleRate: c.sampleRate, numberOfChannels: 2 }); irb.copyToChannel(ir[0], 0); irb.copyToChannel(ir[1], 1); this.conv.buffer = irb;
    this.revLP = c.createBiquadFilter(); this.revLP.type = 'lowpass'; this.revLP.frequency.value = 5000; this.revOut = c.createGain(); this.revOut.gain.value = 0.2;
    this.revIn.connect(this.conv).connect(this.revLP).connect(this.revOut).connect(this.master);
    // beds: 4 world directions, each a set of layers that start and stop with their level
    this.beds = SECT.map((d, s) => {
      const pan = c.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0; pan.refDistance = 1; pan.connect(this.bus.env);
      const layer = (name, v, filter) => { const g = c.createGain(); g.gain.value = 0; let f = null; if (filter) { f = c.createBiquadFilter(); Object.assign(f, {}); f.type = filter[0]; f.frequency.value = filter[1]; f.Q.value = filter[2]; f.connect(g); } g.connect(pan); return { name, buf: this.buf[name][v % this.buf[name].length], g, f, src: null, lvl: 0, quiet: 0, rate: 1 }; };
      return { d, pan, L: { roar: layer('roar', s, ['bandpass', 400, 0.7]), rustle: layer('rustle', s + 1, ['highpass', 1500, 0.7]), crickets: layer('crickets', s), hoppers: layer('hoppers', s + 1), rainLeaves: layer('rainLeaves', s), rainGround: layer('rainGround', s + 1) } };
    });
    // voices
    this.voices = []; this.setVoices(cfg.voices);
    const P = (model) => { const p = c.createPanner(); p.panningModel = model; p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 1; p.maxDistance = 10000; return p; };
    this.feet = { g: c.createGain(), pan: P('HRTF'), send: c.createGain() }; this.feet.g.connect(this.feet.pan).connect(this.bus.player); this.feet.g.connect(this.feet.send).connect(this.revIn); this.feet.send.gain.value = 0.2;
    this.head = c.createGain(); this.head.connect(this.bus.player);
    this.P = P; void mk;
  }
  setVoices(n) {
    this.cfg.voices = n; const c = this.ctx; if (!c || !this.voices) return;
    while (this.voices.filter((v) => !v.retired).length < n) {
      const v = { g: c.createGain(), lp: c.createBiquadFilter(), pan: c.createPanner(), send: c.createGain(), src: null, end: 0, prio: -1e9, bus: null };
      v.lp.type = 'lowpass'; v.pan.panningModel = 'HRTF'; v.pan.distanceModel = 'inverse'; v.pan.refDistance = 1; v.pan.rolloffFactor = 1; v.pan.maxDistance = 10000;
      v.g.connect(v.lp).connect(v.pan); v.lp.connect(v.send).connect(this.revIn); this.voices.push(v);
    }
    let extra = this.voices.filter((v) => !v.retired).length - n; for (const v of this.voices) if (extra > 0 && !v.retired) { v.retired = true; extra--; }
  }
  reset() { // new creatures in the same forest (the panel's reset)
    if (!this.A) return; if (this.world) { this.world.resetCreatures(); this.eco = this.world.eco; return; } this.eco = new Ecosystem(this.A, { play: (n, p, db, o) => this.play(n, p, db, o), listener: () => this.Lpos }, { seed: (this.cfg.seed = this.cfg.seed + 1), walker: this.cfg.walker });
  }
  disable() { // stop everything: close the context, drop the graph, the ecosystem and the sound bank
    this.gen++; const c = this.ctx; this.state = 'off'; this.status = 'off';
    if (c && !this.offline && c.close) c.close().catch(() => {});
    this.ctx = null; this.voices = null; this.beds = null; this.eco = null; this.A = null; this.buf = null; this.raw = null; this.feet = null;
  }
  // between two Arcade Campaign stages: stop this forest's sound but keep the audio context (it may only be resumed in a
  // user gesture, and the next stage starts from a trigger press in the headset) and the sound bank; enable(scene, R, S,
  // the returned context) bakes the next stage's forest
  // enclosure 0 (open air) .. 1 (inside rock, the ravine's cave): the outdoor beds and the creatures fall away, the room
  // reverb grows. Set each frame by the campaign; smoothed here so it never steps.
  enclose(k) {
    const c = this.ctx; if (!c || !this.bus || this.state !== 'on') return; k = Math.max(0, Math.min(1, k)); if (Math.abs(k - (this.encl ?? 0)) < 0.01) return; this.encl = k;
    const t = c.currentTime, cf = this.cfg;
    this.bus.env.gain.setTargetAtTime(cf.env * (1 - 0.85 * k), t, 0.4); this.bus.creatures.gain.setTargetAtTime(cf.creatures * (1 - 0.9 * k), t, 0.4);
    if (this.revOut) this.revOut.gain.setTargetAtTime(0.2 + 0.55 * k, t, 0.4);
  }
  handOff() {
    const c = this.ctx; if (!c || this.offline || this.state === 'loading') { this.disable(); return null; }
    this.gen++; this.state = 'off'; this.status = 'off';
    this.encl = 0;
    try { this.master.disconnect(); } catch (e) { /* already gone */ }
    this.ctx = null; this.voices = null; this.beds = null; this.eco = null; this.A = null; this.buf = null; this.feet = null;
    return c;
  }
  pause() { if (this.state === 'on') { this.state = 'paused'; if (!this.offline && this.ctx.suspend) this.ctx.suspend().catch(() => {}); } }
  resume() { if (this.state === 'paused') { this.state = 'on'; if (!this.offline && this.ctx.resume) this.ctx.resume().catch(() => {}); } }
  // ---- playing one sound in the world
  play(name, pos, db, opt = {}) {
    if (this.state !== 'on') return null;
    const list = this.buf[name]; if (!list) return null;
    const c = this.ctx, t = c.currentTime + (this.offline ? 0.005 : 0.03), L = this.Lpos, x = pos.x, y = pos.y, z = pos.z;
    const p = propagate(this.A, x, y, z, L[0], L[1], L[2]), Lp = db - 20 * Math.log10(Math.max(1, p.d)) - p.ex;
    this.st.plays++;
    if (Lp < Math.max(8, (this.maskDb || 0) - 10)) { this.st.virt++; return null; }
    const prio = Lp + (opt.prio || 0);
    let v = null, low = null;
    for (const q of this.voices) { if (q.retired) continue; if (q.end <= t) { v = q; break; } if (!low || q.prio < low.prio) low = q; }
    if (!v) { if (!low || low.prio >= prio) { this.st.virt++; this.st.dropped++; return null; } v = low; this.st.stolen++; try { v.g.gain.setTargetAtTime(0, c.currentTime, 0.01); v.src.stop(c.currentTime + 0.05); } catch (e) { /* ended */ } }
    let k = opt.variant ?? Math.floor(this.r() * list.length); if (list.length > 1 && k === v.lastK && v.lastName === name) k = (k + 1) % list.length;
    const buf = list[k], src = c.createBufferSource(), rate = opt.rate || 1; src.buffer = buf; src.playbackRate.value = rate;
    for (const prm of [v.pan.positionX, v.pan.positionY, v.pan.positionZ, v.g.gain, v.lp.frequency, v.send.gain]) prm.cancelScheduledValues(t - 0.001);
    v.pan.positionX.setValueAtTime(x, t); v.pan.positionY.setValueAtTime(y, t); v.pan.positionZ.setValueAtTime(z, t);
    v.g.gain.setValueAtTime(dbg(db) * buf.k * 10 ** (-p.ex / 20), t); v.lp.frequency.setValueAtTime(p.lp, t);
    v.send.gain.setValueAtTime(sendFor(p.d, this.cfg.reverb), t);
    const cat = this.bus[opt.cat] ? opt.cat : 'env'; if (v.bus !== cat) { try { v.pan.disconnect(); } catch (e) { /* none */ } v.pan.connect(this.bus[cat]); v.bus = cat; }
    src.connect(v.g); src.start(t);
    Object.assign(v, { src, end: t + buf.duration / rate, prio, move: opt.move || null, db, name, lastK: k, lastName: name, pos: [x, y, z], who: opt.who || null, ex: p.ex, propT: c.currentTime, propL: L.slice(), t0: t, Lp });
    src.onended = () => { if (v.src === src) v.src = null; };
    return v;
  }
  playFeet(name, db, rate = 1) { const list = this.buf[name], c = this.ctx; if (!list) return; const b = list[Math.floor(this.r() * list.length)], s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = dbg(db) * b.k; s.connect(g).connect(this.feet.g); s.start(c.currentTime + (this.offline ? 0.005 : 0.02)); }
  playHead(name, db, rate = 1) { const list = this.buf[name], c = this.ctx; if (!list) return; const b = list[Math.floor(this.r() * list.length)], s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = dbg(db) * b.k; s.connect(g).connect(this.head); s.start(c.currentTime + (this.offline ? 0.005 : 0.02)); }
  // a looped sound at the head on a bus, its level set from outside (the Zombie Lab's dread); null until the bank has it
  loopHead(name, cat = 'zombie') { const list = this.buf[name], c = this.ctx; if (!list || !c) return null; const b = list[0], s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g).connect(this.bus[cat] || this.head); s.start();
    return { set: (db) => g.gain.setTargetAtTime(db <= 0 ? 0 : dbg(db) * b.k, c.currentTime, 0.4), stop: () => { try { s.stop(); } catch (e) { /* stopped */ } } }; }
  // ---- per frame
  // lis: { pos, fwd, up } in world space (the head); feet: [x, y, z] on the ground when the player stands on it, else null
  tick(lis, feet, S) {
    if (this.state !== 'on') return;
    const t0 = performance.now(), c = this.ctx, t = c.currentTime, Lt = c.listener, p = lis.pos, f = lis.fwd, u = lis.up;
    if (Lt.positionX) { Lt.positionX.value = p[0]; Lt.positionY.value = p[1]; Lt.positionZ.value = p[2]; Lt.forwardX.value = f[0]; Lt.forwardY.value = f[1]; Lt.forwardZ.value = f[2]; Lt.upX.value = u[0]; Lt.upY.value = u[1]; Lt.upZ.value = u[2]; }
    else { Lt.setPosition(p[0], p[1], p[2]); Lt.setOrientation(f[0], f[1], f[2], u[0], u[1], u[2]); }
    this.Lpos = p.slice(); this.Lfwd = f;
    const keep = (a, v) => { a.push(v); if (a.length > 300) a.splice(0, 150); };
    if (!(t - (this.tFast ?? -1) < 0.05)) { const dt = clamp(t - (this.tFast ?? t - 0.05), 0.001, 0.25); this.tFast = t; const a = performance.now(); this.fast(t, dt, feet, S); keep(this.st.fastMs, performance.now() - a); }
    if (!(t - (this.tSlow ?? -1) < 0.2)) { this.tSlow = t; const a = performance.now(); this.slow(t, S); keep(this.st.slowMs, performance.now() - a); }
    const ms = performance.now() - t0, T = this.st.tick; T.push(ms); if (T.length > 600) T.splice(0, 300); this.lastTickMs = ms;
  }
  weather(S) {
    const o = this.override, w = { hour: o.hour ?? S.hour, wind: this.cfg.wind ? o.wind ?? S.wind : 0, overcast: S.overcast || 0, snow: S.snow || 0, rain: this.cfg.rain || 0 };
    this.eco.setWorld(w); this.eco.on.birds = this.cfg.birds; this.eco.on.insects = this.cfg.insects;
    if (this.cfg.walker && !this.eco.walker) this.eco.spawnWalker(this.et(this.ctx.currentTime), this.Lpos); else if (!this.cfg.walker && this.eco.walker) this.eco.walker = null;
    this.eco.on.walker = this.cfg.walker;
    return w;
  }
  fast(t, dt, feet, S) {
    this.player(t, dt, feet);
    if (!this.world) this.eco.tick(t); // with a world, the world ticks its ecosystem on its own clock (sound on or off)
    const c = this.ctx; let busy = 0;
    for (const v of this.voices) { // moving sources follow their path; others refresh their foliage loss when the listener has moved
      if (v.end <= t) continue; busy++;
      if (v.move) { const q = v.move(t + 0.05); v.pan.positionX.linearRampToValueAtTime(q[0], t + 0.05); v.pan.positionY.linearRampToValueAtTime(q[1], t + 0.05); v.pan.positionZ.linearRampToValueAtTime(q[2], t + 0.05); v.pos = q; }
      if (t - v.propT > 0.25 && (v.move || Math.hypot(this.Lpos[0] - v.propL[0], this.Lpos[2] - v.propL[2]) > 1)) {
        const L = this.Lpos, p = propagate(this.A, v.pos[0], v.pos[1], v.pos[2], L[0], L[1], L[2]); v.propT = t; v.propL = L.slice();
        v.g.gain.setTargetAtTime(dbg(v.db) * v.src?.buffer?.k * 10 ** (-p.ex / 20) || 0, t, 0.08); v.lp.frequency.setTargetAtTime(p.lp, t, 0.08); v.send.gain.setTargetAtTime(sendFor(p.d, this.cfg.reverb), t, 0.08); v.ex = p.ex;
      }
    }
    this.busy = busy; this.st.maxVoices = Math.max(this.st.maxVoices, busy);
    for (const b of this.beds) { const L = this.Lpos; b.pan.positionX.setTargetAtTime(L[0] + b.d[0] * 12, t, 0.02); b.pan.positionY.setTargetAtTime(L[1], t, 0.02); b.pan.positionZ.setTargetAtTime(L[2] + b.d[1] * 12, t, 0.02); }
    void c;
  }
  // the player's own sounds, from the movement of the feet (gait.js; with a world, the world's gait makes them)
  player(t, dt, feet) {
    if (this.world) return;
    this.gait.update(t, dt, feet);
    if (feet && this.cfg.steps && this.pl.last) this.placeFeet(feet, t);
  }
  placeFeet(feet, t = this.ctx.currentTime) { if (this.feet) { this.feet.pan.positionX.setTargetAtTime(feet[0], t, 0.02); this.feet.pan.positionY.setTargetAtTime(feet[1] + 0.05, t, 0.02); this.feet.pan.positionZ.setTargetAtTime(feet[2], t, 0.02); } }
  step(t, f, run) { this.gait.step(t, f, run); }
  snap(t = this.ctx.currentTime, f = null, why = 'button') { // a dry stick breaks under the player
    if (this.state !== 'on') return null;
    if (this.world) return this.world.snap(why);
    f = f || (this.pl.last || [this.Lpos[0], this.A.H(this.Lpos[0], this.Lpos[2]), this.Lpos[2]]);
    return this.gait.snap(t, f, why);
  }
  // ---- 5 Hz: weather, wind gusts, insects, rain, creaks, the listener's zone
  slow(t, S) {
    const te = this.et(t), w = this.weather(S), A = this.A, L = this.Lpos, k = cellOf(A, L[0], L[2]), time = S.time || t, r = this.r;
    const z = A.zone[k]; if (z !== this.st.zone) { if (this.st.zone >= 0) this.st.zoneChanges++; this.st.zone = z; }
    this.revOut.gain.setTargetAtTime(this.cfg.reverb ? A.wet[k] : 0, t, 0.5); this.revLP.frequency.setTargetAtTime(A.damp[k], t, 0.5);
    const W = w.wind, gust = (tt) => clamp(0.55 + 0.25 * Math.sin(6.283 * 0.047 * tt + 1) + 0.15 * Math.sin(6.283 * 0.113 * tt + 2.3) + 0.1 * Math.sin(6.283 * 0.29 * tt + 0.4), 0.05, 1.05);
    const ca = this.eco.cricketAct(), ha = this.eco.hopperAct(), cr = this.eco.cricketRate();
    // insects: the chorus from cells farther than 8 m, by direction; nearer calling crickets as their own voices
    const pc = [0, 0, 0, 0], ph = [0, 0, 0, 0];
    if (this.cfg.insects) for (const c of this.eco.insects) {
      const dx = c.x - L[0], dz = c.z - L[2], d = Math.hypot(dx, dz); if (d > 50 || c.silentUntil > te) continue;
      const fol = A.fol[c.k] * d * 0.6 + A.fol[k] * d * 0.4, att = 10 ** (-(20 * Math.log10(Math.max(1, d)) + fol) / 10);
      if (d < 8 && c.cr * ca > 0.12) { if (t >= c.near) { c.near = t + 2.6 + this.r(); this.play('cricket', { x: c.x, y: c.y, z: c.z }, 62, { cat: 'creatures', prio: -8, rate: cr }); } continue; }
      const s = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0);
      pc[s] += c.cr * ca * att * 10 ** (60 / 10); ph[s] += c.gh * ha * att * 10 ** (55 / 10);
    }
    let mask = 0;
    this.dripMem = Math.max(w.rain, this.dripMem * Math.exp(-0.2 / 90));
    this.beds.forEach((b, s) => {
      const d8 = s * 2, sc = (arr) => 0.5 * arr[k * 8 + d8] + 0.25 * arr[k * 8 + ((d8 + 1) & 7)] + 0.25 * arr[k * 8 + ((d8 + 7) & 7)];
      const can = sc(A.secCan), veg = sc(A.secVeg), px = L[0] + b.d[0] * 15, pz = L[2] + b.d[1] * 15;
      const G = gust(time - (px * WIND_DIR[0] + pz * WIND_DIR[2]) / 5); // slow gusts travel downwind across the forest
      const tw = 0.5 + 0.5 * Math.sin((px * 0.8 + pz * 0.6) * 0.7 - time * 2.2); // the trees' visible sway wave (shader windWave)
      const ph2 = (px * WIND_DIR[0] + pz * WIND_DIR[2]) * 0.45 + (-px * WIND_DIR[2] + pz * WIND_DIR[0]) * 0.13, ug = 0.3 + 0.5 * Math.sin(time * 1.3 - ph2) + 0.2 * Math.sin(time * 2.7 - ph2 * 1.9); // the understory's gust wave
      const roarDb = W > 0.02 ? 30 + 24 * Math.min(1.4, W) * (0.4 + 0.6 * G) * (0.6 + 0.4 * tw) + 10 * Math.log10(0.12 + can) : -200;
      const rustDb = W > 0.02 ? 24 + 26 * Math.min(1.4, W) * (0.3 + 0.7 * G) * (0.55 + 0.45 * ug) + 10 * Math.log10(0.08 + 0.7 * can + 0.5 * veg) : -200;
      this.layer(b.L.roar, roarDb, t); b.L.roar.f.frequency.setTargetAtTime(260 + 420 * Math.min(1.4, W) * G, t, 0.4);
      this.layer(b.L.rustle, rustDb, t); b.L.rustle.f.frequency.setTargetAtTime(1100 + 1500 * G * Math.min(1, W), t, 0.4);
      this.layer(b.L.crickets, pc[s] > 0 ? 10 * Math.log10(pc[s]) : -200, t, cr); this.layer(b.L.hoppers, ph[s] > 0 ? 10 * Math.log10(ph[s]) : -200, t);
      const rl = w.rain > 0.01 ? 30 + 24 * w.rain + 10 * Math.log10(0.05 + can) : -200, rg = w.rain > 0.01 ? 27 + 22 * w.rain + 10 * Math.log10(0.25 + 0.9 * (1 - can)) : -200;
      this.layer(b.L.rainLeaves, rl, t); this.layer(b.L.rainGround, rg, t);
      mask += 10 ** (roarDb / 10) + 10 ** (rustDb / 10) + 10 ** (rl / 10) + 10 ** (rg / 10);
      // creaks: strong gusts bend the big trees standing that way
      if (W > 0.3 && G * W > 0.45 && r() < 0.03 * (G * W) ** 2 * 4) {
        const cand = A.near[k].filter((i) => { const tr = A.trees[i], ex = tr.x - L[0], ez = tr.z - L[2]; return ex * b.d[0] + ez * b.d[1] > 0.6 * Math.hypot(ex, ez); });
        if (cand.length) { const tr = A.trees[cand[Math.floor(r() * cand.length)]]; this.play('creak', { x: tr.x, y: tr.y + 2.5 + 3 * r(), z: tr.z }, 58 + 10 * W, { cat: 'env', prio: -2, rate: 0.9 + 0.2 * r() }); this.st.creaks++; }
      }
    });
    this.maskDb = 10 * Math.log10(mask + 1e-12); this.zoneName = ZONES[z];
    // drips under the canopy while it rains, and for a while after
    const dr = this.dripMem * A.canopy[k] * 6 * 0.2;
    for (let n = 0; n < 3 && r() < dr - n; n++) { const a = r() * 6.283, rr = 1 + 4 * r(); this.play('drip', { x: L[0] + Math.cos(a) * rr, y: this.A.H(L[0], L[2]) + 0.3 + 2 * r(), z: L[2] + Math.sin(a) * rr }, 50, { cat: 'env', prio: -6, rate: 0.9 + 0.3 * r() }); this.st.drips++; }
    // population changed: rebake
    if (!this.world && this.scene && Math.min(S.population || 0, this.scene.bf.trees.length) !== this.pop && S.population) { const W2 = this.cfg.walker; this.rebake(S); this.cfg.walker = W2; }
  }
  layer(Ly, db, t, rate) { // a bed layer at a level (dB SPL at the listener); silent layers stop their source after 3 s
    const g = db > -100 ? dbg(db) * Ly.buf.k : 0, c = this.ctx;
    Ly.g.gain.setTargetAtTime(g, t, 0.35); Ly.lvl = g;
    if (rate && Math.abs(rate - Ly.rate) > 0.01) { Ly.rate = rate; if (Ly.src) Ly.src.playbackRate.setTargetAtTime(rate, t, 0.5); }
    if (g > 1e-5) { Ly.quiet = 0; if (!Ly.src) { const s = c.createBufferSource(); s.buffer = Ly.buf; s.loop = true; s.playbackRate.value = Ly.rate; s.connect(Ly.f || Ly.g); s.start(t, this.r() * Ly.buf.duration); Ly.src = s; } }
    else if (Ly.src && (Ly.quiet += 0.2) > 3) { try { Ly.src.stop(); } catch (e) { /* stopped */ } Ly.src = null; }
  }
  // ---- figures for the panel, the HUD and the Atmosphere check
  stats() {
    if (!this.eco) return null;
    const t = this.et(this.ctx.currentTime), e = this.eco, T = this.st.tick, life = e.life(t), w = e.walker;
    const states = {}; for (const b of e.birds) states[b.state === 'idle' && b.alertUntil > t ? 'alert' : b.state] = (states[b.state === 'idle' && b.alertUntil > t ? 'alert' : b.state] || 0) + 1;
    const beds = this.beds.reduce((a, b) => a + Object.values(b.L).filter((l) => l.src).length, 0);
    return { t, voices: this.busy || 0, maxVoices: this.cfg.voices, beds, plays: this.st.plays, virt: this.st.virt, dropped: this.st.dropped, stolen: this.st.stolen, events: e.events,
      tickMean: T.length ? T.reduce((a, b) => a + b, 0) / T.length : 0, tickMax: T.length ? Math.max(...T) : 0, zone: this.zoneName, surf: this.pl.surf, exertion: this.pl.E, steps: this.pl.steps, snaps: this.pl.snaps,
      life: life.life, lifeExp: life.expected, states, singing: e.birds.filter((b) => t - b.sang < 6).length, insectsQuiet: e.insects.filter((c) => c.silentUntil > t).length, insects: e.insects.length,
      walker: w ? { d: e.distL(w), state: w.state } : null, mask: this.maskDb, creaks: this.st.creaks, drips: this.st.drips, bakeMs: this.bakeMs, loadMs: this.loadMs, synthMs: this.raw ? this.raw.ms : 0, bytes: this.bytes,
      sr: this.ctx.sampleRate, base: this.ctx.baseLatency, outLat: this.ctx.outputLatency, temp: e.world.temp, hour: e.world.hour };
  }
}
export { SPECIES };
