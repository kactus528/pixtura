// Atmosphere check (atmospheric sound experiment): runs inside VR in the Forest Walk, about 5 minutes. Separate from
// the rendering checks, which never run the sound system. Locomotion and snap turn are off; every move is a teleport.
//
// 1. Cost. At the trail, the dense woods and the glade: sound off (no audio processing), sound on (the forest as it
//    is), sound under stress (16 voices, dawn chorus, strong wind, rain, the walker close by, a branch snapped). The
//    render work per frame (GPU waited for), the sound script's time per frame, voices, virtualised sounds, and the
//    audio clock (if it falls behind the wall clock, the audio thread missed deadlines: clicks).
// 2. Direction. Glade, quiet wind: a bird sings from 8 places around and above you in turn. Point at it with the right
//    controller and pull the trigger (turning your head is fine). Angle errors and front/back confusions.
// 3. Places. Teleports dense -> trail -> glade -> dense: the zone, reverberation and beds as they change.
// 4. Time and weather (sound only: the sky is not changed, so nothing is rebaked): dawn, midday, dusk, night; wind from
//    calm to a gale; rain arriving and stopping under the canopy.
// 5. Cause and effect. Dense woods, the walker somewhere around 40 m off. After a quiet spell a branch snaps under
//    you; the check then only watches: which birds start, who calls, which insects fall silent, whether the walker
//    hears it and comes, how long the quiet lasts.
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN; };
const f1 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(1)), f2 = (v) => (v == null || !isFinite(v) ? '–' : v.toFixed(2));
const SPOTS = ['trail', 'dense', 'glade'];
const PERF = [
  { k: 'off', label: 'sound off' },
  { k: 'on', label: 'sound on' },
  { k: 'stress', label: 'sound under stress', stress: true },
];
// direction trials: azimuth (deg, + = right of where you face at the start), elevation (deg), distance (m)
const AIM = [[-45, 5, 8], [90, 0, 10], [180, 0, 9], [-120, 10, 12], [0, 35, 7], [135, -5, 8], [-90, 0, 14], [30, 15, 15]];
const SETTLE = 2500, MEASURE = 6000, AIM_MAX = 12000;

