// Arcade Campaign: a continuous run through composed environments, each stage a score of beats. A beat waits for its
// cue (where the player is, what has happened), then plays: it releases zombies from hidden places, lays out pickups,
// shows a line of text; it ends when its zombies are dealt with or the player has moved on. Nothing here renders or
// simulates on its own: it drives the Zombie Lab's world, horde, player and pickups (src/zombie/lab.js).
//
// Stage 1, The Abandoned Village (map: src/village.js). About three minutes on a good run:
//   1 arrival        the road above the village; a pistol on a crate, ammunition beside it; nothing else for a while
//   2 first contact  one zombie comes round the first cottage as you reach it
//   3 the street     three at staggered distances: one steps out of a cottage's open door, one comes from between the
//                    cottages, one stands at the far end with its back to you
//   4 behind you     once you are past the sixth cottage, one comes out of its door behind you (out of view: heard first)
//   5 the courtyard  five from the buildings round it in three waves: out of two doorways, then the barn and a third
//                    house, then one from behind; ammunition on a crate by the well, in plain view
//   6 departure      a quiet passage north into the forest; the stage ends at its edge
// Dying restarts the stage at the last checkpoint (the road, the street, the courtyard), with a full magazine.
import { VILLAGE, doorOf } from '../village.js';

const SPAWNS = VILLAGE.spawns;
export const STAGES = {
  village: {
    title: 'STAGE 1 · THE ABANDONED VILLAGE', next: 'Stage 2 is not built yet', checkpoints: VILLAGE.checkpoints,
    // pickups laid out when the stage (re)starts: on the crates flagged gun / ammo in the map; beat = the beat they belong to
    pickups: [{ on: 'gun', kind: 'gun', beat: 0 }, { on: 'ammo', near: [5.9, 38.7], ammo: 24, beat: 0 }, { on: 'ammo', near: [4.3, 2.8], ammo: 18, beat: 2 }, { on: 'ammo', near: [2.3, -14.2], ammo: 36, beat: 4 }],
    beats: [
      { id: 'arrival', cp: 'start',
        enter: (c) => { c.say('STAGE 1 · THE ABANDONED VILLAGE', 6); c.later(7, () => { if (!c.P.armed) c.say('a pistol lies on the crate beside the road', 8); }); },
        done: (c) => c.P.armed && c.z() < 30.5 },
      { id: 'contact', // first contact: as the first cottage comes near, one comes round its far side
        enter: (c) => c.spawn('first', { tag: 'contact', groan: 1.2 }),
        done: (c) => c.cleared('contact') || c.z() < 14 },
      { id: 'street', cp: 'street', ready: (c) => c.z() < 18.5,
        enter: (c) => { c.spawn('door:h3', { tag: 'street', groan: 0.8 }); c.later(3.5, () => c.spawn('streetE', { tag: 'street', groan: 1 }));
          c.spawn('streetFar', { tag: 'street', called: false, state: 'idle', yaw: Math.PI, until: 999, groan: 6 }); }, // at the far end, facing away: it turns at the shots
        done: (c) => c.cleared('street') || c.z() < -7 },
      { id: 'behind', ready: (c) => c.z() < -3.2, // past the sixth cottage: one comes out of its door behind you, groaning, its steps on the road
        enter: (c) => c.later(1.2, () => c.spawn('door:h6', { tag: 'behind', groan: 0.2, loud: true, unseen: true })),
        done: (c) => c.cleared('behind') || c.t() > 45 || c.dCourt() < 9.8 }, // or the courtyard comes first: it plays on there
      { id: 'court', cp: 'court', ready: (c) => c.dCourt() < 9.4 || c.z() < -20,
        enter: (c) => { c.spawn('door:h7', { tag: 'court', groan: 0.6 }); c.later(1.4, () => c.spawn('door:h9', { tag: 'court', groan: 1.0 }));
          c.later(5.5, () => { c.spawn('door:h11', { tag: 'court', groan: 0.4 }); c.later(1.6, () => c.spawn('door:h8', { tag: 'court', groan: 1.2 })); });
          c.when(() => c.spawned('court') >= 4 && (c.t() > 13 || c.alive('court') <= 1), () => c.spawn('courtS', { tag: 'court', groan: 0.3, loud: true, unseen: true })); },
        done: (c) => c.spawned('court') === 5 && c.cleared('court') },
      { id: 'depart',
        enter: (c) => { c.say('the courtyard falls quiet', 5); c.later(6, () => c.say('the road goes on north, into the forest', 6)); },
        done: (c) => c.z() < -40 && c.cleared() },
    ],
  },
};

