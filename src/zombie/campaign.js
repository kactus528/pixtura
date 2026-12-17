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
//   6 departure      a quiet passage north into the forest; the stage ends as you take it (or 40 s after the village is clear)
// Dying restarts the stage at the last checkpoint (the road, the street, the courtyard), with a full magazine.
//
// Stage 2, The Deep Woods (map: src/woods.js). About four minutes. Beats cue on how far along the trail you are (s, metres):
//   1 into the forest  the trail winds down from a rise into the densest woods: trees, light, sound; nothing else
//   2 between the trees two come through the understory from either side of the trail
//   3 the pursuit      three come up the trail behind you, one after another, heard before they are seen; one more
//                      waits farther on. Turn and fight, or keep going
//   4 the clearing     the trees open on a clearing: an old oak, a hunters' cold fire, a crate of ammunition. Quiet
//   5 encirclement     three come out of the tree line round the clearing, a little apart; then a group of three from
//                      the other side
//   6 the climb        the trail climbs in tight bends between boulders and fallen trunks: one waits round each of four
//   7 the overlook     the trees end at the rim of a rocky ravine (the next stage). Nothing comes; the stage ends
// The stage starts armed (the pistol and the ammunition carried from stage 1, or a full magazine and 48 rounds).
//
// Stage 3, The Ravine (map: src/ravine.js, a volume map). About three minutes. Beats cue on s, metres along the ravine:
//   1 descent         the path sinks between rising rock walls; nothing comes
//   2 elevated        two appear up on the plateau at the heads of the ledge paths and come down them; a third follows
//   3 the bottleneck  in the slot, three come at you from ahead, round its bends, one after another
//   4 from behind     once you are fighting them, two come down the ravine behind you, heard well before they arrive
//   5 the basin       the ravine opens on a basin with a stone arch; ammunition on a rock at its foot; two groups of three
//                     come down the basin's other ways in (north-west, south), the second when the first is thinning
//   6 the cave mouth  the cave in the south-west cliff: the wind and the birds fall away as you go in; the stage ends inside
import { VILLAGE, doorOf } from '../village.js';
import { WOODS, trailS, trailAt, rimZ } from '../woods.js';
import { RAVINE, ravineS, ravineAt } from '../ravine.js';