export class AtmoCheck {
  // atmo: the Atmosphere; place(spot): teleport to a Forest Walk spot; spot(k): its preset { pos, yaw }
  constructor(S, place, atmo, spot) {
    this.S = S; this.place = place; this.atmo = atmo; this.spot = spot; this.mode = 'atmo';
    this.active = false; this.done = false; this.adaptiveStep = false; this.noSync = false;
    this.steps = [];
    for (const s of SPOTS) for (const c of PERF) this.steps.push({ part: 'perf', s, c, dur: SETTLE + MEASURE, label: `${c.label} · ${s}` });
    AIM.forEach((a, i) => this.steps.push({ part: 'aim', s: 'glade', a, i, dur: AIM_MAX, label: `direction ${i + 1}/${AIM.length}` }));
    for (const [s, d] of [['dense', 8000], ['trail', 8000], ['glade', 8000], ['dense', 6000]]) this.steps.push({ part: 'place', s, dur: d, label: `place · ${s}` });
    for (const [h, n] of [[5.75, 'dawn 05:45'], [12.5, 'midday 12:30'], [19.25, 'dusk 19:15'], [23, 'night 23:00']]) this.steps.push({ part: 'time', s: 'glade', hour: h, dur: 9000, label: `time · ${n}` });
    this.steps.push({ part: 'wind', s: 'dense', dur: 9000, label: 'wind · calm to gale' });
    this.steps.push({ part: 'rain', s: 'dense', dur: 12000, label: 'rain · arrives and stops' });
    this.steps.push({ part: 'cause', s: 'dense', dur: 45000, snapAt: 10000, label: 'cause and effect' });
    this.i = -1; this.res = {}; this.aims = []; this.places = []; this.times = []; this.weather = []; this.cause = null; this.env = {};
  }
  start(now) {
    const S = this.S, A = this.atmo;
    this.saved = { locomotion: S.locomotion, snapTurn: S.snapTurn, meter: S.meter, hud: S.hud, sw: S.sw, profile: S.profile, artRows: S.artRows, cfg: { ...A.cfg } };
    S.locomotion = false; S.snapTurn = false; S.meter = true; S.hud = true; S.sw = false; S.profile = false; S.artRows = 270; S.rtRows = 0;
    const c = A.ctx; this.env = { sr: c.sampleRate, base: c.baseLatency, out: c.outputLatency, cap: !!c.renderCapacity, pstats: !!c.playbackStats, ua: navigator.userAgent.slice(0, 120) };
    if (c.renderCapacity && c.renderCapacity.start) { try { this.capL = []; c.renderCapacity.addEventListener('update', (e) => { if (this.cur) this.cur.cap.push([e.averageLoad, e.peakLoad, e.underrunRatio]); }); c.renderCapacity.start({ updateInterval: 0.5 }); } catch (e) { this.env.cap = false; } }
    this.active = true; this.t00 = now; this.next(now);
  }
  restore() {
    const S = this.S, v = this.saved, A = this.atmo; if (!v) return;
    S.locomotion = v.locomotion; S.snapTurn = v.snapTurn; S.sw = v.sw; S.profile = v.profile; S.artRows = v.artRows; S.rtRows = 0;
    Object.assign(A.cfg, v.cfg); A.override = {}; if (A.voices) A.setVoices(v.cfg.voices); if (A.state === 'paused') A.resume();
    try { if (A.ctx && A.ctx.renderCapacity && A.ctx.renderCapacity.stop) A.ctx.renderCapacity.stop(); } catch (e) { /* unsupported */ }
  }
  next(now) {
    this.finish(now);
    this.i++; const A = this.atmo, S = this.S;
    if (this.i >= this.steps.length) { this.restore(); this.active = false; this.done = true; return; }
    const st = this.steps[this.i], prev = this.steps[this.i - 1], v = this.saved;
    Object.assign(A.cfg, v.cfg, { voices: 8, rain: 0, walker: false, birds: true, insects: true, wind: true, steps: true, reverb: true }); A.override = {}; if (A.voices) A.setVoices(8);
    this.noSync = st.part !== 'perf';
    if (!prev || prev.s !== st.s || st.part === 'place' || st.part === 'cause' && prev.part !== 'cause') this.place(st.s);
    if (st.part === 'perf') {
      if (st.c.k === 'off') A.pause(); else A.resume();
      if (st.c.stress) { A.cfg.voices = 16; A.setVoices(16); A.cfg.rain = 0.35; A.cfg.walker = true; A.override = { hour: 6.2, wind: 0.8 }; this.stressSnap = true; } // dawn chorus, wind, light rain (heavier rain silences the birds), the walker
    } else A.resume();
    if (st.part === 'aim') { A.cfg.birds = false; A.cfg.insects = false; A.override = { wind: 0.25 }; this.aimN = 0; this.aimT = 0; this.ans = null; }
    if (st.part === 'time') A.override = { hour: st.hour };
    if (st.part === 'cause') { A.cfg.walker = true; this.causeSnap = false; if (A.eco) A.eco.spawnWalker(A.ctx.currentTime, this.spot(st.s).pos, [32, 42]); } // the walker somewhere 32-42 m off
    this.cur = { st, t0: now, iv: [], cpu: [], tick: [], voices: [], cap: [], plays0: A.st ? A.st.plays : 0, virt0: A.st ? A.st.virt : 0, ev0: A.eco ? A.eco.events : 0, songs0: A.eco ? A.eco.songs || 0 : 0, clock: null, zone: [], beds: [], life: [], wd: [], log0: A.eco ? A.eco.log.length : 0 };
  }
  // the head's pose and the right controller's ray (world space) from the frame loop
  aim(origin, dir) { this.ray = { origin, dir }; this.trig = true; }
  frame(now, iv, cpu) {
    if (!this.active) return;
    const A = this.atmo; if (A.state === 'loading') { this.cur.t0 = now; return; }
    const c = this.cur, st = c.st, el = now - c.t0, ctx = A.ctx;
    if (st.part === 'perf') {
      if (el > SETTLE) {
        c.iv.push(iv); c.cpu.push(cpu); if (A.lastTickMs != null && A.state === 'on') c.tick.push(A.lastTickMs); if (A.state === 'on') c.voices.push(A.busy || 0);
        if (ctx && A.state === 'on') { if (!c.clock) c.clock = { a0: ctx.currentTime, w0: now }; c.clock.a1 = ctx.currentTime; c.clock.w1 = now; }
      }
      if (st.c.stress && this.stressSnap && el > 400 && A.state === 'on') { this.stressSnap = false; A.snap(undefined, undefined, 'test'); }
      if (st.c.stress && A.state === 'on' && now - (this.floodT || 0) > 120) { // a voice flood: test calls close around you keep all 16 spatial voices busy
        this.floodT = now; const L = A.Lpos, a = Math.random() * 6.283, d = 4 + 8 * Math.random(); A.play(Math.random() < 0.5 ? 'wren' : 'warbler', { x: L[0] + Math.cos(a) * d, y: L[1] + 2 * Math.random(), z: L[2] + Math.sin(a) * d }, 74, { cat: 'creatures', prio: 30 }); }
    } else if (st.part === 'aim') {
      const P = this.spot(st.s), yaw = P.yaw + (-st.a[0]) * Math.PI / 180, el2 = st.a[1] * Math.PI / 180, d = st.a[2];
      const head = A.Lpos, tgt = [P.pos[0] - Math.sin(yaw) * Math.cos(el2) * d, P.pos[1] + Math.sin(el2) * d, P.pos[2] - Math.cos(yaw) * Math.cos(el2) * d];
      this.tgt = tgt;
      if (!this.ans && now - this.aimT > 2200 && A.state === 'on') { this.aimT = now; this.aimN++; A.play('warbler', { x: tgt[0], y: tgt[1], z: tgt[2] }, 80, { cat: 'creatures', prio: 50, variant: 0 }); }
      if (this.trig && this.ray && !this.ans && this.aimN > 0) {
        const o = this.ray.origin, r = this.ray.dir, v = [tgt[0] - o[0], tgt[1] - o[1], tgt[2] - o[2]], lv = Math.hypot(...v), lr = Math.hypot(...r) || 1;
        const ang = Math.acos(Math.max(-1, Math.min(1, (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / (lv * lr)))) * 180 / Math.PI;
        const az = (x) => Math.atan2(x[0], -x[2]) * 180 / Math.PI, elv = (x) => Math.asin(x[1] / Math.hypot(...x)) * 180 / Math.PI;
        let dAz = az(r) - az(v); dAz = ((dAz + 540) % 360) - 180;
        // front/back confusion: the answer lies near the target mirrored across the line through the ears (at the start yaw)
        const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), dot = v[0] * fx + v[2] * fz, m = [v[0] - 2 * dot * fx, v[1], v[2] - 2 * dot * fz];
        const angM = Math.acos(Math.max(-1, Math.min(1, (m[0] * r[0] + m[1] * r[1] + m[2] * r[2]) / (lv * lr)))) * 180 / Math.PI;
        this.ans = { i: st.i, az: st.a[0], el: st.a[1], d: st.a[2], err: ang, dAz, dEl: elv(r) - elv(v), fb: ang > 60 && angM < 35 && Math.abs(dot) > 0.3 * lv, ms: now - c.t0, calls: this.aimN };
        this.aims.push(this.ans); this.ansT = now;
      }
      this.trig = false;
      if (this.ans && now - this.ansT > 1500) { this.next(now); return; }
      if (el > AIM_MAX) { if (!this.ans) this.aims.push({ i: st.i, az: st.a[0], el: st.a[1], d: st.a[2], err: null, miss: true }); this.next(now); return; }
      return;
    } else {
      if (A.state === 'on' && Math.floor(el / 1000) !== Math.floor((el - iv) / 1000)) { const s = A.stats(); c.life.push(s.life); c.zone.push(s.zone); c.beds.push(s.beds); if (s.walker) c.wd.push(Math.round(s.walker.d)); if (el > 6500) c.sing = Math.max(c.sing || 0, s.singing); /* birds that sang in the last 6 s, once the previous step's are out of the window */ c.iq = Math.max(c.iq || 0, s.insectsQuiet); c.mask = s.mask; }
      if (st.part === 'wind') A.override = { wind: 0.1 + 1.1 * Math.min(1, el / (st.dur * 0.85)) };
      if (st.part === 'rain') A.cfg.rain = el < st.dur * 0.55 ? Math.min(1, el / 2500) : 0;
      if (st.part === 'cause' && !this.causeSnap && el > st.snapAt && A.state === 'on') { this.causeSnap = true; c.snapEv = A.snap(undefined, undefined, 'the check'); c.snapT = A.ctx.currentTime; c.lifeAtSnap = c.life.slice(); }
    }
    if (el > st.dur) this.next(now);
  }
  finish(now) {
    const c = this.cur; if (!c) return; const st = c.st, A = this.atmo;
    if (st.part === 'perf') {
      const cl = c.clock, drift = cl && cl.w1 > cl.w0 ? ((cl.a1 - cl.a0) * 1000 - (cl.w1 - cl.w0)) / ((cl.w1 - cl.w0) / 60000) : null; // ms of audio time lost per minute
      (this.res[st.c.k] = this.res[st.c.k] || {})[st.s] = { work: med(c.cpu), wp95: pct(c.cpu, 0.95), iv: med(c.iv), p95: pct(c.iv, 0.95), max: c.iv.length ? Math.max(...c.iv) : NaN,
        tick: c.tick.length ? c.tick.reduce((a, b) => a + b, 0) / c.tick.length : null, tick95: c.tick.length ? pct(c.tick, 0.95) : null, tickMax: c.tick.length ? Math.max(...c.tick) : null,
        voices: c.voices.length ? Math.max(...c.voices) : null, vmean: c.voices.length ? c.voices.reduce((a, b) => a + b, 0) / c.voices.length : null,
        plays: A.st ? A.st.plays - c.plays0 : 0, virt: A.st ? A.st.virt - c.virt0 : 0, events: A.eco ? A.eco.events - c.ev0 : 0, drift,
        cap: c.cap.length ? { avg: c.cap.reduce((a, b) => a + b[0], 0) / c.cap.length, peak: Math.max(...c.cap.map((x) => x[1])), under: Math.max(...c.cap.map((x) => x[2])) } : null, n: c.iv.length };
    } else if (st.part === 'place') this.places.push({ s: st.s, zone: c.zone[c.zone.length - 1], beds: med(c.beds), life: med(c.life), mask: c.mask, wet: A.A ? A.A.wet[this.cellAt()] : null });
    else if (st.part === 'time') this.times.push({ label: st.label, sing: c.sing || 0, spm: A.eco ? ((A.eco.songs || 0) - c.songs0) / (st.dur / 60000) : 0, iq: c.iq || 0, life: med(c.life), crick: A.eco ? A.eco.cricketAct() : 0, hop: A.eco ? A.eco.hopperAct() : 0, birds: A.eco ? A.eco.birds.filter((b) => b.songs > 0).length : 0, mask: c.mask });
    else if (st.part === 'wind' || st.part === 'rain') this.weather.push({ label: st.label, mask: c.mask, creaks: A.st ? A.st.creaks : 0, drips: A.st ? A.st.drips : 0, life: c.life.map((x) => Math.round(x * 100)) });
    else if (st.part === 'cause' && A.eco) {
      const L = A.eco.log.slice(c.log0), t0 = c.snapT ?? 0;
      this.cause = { chain: L.filter((l) => l.t >= t0 - 0.01).map((l) => `${f1(l.t - t0).padStart(5)} s  ${l.text}`).slice(0, 40), before: L.filter((l) => l.t < t0).length,
        life: c.life.map((x) => Math.round(x * 100)), wd: c.wd, fx: c.snapEv ? c.snapEv.fx || {} : {}, silenced: c.snapEv ? c.snapEv.silenced || 0 : 0, snapLife: c.lifeAtSnap ? c.lifeAtSnap.length : 0 };
    }
  }
  cellAt() { const A = this.atmo.A, L = this.atmo.Lpos; if (!A) return 0; const i = Math.max(0, Math.min(A.n - 1, Math.floor((L[0] + A.half) / A.cs))), j = Math.max(0, Math.min(A.n - 1, Math.floor((L[2] + A.half) / A.cs))); return j * A.n + i; }
  lines(now) {
    if (this.active) {
      const st = this.steps[this.i], el = now - this.cur.t0;
      const L = [`H ATMOSPHERE CHECK ${this.i + 1}/${this.steps.length} · ${st.label}`];
      if (this.atmo.state === 'loading') L.push('E preparing sounds…');
      if (st.part === 'perf') L.push(el < SETTLE ? 'E settling…' : `M measuring ${Math.max(0, (st.dur - el) / 1000).toFixed(0)} s`, 'H stand still, look straight ahead');
      else if (st.part === 'aim') L.push('H a bird sings somewhere around you', 'H point at it with the right controller', 'H and pull the trigger (turning your head is fine)', this.ans ? `M ${this.ans.err.toFixed(0)}° off${this.ans.fb ? ' (front/back swapped)' : ''}` : `M ${Math.max(0, (AIM_MAX - el) / 1000).toFixed(0)} s`);
      else if (st.part === 'place') L.push('H listen: the woods close in and open up', `M ${this.atmo.zoneName || ''}`);
      else if (st.part === 'time') L.push('H listen: sound only, the sky stays as it is');
      else if (st.part === 'wind') L.push('H listen: the wind rises (sound only)');
      else if (st.part === 'rain') L.push('H listen: rain on the canopy, then drips (sound only)');
      else if (st.part === 'cause') L.push(el < st.snapAt ? 'H stand still and listen' : 'H a branch snapped under you: listen', 'H the check only watches now', this.atmo.eco && this.atmo.eco.walker ? `M walker ${this.atmo.eco.distL(this.atmo.eco.walker).toFixed(0)} m` : '');
      L.push('H about 5 minutes in all');
      return L;
    }
    const r = this.res;
    return ['H DONE atmosphere check · render ms (median)', `H ${'setting'.padEnd(22)}${SPOTS.map((s) => s.padStart(7)).join('')}`, ...PERF.filter((c) => r[c.k]).map((c) => `M ${c.label.padEnd(22)}${SPOTS.map((s) => f1((r[c.k][s] || {}).work).padStart(7)).join('')}`),
      `M direction: median error ${f1(med(this.aims.filter((a) => a.err != null).map((a) => a.err)))}°, front/back ${this.aims.filter((a) => a.fb).length}/${this.aims.length}`, 'H left grip hides this · results sent / on the page'];
  }
  text() {
    const r = this.res, out = ['ATMOSPHERE CHECK (atmospheric sound experiment)', '', `audio: ${this.env.sr} Hz · base latency ${f1((this.env.base || 0) * 1000)} ms · output latency ${f1((this.env.out || 0) * 1000)} ms · render capacity ${this.env.cap ? 'reported' : 'not reported by this browser'}`, ''];
    out.push('1. Cost per frame (ms): render work median / 95th pct · frame interval median / 95th / longest · sound script mean / 95th / longest · voices max (mean) · played / virtual · events · audio clock drift (ms per minute; negative = audio fell behind)');
    for (const s of SPOTS) for (const c of PERF) { const x = (r[c.k] || {})[s]; if (!x) continue;
      out.push(`${s.padEnd(6)} ${c.label.padEnd(20)} ${f1(x.work)}/${f1(x.wp95)} · ${f1(x.iv)}/${f1(x.p95)}/${f1(x.max)} · ${x.tick == null ? 'off' : `${f2(x.tick)}/${f2(x.tick95)}/${f2(x.tickMax)}`} · ${x.voices == null ? '–' : `${x.voices} (${f1(x.vmean)})`} · ${x.plays}/${x.virt} · ${x.events} · ${x.drift == null ? '–' : f1(x.drift)}${x.cap ? ` · load ${f2(x.cap.avg)} peak ${f2(x.cap.peak)} underrun ${f2(x.cap.under)}` : ''}`); }
    const d = (k) => SPOTS.map((s) => (r[k] && r[k][s] && r.off && r.off[s] ? f1(r[k][s].work - r.off[s].work) : '–')).join(' / ');
    out.push(`sound on minus off (render work, trail/dense/glade): ${d('on')} ms · stress minus off: ${d('stress')} ms`, '');
    out.push('2. Direction (the bird at azimuth/elevation/distance → your pointing error, signed azimuth and elevation error, calls heard before you answered)');
    for (const a of this.aims) out.push(`az ${String(a.az).padStart(4)}° el ${String(a.el).padStart(3)}° ${a.d} m → ${a.miss ? 'no answer' : `${f1(a.err)}° (az ${f1(a.dAz)}, el ${f1(a.dEl)})${a.fb ? ' FRONT/BACK' : ''} after ${a.calls} call(s)`}`);
    const ok = this.aims.filter((a) => a.err != null);
    out.push(`median error ${f1(med(ok.map((a) => a.err)))}° · median |azimuth error| ${f1(med(ok.map((a) => Math.abs(a.dAz))))}° · front/back confusions ${this.aims.filter((a) => a.fb).length} of ${ok.length}`, '');
    out.push('3. Places (zone, bed layers running, life %, wind masking dB, reverb send)');
    for (const p of this.places) out.push(`${p.s.padEnd(6)} ${String(p.zone).padEnd(13)} beds ${p.beds} · life ${Math.round((p.life || 0) * 100)} % · masking ${f1(p.mask)} dB · reverb ${f2(p.wet)}`);
    out.push('', '4. Time of day (sound only): songs per minute in the whole forest, most birds that sang within 6 s, cricket / grasshopper activity (0..1), wind masking');
    for (const x of this.times) out.push(`${x.label.padEnd(20)} ${Math.round(x.spm)} songs per minute (all birds) · ${x.sing} birds within 6 s · crickets ${f2(x.crick)} · grasshoppers ${f2(x.hop)} · masking ${f1(x.mask)} dB`);
    for (const w of this.weather) out.push(`${w.label.padEnd(26)} masking ${f1(w.mask)} dB · creaks so far ${w.creaks} · drips so far ${w.drips} · life % per s ${w.life.join(' ')}`);
    out.push('', '5. Cause and effect (dense woods, the walker on): after the branch snapped');
    if (this.cause) { const C = this.cause; out.push(`reactions to the snap: ${Object.entries(C.fx).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'} · insects silenced ${C.silenced}`, `life around you, % per second: ${C.life.join(' ')} (snap after ${C.snapLife} s)`, `walker distance per second (m): ${C.wd.join(' ')}`, ...C.chain); }
    return out.join('\n');
  }
}