export class Campaign {
  // L: the lab's handles { W, H, P, G, bf, place(x, z, yaw), end() }
  constructor(L, key = 'village') { this.L = L; this.key = key; this.S = STAGES[key]; this.cp = 'start'; this.st = { started: 0, deaths: 0, log: [] }; }
  get P() { return this.L.P; }
  // ---- the beat's helpers
  z() { return this.P.head[2]; }
  dCourt() { const c = VILLAGE.court.c; return Math.hypot(this.P.head[0] - c[0], this.P.head[2] - c[1]); }
  t() { return this.L.W.now - this.beatT; }
  say(text, secs = 4) { this.msg = { text, until: this.L.W.now + secs }; }
  later(secs, fn) { this.jobs.push({ at: this.L.W.now + secs, fn, beat: this.i }); }
  when(cond, fn) { this.jobs.push({ cond, fn, beat: this.i }); }
  mine(tag) { return this.L.H.list.filter((z) => z.camp && (!tag || z.tag === tag)); }
  alive(tag) { return this.mine(tag).filter((z) => z.state !== 'dead').length; }
  cleared(tag) { return this.alive(tag) === 0 && this.jobs.every((j) => !tag || j.beat !== this.i); }
  spawned(tag) { return this.count[tag] || 0; }
  // is a point in front of you and in the open? (unseen spawns wait until it is not)
  inView(x, z) { const W = this.L.W, P = this.P, yaw = this.L.view ? this.L.view() : 0, dx = x - P.head[0], dz = z - P.head[2], d = Math.hypot(dx, dz) || 1;
    return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d > 0.45 && W.sight(x, W.H(x, z) + 1.5, z, P.head[0], P.head[1], P.head[2], 60) > 0.05; }
  // a zombie at a named spot, or ('door:<house>') stepping out of a cottage's doorway
  spawn(where, o = {}) {
    const door = where.startsWith('door:') ? doorOf(where.slice(5)) : null, [x, z] = door ? [door.ix, door.iz] : SPAWNS[where], W = this.L.W, called = o.called !== false;
    if (o.unseen && this.inView(door ? door.x : x, door ? door.z : z)) { this.when(() => !this.inView(door ? door.x : x, door ? door.z : z), () => this.spawn(where, { ...o, unseen: false })); return null; }
    const Z = this.L.H.spawnAt(x, z, { tag: o.tag, state: o.state || (called ? 'investigate' : 'idle'), yaw: o.yaw ?? Math.atan2(this.P.head[0] - x, this.P.head[2] - z), until: o.until ?? 40, called, groan: o.groan,
      raw: !!door, emerge: door ? { nx: door.nx, nz: door.nz, until: W.now + 1.2 } : null });
    Z.camp = true; Z.loud = !!o.loud; if (called) { Z.tx = this.P.head[0]; Z.tz = this.P.head[2]; }
    this.count[o.tag] = (this.count[o.tag] || 0) + 1; this.st.log.push({ t: +W.now.toFixed(1), beat: this.beat().id, where, d: +Math.hypot(this.P.head[0] - x, this.P.head[2] - z).toFixed(1), seen: +W.sight(Z.x, Z.y + 1.6, Z.z, this.P.head[0], this.P.head[1], this.P.head[2], 80).toFixed(2) });
    return Z;
  }
  beat() { return this.S.beats[this.i]; }
  // ---- (re)start at a checkpoint: the stage's zombies go, the pickups not yet taken (or belonging to later beats) come back
  start(cp = 'start') {
    const L = this.L, S = this.S, k = Math.max(0, S.beats.findIndex((b) => b.cp === cp)), P = this.P;
    this.cp = cp; this.i = k; this.entered = false; this.jobs = []; this.count = {}; this.msg = null; this.done = false;
    L.H.clear(); L.G.loot.length = 0; L.G.drops.length = 0;
    this.taken = this.taken || {};
    S.pickups.forEach((q, n) => { if (q.beat >= k) this.taken[n] = false; if (!this.taken[n]) this.lay(q, n); });
    const at = S.checkpoints[cp]; L.place(at[0], at[1], at[2]);
    if (k === 0) { P.armed = false; P.mag = 0; P.reserve = 0; this.snap = null; }
    else { P.armed = true; P.mag = P.cfg.mag; P.reserve = Math.max(this.snap ? this.snap.reserve : 0, 24); }
    P.hp = P.cfg.health; P.alive = true; P.reloadUntil = 0; P.pendingAmmo = 0;
    this.beatT = L.W.now; if (k === 0) this.st.started = L.W.now;
    this.go();
  }
  lay(q, n) { // a pickup resting on its crate
    const rs = this.L.bf.village.rects.filter((o) => o[q.on]); let o = rs[0];
    if (q.near) for (const r of rs) if (Math.hypot(r.cx - q.near[0], r.cz - q.near[1]) < Math.hypot(o.cx - q.near[0], o.cz - q.near[1])) o = r;
    this.L.G.loot.push({ x: o.cx, y: o.top + 0.06, z: o.cz, vx: 0, vy: 0, vz: 0, yaw: Math.atan2(o.s, o.c), rest: true, ammo: q.ammo || 0, kind: q.kind || 'ammo', t0: this.L.W.now - 1, camp: n });
  }
  go() { // enter the current beat when its cue comes
    const b = this.beat(); if (!b || this.entered) return;
    if (b.ready && !b.ready(this)) return;
    this.entered = true; this.beatT = this.L.W.now;
    if (b.cp) { this.cp = b.cp; this.snap = { reserve: this.P.reserve + this.P.mag }; }
    b.enter(this);
  }
  picked(b) { if (b.camp != null) this.taken[b.camp] = true; }
  // ---- once per frame (after the horde and the player)
  step() {
    if (this.done) return;
    const W = this.L.W;
    for (const j of this.jobs.slice()) if (j.at != null ? W.now >= j.at : j.cond()) { this.jobs.splice(this.jobs.indexOf(j), 1); j.fn(); }
    for (const z of this.mine()) if (z.loud && z.state !== 'dead' && W.now > z.nextGroan - 0.01) z.nextGroan = Math.min(z.nextGroan, W.now + 2.2); // heard coming
    this.unstick();
    if (!this.entered) { this.go(); return; }
    const b = this.beat();
    if (b.done(this)) {
      this.i++; this.entered = false;
      if (this.i >= this.S.beats.length) { this.done = true; this.L.end(); return; }
      this.go();
    }
  }
  // a zombie of the stage that has made no headway toward you for a long while (caught on a corner) is moved closer, out of sight
  unstick() {
    const W = this.L.W, P = this.P; if (!P.alive) return;
    for (const z of this.mine()) { if (z.state === 'dead' || !z.called) continue;
      const d = Math.hypot(z.x - P.head[0], z.z - P.head[2]);
      if (z.best == null || d < z.best - 2) { z.best = d; z.bestT = W.now; }
      else if (W.now - z.bestT > 22 && d > 12) { this.L.H.relocate(z, P); z.best = null; } }
  }
  lines() { // HUD: the stage and the current message
    const out = [], W = this.L.W;
    if (this.msg && W.now < this.msg.until) out.push(this.msg.text);
    if (this.done) return out;
    const left = this.alive(); if (left && this.i >= 5) out.push(`${left === 1 ? 'one is' : `${left} are`} still following you`);
    return out;
  }
}