export const STAGES = {
  village: {
    title: 'STAGE 1 · THE ABANDONED VILLAGE', next: 'next: Stage 2 · The Deep Woods', nextScene: 'woods', checkpoints: VILLAGE.checkpoints, spawns: VILLAGE.spawns,
    cpNames: { start: 'the road', street: 'the street', court: 'the courtyard' }, followFrom: 5,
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
        step: (c) => { if (c.t() > 35) c.rally('court'); }, // a straggler of the courtyard comes out to you, heard
        done: (c) => c.spawned('court') === 5 && c.cleared('court') },
      { id: 'depart', // the stage ends at the forest's edge once the village is clear: any zombie left (one walked past, one
        // still in the street) now comes after you, groaning, so it can be found by ear
        enter: (c) => { c.say('the courtyard falls quiet', 5); c.later(6, () => c.say('the road goes on north, into the forest', 6)); },
        step: (c) => c.rally(),
        done: (c) => c.cleared() && (c.z() < -24 || c.t() > 40) }, // clear, and out of the courtyard onto the north road (or 40 s on: no invisible finish line to hunt for)
    ],
  },
  woods: {
    title: 'STAGE 2 · THE DEEP WOODS', next: 'next: Stage 3 · The Ravine', nextScene: 'ravine', checkpoints: WOODS.checkpoints, spawns: WOODS.spawns, trail: true, armed: 48, restartAmmo: 36,
    cpNames: { start: 'the way down', valley: 'the valley', clearing: 'the clearing', climb: 'the climb' }, followFrom: 99,
    okAt: (x, z) => z > rimZ(x) + 1.5, // never in the ravine (a zombie moved closer must not land in it)
    pickups: [{ on: 'ammo', near: [-12.0, 26.0], ammo: 18, beat: 1 }, { on: 'ammo', near: [-20.0, -8.0], ammo: 48, beat: 3 }, { on: 'ammo', near: [-12.0, -10.0], ammo: 24, beat: 5 }, { on: 'ammo', near: [10.0, -24.0], ammo: 12, beat: 5 }],
    beats: [
      { id: 'into', cp: 'start',
        enter: (c) => { c.say('STAGE 2 · THE DEEP WOODS', 6); c.later(9, () => c.say('the trail goes down into the trees', 5)); },
        done: (c) => c.s() > 45 },
      { id: 'flank', cp: 'valley', ready: (c) => c.s() > 45, // two through the understory, from either side of the trail
        enter: (c) => { c.spawn('flankS', { tag: 'flank', groan: 0.6 }); c.later(1.3, () => c.spawn('flankN', { tag: 'flank', groan: 1.4 })); },
        done: (c) => c.cleared('flank') || c.s() > 66 },
      { id: 'pursuit', ready: (c) => c.s() > 60, // up the trail behind you, one after another; one more farther on
        enter: (c) => { const at = c.s();
          c.spawn(trailAt(at - 17, 2.4), { tag: 'pursuit', groan: 0.2, loud: true, unseen: true });
          c.later(1.8, () => c.spawn(trailAt(at - 20, -2.8), { tag: 'pursuit', groan: 0.9, loud: true, unseen: true }));
          c.later(2.6, () => c.say('footsteps on the trail behind you', 4));
          c.later(3.8, () => c.spawn(trailAt(at - 23, 1.2), { tag: 'pursuit', groan: 1.5, loud: true, unseen: true }));
          c.later(5.5, () => c.spawn('ahead', { tag: 'pursuit', groan: 0.5, unseen: true })); },
        done: (c) => (c.spawned('pursuit') === 4 && c.cleared('pursuit')) || c.dClear() < WOODS.clearing.r },
      { id: 'clearing', cp: 'clearing', ready: (c) => c.dClear() < WOODS.clearing.r + 0.5, // the trees open; ammunition by the cold fire; a while of quiet
        enter: (c) => { c.say('a clearing', 4); c.when(() => c.alive() === 0, () => c.later(2.5, () => c.say('a hunters\' camp · ammunition by the cold fire', 5))); },
        done: (c) => (c.alive() === 0 && c.t() > 15) || c.s() > 120 },
      { id: 'ring', // out of the tree line round the clearing: three, a little apart; then three more from the other side
        enter: (c) => { c.spawn('ringW', { tag: 'ring', groan: 0.4, unseen: true }); c.later(2.4, () => c.spawn('ringN', { tag: 'ring', groan: 0.9, unseen: true }));
          c.later(4.8, () => c.spawn('ringSW', { tag: 'ring', groan: 1.3, unseen: true }));
          c.when(() => c.spawned('ring') >= 3 && (c.alive('ring') <= 1 || c.t() > 24), () => { c.spawn('ringE', { tag: 'ring', groan: 0.3, loud: true, unseen: true });
            c.later(2.2, () => c.spawn('ringSE', { tag: 'ring', groan: 0.8, unseen: true })); c.later(4.4, () => c.spawn('ringS', { tag: 'ring', groan: 1.2, unseen: true })); }); },
        done: (c) => c.spawned('ring') === 6 && c.cleared('ring') },
      { id: 'climb', cp: 'climb', ready: (c) => c.s() > 110, // one round each of the climb's four bends, released as you come near it
        enter: (c) => { c.say('the trail climbs', 4);
          [['bend1', 115], ['bend2', 125], ['bend3', 134], ['bend4', 143]].forEach(([w, s], i) => c.when(() => c.s() > s, () => c.spawn(w, { tag: 'climb', groan: 0.5 + 0.3 * i, unseen: true }))); },
        done: (c) => c.spawned('climb') === 4 && c.cleared('climb') },
      { id: 'overlook', ready: (c) => c.d(WOODS.overlook) < 5, // the trees end at the rim: the ravine below. Nothing comes
        enter: (c) => { c.say('the trees end at the rim of a ravine', 6); c.later(6.5, () => c.say('the way on is down there, among the rocks', 6)); },
        done: (c) => c.t() > 13 },
    ],
  },
  ravine: {
    title: 'STAGE 3 · THE RAVINE', next: 'Stage 4 is not built yet', checkpoints: RAVINE.checkpoints, spawns: RAVINE.spawns, armed: 48, restartAmmo: 36,
    cpNames: { start: 'the head of the ravine', slot: 'the slot', basin: 'the basin' }, followFrom: 4, sOf: ravineS,
    pickups: [{ at: RAVINE.ammo, ammo: 48, beat: 3 }, { at: [16.4, 13.9], ammo: 18, beat: 2 }],
    beats: [
      { id: 'descent', cp: 'start',
        enter: (c) => { c.say('STAGE 3 · THE RAVINE', 6); c.later(8, () => c.say('the path goes down between the rocks', 5)); },
        done: (c) => c.s() > 13 },
      { id: 'elevated', ready: (c) => c.s() > 13, // up on the rim first, in plain view against the sky; then down the ledge paths
        enter: (c) => { c.spawn('ledgeE', { tag: 'ledge', groan: 0.8 }); c.later(2.2, () => c.spawn('ledgeW', { tag: 'ledge', groan: 1.5 }));
          c.later(3.5, () => c.say('up on the rim', 4)); c.when(() => c.spawned('ledge') >= 2 && (c.alive('ledge') <= 1 || c.t() > 20), () => c.spawn('rimW', { tag: 'ledge', groan: 0.6 })); },
        done: (c) => (c.spawned('ledge') === 3 && c.cleared('ledge')) || c.s() > 52 },
      { id: 'neck', cp: 'slot', ready: (c) => c.s() > 45, // the slot: three from ahead, round the bends
        enter: (c) => { c.say('the ravine narrows', 4);
          c.when(() => c.s() > 50, () => { c.spawn('slot1', { tag: 'neck', groan: 0.5, unseen: true }); c.later(2.6, () => c.spawn('slot2', { tag: 'neck', groan: 1.0, unseen: true })); c.later(5.2, () => c.spawn('slot3', { tag: 'neck', groan: 1.4, unseen: true })); });
          c.when(() => c.spawned('neck') >= 2 && (c.L.P.shots > c.shots0 + 2 || c.t() > 22), () => { // engaged ahead: two come down the ravine behind you, heard first
            const at = c.s(); c.spawn(ravineAt(Math.max(4, at - 22), 0.4), { tag: 'behind', groan: 0.2, loud: true, unseen: true });
            c.later(2.4, () => c.say('something behind you, coming down the ravine', 4)); c.later(3.6, () => c.spawn(ravineAt(Math.max(2, at - 26), -0.4), { tag: 'behind', groan: 0.9, loud: true, unseen: true })); }); },
        done: (c) => (c.spawned('neck') === 3 && c.spawned('behind') === 2 && c.cleared('neck') && c.cleared('behind')) || c.s() > 92 },
      { id: 'basin', cp: 'basin', ready: (c) => c.s() > 80, // the basin: ammunition at the arch, then two groups through the other passages
        enter: (c) => { c.say('the ravine opens', 4); c.later(4.5, () => c.say('ammunition by the stone arch', 5));
          c.later(9, () => { c.spawn('nw1', { tag: 'basin', groan: 0.4, unseen: true, minD: 8 }); c.later(1.6, () => c.spawn('nw2', { tag: 'basin', groan: 1.1, unseen: true, minD: 8 })); c.later(3.2, () => c.spawn('basinW', { tag: 'basin', groan: 0.7, unseen: true, minD: 8 })); });
          c.when(() => c.spawned('basin') >= 3 && (c.alive('basin') <= 1 || c.t() > 34), () => { c.spawn('s1', { tag: 'basin', groan: 0.3, loud: true, unseen: true, minD: 8 }); c.later(2, () => c.spawn('s2', { tag: 'basin', groan: 0.9, unseen: true, minD: 8 })); c.later(4, () => c.spawn('slot2', { tag: 'basin', groan: 1.3, unseen: true, minD: 12 })); }); },
        done: (c) => (c.spawned('basin') === 6 && c.cleared('basin')) || c.d(RAVINE.mouth) < 8 }, // or you run for the cave: the rest follow you in
      { id: 'cave', // the cave mouth: the outside falls quiet as you go in
        enter: (c) => { c.say('the basin is still', 4); c.later(5, () => c.say('the way on is the cave', 5)); },
        step: (c) => c.L.enclose && c.L.enclose(Math.max(0, Math.min(1, (9 - c.d(RAVINE.mouth)) / 12))),
        done: (c) => c.d(RAVINE.mouth) < 1.5 || ravineS(c.L.P.head[0], c.L.P.head[2])[0] > 116 },
    ],
  },
};

