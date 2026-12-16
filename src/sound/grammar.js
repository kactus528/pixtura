// Atmospheric sound (experiment): the ecosystem's sound grammar. Pure logic, no Web Audio: creatures, the events they
// make and hear, and the causal rules between them. The engine renders what happens here (play) and feeds the
// player's own sounds in (emit).
//
// Events: { id, kind, x, y, z, db (level at 1 m), src, cause (the event that led to it), t }.
//   A creature hears an event when the level reaching it (minus spreading and the baked foliage and terrain loss)
//   is above its threshold. Hearing is event-driven: nothing is polled per frame; each reaction is scheduled after the
//   sound's travel time plus a reaction time, so chains unfold at a natural pace.
// Creatures sleep on a time wheel (a heap of wake-up times); a tick only runs the ones that are due.
//
// Rules (the grammar):
//   song      territorial: a neighbour of the same species may answer; nothing else reacts
//   alarm     communication: birds that hear it fall silent and watch (alert); jays answer and spread it
//   snap / step / brush / breath (the player) and scuff / groan (the walker): threats, weighted by kind
//             close and loud: the bird flies off (wing flutter, often an alarm call); farther: it falls silent
//             insects within a few metres stop calling; the walker turns toward what it heard
//   flutter   startled neighbours flying off make the others nervous
//   shot / impact (Zombie Lab): a gunshot and a bullet striking; the loudest threats there are
// Other listeners (ears): anything else that hears registers an ear (addEar): { x, y, z, earH, maxR, alive, weight(ev) -> 0..,
// threshold (dB after the weight), react() -> s, onHear(ev, L, d, t) }. The same event reaches it through the same
// propagation as the birds, after its travel time; nothing is played for it. Zombies are ears; so could anything later.
// Playback is separate: out.play may return null (virtualised, culled or no audio at all) and the event still happens.
// Silence: a bird that is alert or has fled does not sing; insects take a while to start again. The quiet is the
// state of the creatures, so it spreads and recovers by itself, and it moves with whatever keeps disturbing them.
import { propagate, cellOf } from './acoustics.js';
import { rng } from './synth.js';

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// species: level at 1 m (dB SPL), perch height, habitat, hearing (alert: level that silences it, startle: level that
// makes it fly when within fleeD metres), the song's gap, and when it sings (activity by hour, 0..1)
const dawn = (h) => bell(h, 6.2, 1.3), dusk = (h) => bell(h, 19.2, 1.3), day = (h) => smooth(6, 8, h) * (1 - smooth(19.5, 21, h)), lull = (h) => 1 - 0.65 * bell(h, 13.5, 2.6); // the midday lull
const night = (h) => clamp(1 - smooth(4.5, 6, h) + smooth(20.3, 21.8, h), 0, 1);
export const SPECIES = {
  warbler: { song: 'warbler', db: 82, perch: [3, 9], habitat: 'edge', alert: 40, startle: 50, fleeD: 14, gap: [3, 9], alarmP: 0.6, act: (h) => 0.95 * dawn(h) + 0.4 * day(h) * lull(h) + 0.6 * dusk(h), n: 14, color: '#e8c85a' },
  thrush: { song: 'thrush', db: 80, perch: [4, 11], habitat: 'dense', alert: 38, startle: 49, fleeD: 16, gap: [4, 11], alarmP: 0.5, act: (h) => 0.9 * dawn(h) + 0.25 * day(h) * lull(h) + 0.95 * dusk(h), n: 9, color: '#c98a4b' },
  wren: { song: 'wren', db: 88, perch: [0.4, 2.2], habitat: 'under', alert: 40, startle: 52, fleeD: 10, gap: [6, 16], alarmP: 0.8, act: (h) => 0.8 * dawn(h) + 0.4 * day(h) * lull(h) + 0.3 * dusk(h), n: 8, color: '#9fd06a' },
  dove: { song: 'dove', db: 74, perch: [8, 15], habitat: 'canopy', alert: 42, startle: 54, fleeD: 18, gap: [8, 20], alarmP: 0, act: (h) => 0.45 * dawn(h) + 0.4 * day(h) * lull(h), n: 5, color: '#b7b7d8' },
  woodpecker: { song: 'drum', db: 88, perch: [3, 8], habitat: 'trunk', alert: 42, startle: 54, fleeD: 14, gap: [14, 35], alarmP: 0.3, act: (h) => 0.55 * dawn(h) + 0.3 * day(h) * lull(h), n: 3, color: '#e06060', alarm: 'chip' },
  jay: { song: 'jay', db: 86, perch: [5, 12], habitat: 'any', alert: 36, startle: 52, fleeD: 16, gap: [25, 70], alarmP: 1, act: (h) => 0.3 * day(h) + 0.2 * dawn(h), n: 3, color: '#5aa0e8', alarm: 'jay', sentinel: true },
  owl: { song: 'owl', db: 78, perch: [7, 13], habitat: 'dense', alert: 44, startle: 58, fleeD: 12, gap: [14, 40], alarmP: 0, act: night, n: 2, color: '#d0d0d0' },
};
// how much each kind of sound worries a creature (0 = ignored: wind, creaks, rain, drips)
const THREAT = { snap: 1, step: 0.75, brush: 0.7, breath: 0.6, scuff: 1.15, groan: 1.0, flutter: 0.55, alarm: 0, call: 0, song: 0, creak: 0, drum: 0,
  shot: 1.6, impact: 0.8, zattack: 1.1, zdeath: 0.7, reload: 0.3, dry: 0.2 }; // the last six only occur in the Zombie Lab