export class Campaign {
  // L: the lab's handles { W, H, P, G, bf, place(x, z, yaw), end() }
  constructor(L, key = 'village') { this.L = L; this.key = key; this.S = STAGES[key]; this.cp = 'start'; this.st = { started: 0, deaths: 0, log: [] }; L.H.okAt = this.S.okAt || null; }
  get P() { return this.L.P; }
  // ---- the beat's helpers
  z() { return this.P.head[2]; }
  dCourt() { const c = VILLAGE.court.c; return Math.hypot(this.P.head[0] - c[0], this.P.head[2] - c[1]); }
  d(p) { return Math.hypot(this.P.head[0] - p[0], this.P.head[2] - p[1]); }
  dClear() { return this.d(WOODS.clearing.c); }
  s() { return (this.S.sOf || trailS)(this.P.head[0], this.P.head[2])[0]; } // how far along the stage's trail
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
  // a zombie at a named spot, at [x, z], or ('door:<house>') stepping out of a cottage's doorway
  spawn(where, o = {}) {
    const door = typeof where === 'string' && where.startsWith('door:') ? doorOf(where.slice(5)) : null, [x, z] = door ? [door.ix, door.iz] : Array.isArray(where) ? where : this.S.spawns[where], W = this.L.W, called = o.called !== false;
    if ((o.unseen && this.inView(door ? door.x : x, door ? door.z : z)) || (o.minD && this.d([x, z]) < o.minD)) { /* o.minD: not right beside you either */ this.when(() => !(o.unseen && this.inView(door ? door.x : x, door ? door.z : z)) && !(o.minD && this.d([x, z]) < o.minD), () => this.spawn(where, { ...o, unseen: false, minD: 0 })); return null; }
    const Z = this.L.H.spawnAt(x, z, { tag: o.tag, state: o.state || (called ? 'investigate' : 'idle'), yaw: o.yaw ?? Math.atan2(this.P.head[0] - x, this.P.head[2] - z), until: o.until ?? 40, called, groan: o.groan,
      raw: !!door, emerge: door ? { nx: door.nx, nz: door.nz, until: W.now + 1.2 } : null });
    Z.camp = true; Z.loud = !!o.loud; if (called) { Z.tx = this.P.head[0]; Z.tz = this.P.head[2]; }
    this.count[o.tag] = (this.count[o.tag] || 0) + 1; this.st.log.push({ t: +W.now.toFixed(1), beat: this.beat().id, where: Array.isArray(where) ? where.map((v) => +v.toFixed(1)) : where, d: +Math.hypot(this.P.head[0] - x, this.P.head[2] - z).toFixed(1), seen: +W.sight(Z.x, Z.y + 1.6, Z.z, this.P.head[0], this.P.head[1], this.P.head[2], 80).toFixed(2) });
    return Z;
  }
  beat() { return this.S.beats[this.i]; }
  // ---- (re)start at a checkpoint: the stage's zombies go, the pickups not yet taken (or belonging to later beats) come back
  start(cp = 'start') {
    const L = this.L, S = this.S, k = Math.max(0, S.beats.findIndex((b) => b.cp === cp)), P = this.P;
    this.progT = L.W.now; this.lastAlive = 0; (this.st.beats = this.st.beats || []).push({ restart: cp, t: +L.W.now.toFixed(1) });
    this.cp = cp; this.i = k; this.entered = false; this.jobs = []; this.count = {}; this.msg = null; this.done = false;
    L.H.clear(); L.G.loot.length = 0; L.G.drops.length = 0;
    this.taken = this.taken || {};
    S.pickups.forEach((q, n) => { if (q.beat >= k) this.taken[n] = false; if (!this.taken[n]) this.lay(q, n); });
    const at = S.checkpoints[cp]; L.place(at[0], at[1], at[2]);
    if (k === 0 && S.armed) { P.armed = true; P.mag = P.cfg.mag; P.reserve = Math.max(S.armed, this.L.carry ? this.L.carry.reserve - P.cfg.mag : 0); this.snap = null; } // a later stage: the pistol carried in
    else if (k === 0) { P.armed = false; P.mag = 0; P.reserve = 0; this.snap = null; }
    else { P.armed = true; P.mag = P.cfg.mag; P.reserve = Math.max(this.snap ? this.snap.reserve : 0, S.restartAmmo || 24); }
    P.hp = P.cfg.health; P.alive = true; P.reloadUntil = 0; P.pendingAmmo = 0; if (this.L.enclose) this.L.enclose(0); // back outside
    this.beatT = L.W.now; if (k === 0) this.st.started = L.W.now;
    this.go();
  }
  lay(q, n) { // a pickup resting on its crate (or, at: [x, z], on the ground or a rock there)
    if (q.at) { const W = this.L.W, [x, z] = q.at, g = W.vol ? W.vol.map.ground(x, W.H(x, z) + 1.5, z, 0, 3) ?? W.H(x, z) : W.H(x, z);
      this.L.G.loot.push({ x, y: g + 0.06, z, vx: 0, vy: 0, vz: 0, yaw: 0.4, rest: true, ammo: q.ammo || 0, kind: q.kind || 'ammo', t0: this.L.W.now - 1, camp: n }); return; }
    const rs = this.L.bf.village.rects.filter((o) => o[q.on]); let o = rs[0];
    if (q.near) for (const r of rs) if (Math.hypot(r.cx - q.near[0], r.cz - q.near[1]) < Math.hypot(o.cx - q.near[0], o.cz - q.near[1])) o = r;
    this.L.G.loot.push({ x: o.cx, y: o.top + 0.06, z: o.cz, vx: 0, vy: 0, vz: 0, yaw: Math.atan2(o.s, o.c), rest: true, ammo: q.ammo || 0, kind: q.kind || 'ammo', t0: this.L.W.now - 1, camp: n });
  }
  go() { // enter the current beat when its cue comes
    const b = this.beat(); if (!b || this.entered) return;
    if (b.ready && !b.ready(this)) return;
    this.entered = true; this.beatT = this.L.W.now; this.shots0 = this.P.shots;
    (this.st.beats = this.st.beats || []).push({ id: b.id, t: +this.L.W.now.toFixed(1), at: [+this.P.head[0].toFixed(1), +this.P.head[2].toFixed(1)] }); this.progT = this.L.W.now;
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
    { const n = this.alive(); if (n !== this.lastAlive) { this.lastAlive = n; this.progT = W.now; } } // progress: a beat entered or a zombie down (for the stage log)
    if (!this.entered) { this.go(); return; }
    const b = this.beat(); if (b.step) b.step(this);
    if (b.done(this)) {
      this.i++; this.entered = false;
      if (this.i >= this.S.beats.length) { this.done = true; this.L.end(); return; }
      this.go();
    }
  }
  // the stage's zombies still standing (tag: only those) know where you are and come, groaning: none is left to search for
  rally(tag) {
    const W = this.L.W;
    for (const z of this.mine(tag)) { if (z.state === 'dead' || z.rallied) continue;
      z.rallied = true; z.loud = true; z.until = W.now; if (!z.called) { z.called = true; z.calledT = z.calledAt = W.now; z.calledBest = 1e9; } z.nextGroan = Math.min(z.nextGroan, W.now + 0.5); }
  }
  // a zombie of the stage that has made no headway toward you for a long while (caught on a corner) is moved closer, out of sight
  unstick() {
    const W = this.L.W, P = this.P; if (!P.alive) return;
    for (const z of this.mine()) { if (z.state === 'dead' || !z.called) continue;
      const d = Math.hypot(z.x - P.head[0], z.z - P.head[2]);
      if (z.best == null || d < z.best - 2) { z.best = d; z.bestT = W.now; }
      else if (W.now - z.bestT > 22 && d > 12) { this.L.H.relocate(z, P); z.best = null; } }
  }
  // the stage log (saved for Claude from the artifact): where the stage stands, and every zombie of it still about
  report(why) {
    const W = this.L.W, P = this.P, b = this.beat(), f = (v) => +v.toFixed(1), h = P.head;
    const zs = this.L.H.list.filter((z) => z.camp && z.state !== 'dead').map((z) => ({ tag: z.tag, state: z.state, called: !!z.called, rallied: !!z.rallied,
      at: [f(z.x), f(z.y), f(z.z)], d: f(Math.hypot(z.x - h[0], z.z - h[2])), hp: Math.round(z.hp), sinceBest: z.bestT != null ? f(W.now - z.bestT) : null }));
    const L = [`Arcade stage log · ${this.S.title} · ${why}`, `game time ${f(W.now)} s · stage started ${f(W.now - this.st.started)} s ago · deaths ${this.st.deaths} · checkpoint ${this.cp}`,
      `beat ${this.i + 1}/${this.S.beats.length} ${b ? b.id : '(done)'} · ${this.entered ? `entered ${f(this.t())} s ago` : 'waiting for its cue'} · no progress for ${f(W.now - (this.progT ?? W.now))} s · stage done ${this.done}`,
      `player at ${h.map(f).join(', ')} · health ${Math.round(P.hp)} · ${P.alive ? 'alive' : 'dead'} · ${P.armed ? `ammo ${P.mag}/${P.reserve}` : 'no weapon'}${this.key === 'village' ? ` · ${f(this.dCourt())} m from the courtyard` : ''}`,
      `pending jobs ${this.jobs.length} (${this.jobs.map((j) => (j.at != null ? `at +${f(j.at - W.now)} s` : 'waiting on a condition')).join(', ') || 'none'}) · spawned ${JSON.stringify(this.count)}`,
      `zombies of the stage still about: ${zs.length}`, ...zs.map((z) => '  ' + JSON.stringify(z)),
      'beats: ' + (this.st.beats || []).map((x) => (x.restart ? `[restart at ${x.restart} ${x.t}]` : `${x.id}@${x.t}`)).join(' '),
      'spawn log (last 14): ' + this.st.log.slice(-14).map((x) => JSON.stringify(x)).join(' ')];
    return L.join('\n');
  }
  lines() { // HUD: the stage and the current message
    const out = [], W = this.L.W;
    if (this.msg && W.now < this.msg.until) out.push(this.msg.text);
    if (this.done) return out;
    const left = this.alive(); if (left && this.i >= this.S.followFrom) out.push(`${left === 1 ? 'one is' : `${left} are`} still following you`);
    return out;
  }
}