const WALKER_HEARS = { snap: 1, step: 1, brush: 1, breath: 1, alarm: 0.9, flutter: 0.7, call: 0, song: 0, groan: 0, scuff: 0, creak: 0, drum: 0, shot: 1, impact: 0.8 }; // the walker ignores the forest's everyday sounds
export { THREAT };

class Heap { // min-heap of [t, seq, item]
  constructor() { this.a = []; this.seq = 0; }
  push(t, item) { const a = this.a; a.push([t, this.seq++, item]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] < a[i][0] || (a[p][0] === a[i][0] && a[p][1] < a[i][1])) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  peek() { return this.a.length ? this.a[0][0] : Infinity; }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && (a[l][0] < a[m][0] || (a[l][0] === a[m][0] && a[l][1] < a[m][1]))) m = l; if (r < a.length && (a[r][0] < a[m][0] || (a[r][0] === a[m][0] && a[r][1] < a[m][1]))) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top[2]; }
  get size() { return this.a.length; }
}

export class Ecosystem {
  // A: baked acoustics; out: { play(name, pos, db, opt) -> handle|null, listener() -> [x,y,z] }
  constructor(A, out, opt = {}) {
    this.A = A; this.out = out; this.seed = opt.seed || 7; this.r = rng(this.seed); this.heap = new Heap();
    this.world = { hour: 15.5, overcast: 0, wind: 0.6, rain: 0, snow: 0, temp: 18 };
    this.birds = []; this.insects = []; this.ears = []; this.walker = null; this.events = 0; this.evId = 1; this.log = []; this.recent = [];
    this.on = { birds: true, insects: true, walker: !!opt.walker };
    this.populate();
  }
  // ---- placement: perches from the actual trees, by habitat
  populate() {
    const A = this.A, r = this.r, trees = A.trees.filter((t) => !t.log && t.h > 4);
    const zoneAt = (x, z) => A.zone[cellOf(A, x, z)], vegAt = (x, z) => A.veg[cellOf(A, x, z)];
    const edge = (t) => { let o = 0; for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) { const zz = zoneAt(t.x + dx, t.z + dz); if (zz <= 1) o++; } return o; };
    const score = { edge: (t) => 0.2 + edge(t), dense: (t) => (zoneAt(t.x, t.z) === 3 ? 2 : 0.3), under: (t) => 0.2 + 3 * vegAt(t.x, t.z), canopy: (t) => t.h / 10, trunk: (t) => (t.h > 9 ? 2 : 0.1), any: () => 1 };
    const pick = (habitat) => { const sc = trees.map(score[habitat]), tot = sc.reduce((a, b) => a + b, 0); let u = r() * tot; for (let i = 0; i < trees.length; i++) { u -= sc[i]; if (u <= 0) return trees[i]; } return trees[trees.length - 1]; };
    let id = 0;
    for (const [sp, S] of Object.entries(SPECIES)) for (let k = 0; k < S.n; k++) {
      const t = pick(S.habitat), y = S.habitat === 'under' ? A.H(t.x, t.z) + S.perch[0] + (S.perch[1] - S.perch[0]) * r() : t.y + Math.min(t.h * 0.85, S.perch[0] + (S.perch[1] - S.perch[0]) * r());
      const a = r() * Math.PI * 2, off = S.habitat === 'trunk' ? 0.35 : S.habitat === 'under' ? 1.5 + 2 * r() : t.r * 0.6 * r();
      const x = t.x + Math.cos(a) * off, z = t.z + Math.sin(a) * off;
      const b = { id: id++, sp, S, x, y, z, home: [x, y, z], state: 'idle', alertUntil: 0, lastAlarm: -99, reply: 0, sang: -99, songs: 0 };
      this.birds.push(b); this.sched(b, r() * 6);
    }
    // insect cells: the strongest habitat cells (crickets at dusk and night, grasshoppers in sunlit grass by day)
    const cells = []; for (let k = 0; k < A.N; k++) if (A.insect[k] > 0.12 || A.hopper[k] > 0.12) cells.push(k);
    cells.sort((a, b) => Math.max(A.insect[b], A.hopper[b]) - Math.max(A.insect[a], A.hopper[a]));
    for (const k of cells.slice(0, 260)) { const i = k % A.n, j = (k / A.n) | 0, x = -A.half + (i + 0.5) * A.cs + (r() - 0.5), z = -A.half + (j + 0.5) * A.cs + (r() - 0.5);
      this.insects.push({ k, x, z, y: A.H(x, z) + 0.1, cr: A.insect[k], gh: A.hopper[k], silentUntil: 0, near: 0 }); }
  }
  sched(b, t) { b.next = t; this.heap.push(t, b); }
  setWorld(w) { Object.assign(this.world, w); const h = this.world.hour; this.world.temp = 12 + 9 * Math.max(0, Math.sin(Math.PI * (h - 7) / 14)) - 4 * this.world.overcast - 6 * this.world.snow; }
  // song propensity of a species now: time of day, then weather (strong wind and rain quieten birds)
  activity(S) { const w = this.world; return S.act(w.hour) * (1 - 0.7 * smooth(0.75, 1.4, w.wind)) * (1 - 0.85 * w.rain) * (1 - 0.9 * smooth(0.5, 0.9, w.snow)); }
  cricketAct() { const w = this.world; return night(w.hour) * smooth(6, 13, w.temp) * (1 - 0.95 * w.rain) * (1 - 0.6 * smooth(0.6, 1.3, w.wind)); }
  hopperAct() { const w = this.world, h = w.hour; return bell(h, 14, 3.5) * (1 - 0.8 * w.overcast) * smooth(12, 20, w.temp) * (1 - 0.95 * w.rain) * (1 - 0.6 * smooth(0.6, 1.3, w.wind)); }
  cricketRate() { return clamp((this.world.temp - 4) / 12, 0.7, 1.3); } // Dolbear: crickets chirp faster when warm
  // ---- events
  note(t, text, ev, cause) { this.log.push({ t, text, id: ev ? ev.id : 0, cause: cause ? cause.id : ev && ev.cause ? ev.cause : 0 }); if (this.log.length > 400) this.log.splice(0, 100); }
  addEar(e) { if (!this.ears.includes(e)) this.ears.push(e); return e; }
  removeEar(e) { const i = this.ears.indexOf(e); if (i >= 0) this.ears.splice(i, 1); }
  emit(ev, t) {
    ev.id = this.evId++; ev.t = t; this.events++; this.recent.push(ev); if (this.recent.length > 64) this.recent.shift();
    if (ev.kind === 'shot') this.note(t, `${ev.who || ev.src} fires (${Math.round(ev.db)} dB)`, ev);
    if (ev.kind === 'snap' || (ev.kind === 'step' && ev.src === 'player' && ev.db >= 58)) this.note(t, `${ev.who || ev.src} ${ev.kind}${ev.surf ? ' on ' + ev.surf : ''} (${Math.round(ev.db)} dB)`, ev);
    const A = this.A, R = Math.min(80, 10 ** ((ev.db - 18) / 20));
    const hear = (o, y) => { const d = Math.hypot(o.x - ev.x, o.z - ev.z); if (d > R || o === ev.srcObj) return null; const p = propagate(A, ev.x, ev.y, ev.z, o.x, y, o.z); return { L: ev.db - 20 * Math.log10(Math.max(1, p.d)) - p.ex, d: p.d }; };
    if (this.on.birds) for (const b of this.birds) {
      if (b.state === 'flee' || b.state === 'roost' && THREAT[ev.kind] === undefined) continue;
      const h = hear(b, b.y); if (!h) continue;
      if (h.L < b.S.alert - 12) continue;
      this.heap.push(t + h.d / 343 + 0.15 + 0.35 * this.r(), { hear: b, ev, L: h.L, d: h.d });
    }
    const iR = ev.kind === 'shot' ? 30 : 9;
    if (this.on.insects && (ev.kind === 'step' || ev.kind === 'snap' || ev.kind === 'brush' || ev.kind === 'scuff' || ev.kind === 'shot')) for (const c of this.insects) {
      const d = Math.hypot(c.x - ev.x, c.z - ev.z); if (d > iR) continue;
      const L = ev.db - 20 * Math.log10(Math.max(1, d)) + (ev.kind === 'snap' ? 4 : 0); // near the ground the vibration counts as much as the sound
      if (L > 36) { const was = c.silentUntil > t; c.silentUntil = Math.max(c.silentUntil, t + 6 + 14 * this.r() + (L - 36) * 0.4); if (!was) { this.silenced = (this.silenced || 0) + 1; (ev.silenced = (ev.silenced || 0) + 1); } }
    }
    const w = this.walker;
    if (w && this.on.walker && (WALKER_HEARS[ev.kind] || 0) > 0 && ev.src !== 'walker') { const h = hear(w, w.y + 1.5); if (h) this.heap.push(t + h.d / 343 + 0.4 + 0.8 * this.r(), { walkerHear: w, ev, L: h.L, d: h.d }); }
    for (const e of this.ears) { // other listeners: their own hearing, the same propagation
      if (e.alive === false || e === ev.srcObj) continue;
      const k = e.weight(ev); if (!(k > 0)) continue;
      const d0 = Math.hypot(e.x - ev.x, e.z - ev.z); if (d0 > Math.min(e.maxR || 140, 10 ** ((ev.db + 10 * Math.log10(k) - e.threshold) / 20))) continue; // beyond spreading alone: cannot reach the threshold
      const p = propagate(A, ev.x, ev.y, ev.z, e.x, e.y + (e.earH || 1.6), e.z), L = ev.db - 20 * Math.log10(Math.max(1, p.d)) - p.ex;
      if (L + 10 * Math.log10(k) < e.threshold) continue;
      this.heap.push(t + p.d / 343 + (e.react ? e.react() : 0.3), { ear: e, ev, L, d: p.d });
    }
    return ev;
  }
  // ---- creature behaviour
  wake(b, t) {
    const S = b.S, act = this.activity(S);
    if (b.state === 'away') { // returning home after fleeing: a short flight back
      b.state = 'idle'; this.fly(b, b.home, t, false); this.sched(b, t + 4 + 6 * this.r()); return;
    }
    if (b.state === 'flee') { b.state = 'alert'; b.alertUntil = Math.max(b.alertUntil, t + 15 + 25 * this.r()); this.sched(b, t + 3); b.homeAt = t + 40 + 60 * this.r(); this.heap.push(b.homeAt, { home: b, at: b.homeAt }); return; }
    if (b.alertUntil > t) { // watching: silent, an occasional call
      if (S.alarmP > 0 && t - b.lastAlarm > 6 && this.r() < 0.12) this.call(b, t, null, true);
      this.sched(b, t + 2 + 3 * this.r()); return;
    }
    if (b.state === 'alert') { b.state = 'idle'; if (this.distL(b) < 40) this.note(t, `${b.sp} ${b.id} calm again, ${Math.round(this.distL(b))} m away`, null); }
    if (act < 0.04) { b.state = 'roost'; this.sched(b, t + 20 + 20 * this.r()); return; }
    if (b.state === 'roost') b.state = 'idle';
    const p = clamp(act * 1.1 + (b.reply > t && act > 0.1 ? 0.5 : 0), 0, 1); // answering a neighbour, only in its singing hours
    if (this.on.birds && this.r() < p) this.sing(b, t);
    const g = S.gap[0] + (S.gap[1] - S.gap[0]) * this.r();
    this.sched(b, t + g / Math.max(0.25, act + 0.15));
  }
  sing(b, t) {
    const h = this.out.play(b.S.song, b, b.S.db, { cat: 'creatures', prio: 0, rate: 0.97 + 0.06 * this.r(), who: b }); b.sang = t; b.songs++; this.songs = (this.songs || 0) + 1;
    this.emit({ kind: b.S.song === 'drum' ? 'drum' : 'song', x: b.x, y: b.y, z: b.z, db: b.S.db, src: 'bird', srcObj: b, sp: b.sp, who: `${b.sp} ${b.id}` }, t);
    return h;
  }
  call(b, t, cause, quiet) { // alarm call: chip (songbirds) or the jay's scream; quiet = a watchful chip, not a warning
    b.lastAlarm = t; const name = quiet ? 'chip' : b.S.alarm || 'chip', db = name === 'jay' ? b.S.db : b.S.db - (quiet ? 14 : 6);
    this.out.play(name, b, db, { cat: 'creatures', prio: quiet ? 0 : 6, rate: 0.95 + 0.1 * this.r(), who: b });
    const depth = cause && cause.kind === 'alarm' ? (cause.depth || 0) + 1 : 0; // how many birds the warning has passed through
    const ev = this.emit({ kind: quiet ? 'call' : 'alarm', depth, x: b.x, y: b.y, z: b.z, db, src: 'bird', srcObj: b, sp: b.sp, who: `${b.sp} ${b.id}`, cause: cause ? cause.id : 0 }, t);
    if (!quiet) this.note(t, `${b.sp} ${b.id} alarm call`, ev, cause);
    return ev;
  }
  fly(b, to, t, startled, cause) {
    const from = [b.x, b.y, b.z], d = Math.hypot(to[0] - from[0], to[2] - from[2]), dur = 1 + d / 9;
    b.flight = { from, to, t0: t, t1: t + dur };
    const pos = (tt) => { const u = clamp((tt - t) / dur, 0, 1), e = u * u * (3 - 2 * u); return [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e + Math.sin(Math.PI * u) * 3, from[2] + (to[2] - from[2]) * e]; };
    this.out.play('flutter', b, startled ? 64 : 56, { cat: 'creatures', prio: startled ? 4 : 0, move: pos, who: b });
    const ev = startled ? this.emit({ kind: 'flutter', x: b.x, y: b.y, z: b.z, db: 64, src: 'bird', srcObj: b, who: `${b.sp} ${b.id}`, cause: cause ? cause.id : 0 }, t) : null;
    b.x = to[0]; b.y = to[1]; b.z = to[2]; // logically there; the sound travels with the flight
    return ev;
  }
  hear(b, ev, L, d, t) {
    const S = b.S, w = THREAT[ev.kind] ?? 0;
    if (ev.kind === 'song') { if (ev.sp === b.sp && L > 38 && b.alertUntil < t && this.r() < 0.35) b.reply = t + 4; return; } // countersinging
    if (ev.kind === 'alarm') { // communication: watch out
      if (L < 42) return; // a warning matters to the birds near it, not to the whole forest
      const first = b.alertUntil < t; b.alertUntil = Math.max(b.alertUntil, t + 10 + 15 * this.r()); if (b.state !== 'flee' && b.state !== 'away') b.state = 'alert';
      if (first) { this.cause(ev, 'alert'); if (S.sentinel && (ev.depth || 0) < 2 && t - b.lastAlarm > 30 && this.r() < 0.5) this.call(b, t, ev); } // jays pass a warning on, briefly
      return;
    }
    if (w <= 0) return;
    const L2 = L + 10 * Math.log10(w);
    if (L2 > S.startle && d < S.fleeD && b.state !== 'flee' && b.state !== 'away') { // fly off, away from the sound
      const ax = b.x - ev.x, az = b.z - ev.z, l = Math.hypot(ax, az) || 1, far = 16 + 18 * this.r();
      let to = [b.x + ax / l * far + (this.r() - 0.5) * 8, 0, b.z + az / l * far + (this.r() - 0.5) * 8];
      to[0] = clamp(to[0], -this.A.half + 2, this.A.half - 2); to[2] = clamp(to[2], -this.A.half + 2, this.A.half - 2);
      const gy = this.A.H(to[0], to[2]); to[1] = S.habitat === 'under' ? gy + 1 + this.r() : gy + S.perch[0] + (S.perch[1] - S.perch[0]) * this.r();
      b.state = 'flee'; b.alertUntil = t + 30 + 30 * this.r();
      const fev = this.fly(b, to, t, true, ev); this.cause(ev, 'fled');
      this.note(t, `${b.sp} ${b.id} startled (${Math.round(L)} dB at ${Math.round(d)} m): flies off`, fev || ev, ev);
      if (S.alarmP > 0 && this.r() < S.alarmP && t - b.lastAlarm > 4) this.heap.push(t + 0.15 + 0.3 * this.r(), { alarm: b, ev });
      this.sched(b, b.flight.t1);
      return;
    }
    if (L2 > S.alert) {
      const first = b.alertUntil < t; b.alertUntil = Math.max(b.alertUntil, t + 8 + 18 * this.r() + (L2 - S.alert) * 0.6); if (b.state === 'idle' || b.state === 'roost') b.state = 'alert';
      if (first) { this.cause(ev, 'alert'); if (S.alarmP > 0 && L2 > S.alert + 6 && this.r() < 0.35 * S.alarmP && t - b.lastAlarm > 5) this.heap.push(t + 0.3 + 0.6 * this.r(), { alarm: b, ev }); }
    }
  }
  cause(ev, what) { ev.fx = ev.fx || {}; ev.fx[what] = (ev.fx[what] || 0) + 1; }
  // ---- the walker (placeholder for a zombie, no geometry): wanders slowly, turns toward what it hears, loses interest
  spawnWalker(t, near, range = [30, 1e9]) {
    const A = this.A, r = this.r; let x = 0, z = 0;
    for (let k = 0; k < 200; k++) { x = (r() * 2 - 1) * (A.half - 6); z = (r() * 2 - 1) * (A.half - 6); const d = near ? Math.hypot(x - near[0], z - near[2]) : 1e3; if (!near || d > range[0] && d < range[1]) break; }
    this.walker = { x, z, y: A.H(x, z), state: 'wander', tx: x, tz: z, until: t + 5, foot: 0, nextGroan: t + 6 + 10 * r(), heard: null, path: [] };
    this.heap.push(t + 1, { walk: this.walker });
    this.note(t, `walker appears ${Math.round(this.distL(this.walker))} m away`, null);
  }
  walkStep(w, t) {
    if (!this.on.walker || this.walker !== w) return;
    const A = this.A, r = this.r, inv = w.state === 'investigate';
    const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz), sp = inv ? 0.95 : 0.45, dt = 1.05 + 0.25 * r();
    if (w.state === 'linger' && t > w.until) { w.state = 'wander'; this.note(t, `walker lost interest (${Math.round(this.distL(w))} m away)`, null); }
    if (w.state === 'wander' && (d < 1 || t > w.until)) { const a = r() * Math.PI * 2, L = 6 + 10 * r(); w.tx = clamp(w.x + Math.cos(a) * L, -A.half + 4, A.half - 4); w.tz = clamp(w.z + Math.sin(a) * L, -A.half + 4, A.half - 4); w.until = t + 12 + 15 * r(); }
    if (inv && d < 2) { w.state = 'linger'; w.until = t + 8 + 8 * r(); this.note(t, `walker reached the sound's place, ${Math.round(this.distL(w))} m from you: lingers`, null, w.heard); }
    const moving = w.state !== 'linger' && !(w.state === 'wander' && r() < 0.25);
    if (moving && d > 0.3) {
      const st = Math.min(d, sp * dt); w.x += dx / d * st; w.z += dz / d * st; w.y = A.H(w.x, w.z);
      const surf = A.s.wear(w.x, w.z) > 0.5 ? 'dirt' : 'litter';
      this.out.play(surf === 'dirt' ? 'step_dirt' : 'scuff', { x: w.x, y: w.y + 0.05, z: w.z }, inv ? 60 : 57, { cat: 'creatures', prio: 5, rate: 0.82 + 0.1 * r(), who: w });
      this.emit({ kind: 'scuff', x: w.x, y: w.y + 0.1, z: w.z, db: inv ? 60 : 57, src: 'walker', srcObj: w, who: 'walker' }, t);
      w.path.push([t, w.x, w.z]); if (w.path.length > 200) w.path.shift();
    }
    if (t > w.nextGroan) { this.out.play('groan', { x: w.x, y: w.y + 1.6, z: w.z }, 68, { cat: 'creatures', prio: 7, rate: 0.9 + 0.15 * r(), who: w }); this.emit({ kind: 'groan', x: w.x, y: w.y + 1.6, z: w.z, db: 68, src: 'walker', srcObj: w, who: 'walker' }, t); w.nextGroan = t + (inv ? 4 + 6 * r() : 9 + 14 * r()); }
    this.heap.push(t + dt, { walk: w });
  }
  walkerHear(w, ev, L, d, t) {
    const k = WALKER_HEARS[ev.kind] || 0, L2 = L + 10 * Math.log10(k);
    if (L2 < 27) return;
    const keep = w.state === 'investigate' ? (w.interest || 0) - 1.5 * (t - w.heardT) : -1e9; // the sound it follows fades in its memory
    if (L2 < keep) return; // a fainter sound does not draw it away from a louder one
    w.interest = L2; w.heardT = t; const prevKind = w.heardKind; w.heardKind = ev.kind;
    const err = d * 0.12, tx = ev.x + (this.r() - 0.5) * 2 * err, tz = ev.z + (this.r() - 0.5) * 2 * err;
    const was = w.state === 'investigate';
    w.state = 'investigate'; w.tx = tx; w.tz = tz; w.heard = ev; w.until = t + 60; this.cause(ev, 'walker');
    if (!was || prevKind !== ev.kind) this.note(t, `walker hears the ${ev.kind} (${Math.round(L)} dB at ${Math.round(d)} m): ${was ? 'turns toward it' : 'starts toward it'}`, ev, ev);
  }
  // ---- the time wheel
  tick(t) {
    let n = 0;
    while (this.heap.peek() <= t && n < 200) {
      const tt = this.heap.peek(), it = this.heap.pop(); n++;
      if (it.S) { if (it.next === tt) this.wake(it, t); }
      else if (it.hear) this.hear(it.hear, it.ev, it.L, it.d, t);
      else if (it.alarm) { if (t - it.alarm.lastAlarm > 3) this.call(it.alarm, t, it.ev); }
      else if (it.home) { const b = it.home; if (it.at !== b.homeAt) continue; if (b.alertUntil < t && (b.state === 'alert' || b.state === 'idle')) { b.state = 'away'; b.homeAt = 0; this.sched(b, t + 0.1); } else { b.homeAt = t + 20; this.heap.push(b.homeAt, { home: b, at: b.homeAt }); } }
      else if (it.walk) this.walkStep(it.walk, t);
      else if (it.walkerHear) { if (this.walker === it.walkerHear) this.walkerHear(it.walkerHear, it.ev, it.L, it.d, t); }
      else if (it.ear) { if (it.ear.alive !== false && this.ears.includes(it.ear)) it.ear.onHear(it.ev, it.L, it.d, t); }
    }
    return n;
  }
  distL(o) { const L = this.out.listener(); return Math.hypot(o.x - L[0], o.z - L[2]); }
  // the life around the listener: how many of the creatures that would be singing or calling now within 40 m (birds) /
  // 20 m (insects) are not silenced; 1 = undisturbed, 0 = everything has gone quiet
  life(t) {
    const L = this.out.listener(); let exp = 0, got = 0;
    for (const b of this.birds) { const d = Math.hypot(b.x - L[0], b.z - L[2]); if (d > 40) continue; const a = this.activity(b.S); exp += a; if (b.alertUntil <= t && b.state !== 'flee' && b.state !== 'away') got += a; }
    const ca = this.cricketAct(), ha = this.hopperAct();
    for (const c of this.insects) { const d = Math.hypot(c.x - L[0], c.z - L[2]); if (d > 20) continue; const a = c.cr * ca + c.gh * ha; exp += a * 0.5; if (c.silentUntil <= t) got += a * 0.5; }
    return { life: exp > 0.05 ? got / exp : 1, expected: exp };
  }
}
