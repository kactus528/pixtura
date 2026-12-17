// Zombie Lab: one zombie type. Behaviour is a small state machine (idle, wander, investigate, pursue, attack, hit, dead)
// driven by two senses that both run through the shared world:
//   hearing   each zombie is an ear on the ecosystem: it hears the same events the birds hear (the player's steps, brush,
//             breath, snapped sticks, gunshots, bullet impacts, other zombies attacking), through the same propagation,
//             whether or not the sound is played. Hearing gives a place to investigate, with an error that grows with distance.
//   sight     a periodic look at the player's head and chest through the world's sight march (terrain, trunks, understory,
//             daylight), inside a field of view; seeing long enough turns investigating into pursuit.
// Movement: flow fields over the 2 m cells toward the goal, collision sliding round trunks and logs, terrain following.
// Gore: a hit leaves a wound on the struck capsule and sprays blood (gore.js); a headshot kills and takes the head.
// Body: 11 capsules posed procedurally every frame near the player (walk cycle by distance travelled, reaching arms, a
// lunge, a flinch, a fall); they are both what is drawn (the actor pass) and what bullets hit.
import { rng } from '../sound/synth.js';
import { BLOOD } from './gore.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const Z_DEFAULTS = { count: 12, speed: 1, aggression: 1, detection: 1, hp: 100, damage: 15, respawn: true, respawnDelay: 20, aiHz: 10, simDist: 60, animDist: 25, drawDist: 70, audioDist: 45 };
// hearing: how much each kind of event interests a zombie (0 = ignored)
const HEARS = { step: 1, brush: 0.9, snap: 1.1, breath: 0.8, shot: 1.2, impact: 0.8, reload: 0.7, dry: 0.6, zattack: 0.6, wail: 0.25, alarm: 0.35, flutter: 0.4, groan: 0.12 };
const SKIN = [[0.16, 0.2, 0.15], [0.34, 0.4, 0.31], [0.56, 0.6, 0.47]];
const CLOTH = [[[0.12, 0.1, 0.09], [0.27, 0.22, 0.17], [0.42, 0.35, 0.26]], [[0.09, 0.11, 0.15], [0.2, 0.24, 0.3], [0.33, 0.38, 0.44]], [[0.14, 0.13, 0.08], [0.3, 0.29, 0.18], [0.46, 0.44, 0.29]]];
const PANTS = [[0.07, 0.07, 0.08], [0.15, 0.15, 0.17], [0.25, 0.25, 0.27]];
// a zombie's own build and gait, from its id (its own generator: the horde's sequence is not disturbed)
//   limp/limpSide  a stiff, dragged leg (the body dips onto it and lists toward it)    hunch  a forward stoop, the head low
//   arms           0 both reach, 1 one hangs, 2 both hang, 3 one reaches high          tilt   the head cocked to one side
//   wide/thick     shoulder and hip width, bulk                                       lurch  how much its pace surges with each step
//   stumble        how often it trips (per second at a run)                           twF    the twitch once it is dead
function traits(id, seed) {
  const r = rng(id * 7919 + seed * 131 + 17);
  return { limpSide: r() < 0.5 ? -1 : 1, limp: r() < 0.55 ? 0.35 + 0.6 * r() : 0, hunch: 0.3 * r() ** 1.4, arms: Math.floor(r() * 4), armSide: r() < 0.5 ? -1 : 1,
    tilt: (r() - 0.5) * 0.9, wide: 0.88 + 0.32 * r(), thick: 0.86 + 0.34 * r(), lurch: 0.25 + 0.45 * r(), stumble: 0.03 + 0.06 * r(), twF: 2.5 + 3 * r(), r };
}

export class Horde {
  constructor(world, cfg, seed = 7) { this.W = world; this.cfg = { ...Z_DEFAULTS, ...cfg }; this.seed = seed; this.list = []; this.st = { kills: 0, aiMs: 0, poseMs: 0, simulated: 0, frozen: 0, drawn: 0, heard: 0, seen: 0 }; this.reset(); }
  reset(playerPos = [0, 0, 0]) {
    for (const z of this.list) this.W.eco && this.W.eco.removeEar(z.ear);
    this.r = rng(this.seed * 101 + 9); this.list = []; this.frame = 0;
    for (let i = 0; i < this.cfg.count; i++) this.spawn(playerPos);
  }
  setCount(n, playerPos) { this.cfg.count = n; while (this.list.filter((z) => !z.gone).length < n) this.spawn(playerPos); let extra = this.list.filter((z) => !z.gone).length - n; for (let i = this.list.length - 1; i >= 0 && extra > 0; i--) { this.remove(this.list[i]); extra--; } }
  remove(z) { z.gone = true; this.W.eco.removeEar(z.ear); this.list.splice(this.list.indexOf(z), 1); }
  place(near, minD) { // a walkable spot at least minD from the player
    const W = this.W, A = W.A, r = this.r; let x = 0, z = 0;
    for (let k = 0; k < 300; k++) { x = (r() * 2 - 1) * (A.half - 6); z = (r() * 2 - 1) * (A.half - 6); const c = W.cost[Math.floor((z + A.half) / A.cs) * A.n + Math.floor((x + A.half) / A.cs)]; if (isFinite(c) && Math.hypot(x - near[0], z - near[2]) > minD && (k > 200 || W.sight(x, W.H(x, z) + 1.6, z, near[0], near[1], near[2], 60) < 0.05)) break; }
    [x, z] = W.collide(x, z, 0.35); return [x, z];
  }
  spawn(near, minD = 25, at = null) {
    const W = this.W, r = this.r, [x, z] = at || this.place(near, minD);
    const Z = { id: (this.nid = (this.nid || 0) + 1), x, z, y: W.H(x, z), yaw: r() * 6.283, state: 'idle', until: W.now + 2 + 6 * r(), tx: x, tz: z, hp: this.cfg.hp,
      speed: 0, phase: r() * 6.283, h: 1.62 + 0.18 * r(), aware: 0, lastSeen: null, seenT: -99, nextGroan: W.now + 4 + 10 * r(), stepAcc: 0, attackT: 0, cool: 0, hitT: -9, deadT: 0, fallDir: 1,
      aiNext: W.now + r() / this.cfg.aiHz, shirt: CLOTH[Math.floor(r() * CLOTH.length)], gait: 0.85 + 0.3 * r(), lean: 0.15 + 0.2 * r(), shapes: null, poseF: -1, interest: -99, heardT: -99, stumT: -9, kv: 0 };
    Z.tr = traits(Z.id, this.seed); Z.rr = Z.tr.r;
    Z.ear = { x, y: Z.y, z, earH: 1.6, maxR: 140, alive: true, weight: (ev) => (ev.srcObj === Z ? 0 : HEARS[ev.kind] || 0),
      threshold: 0, react: () => 0.25 + 0.5 * this.r(), onHear: (ev, L, d, t) => this.hear(Z, ev, L, d, t) };
    this.syncEar(Z); W.eco.addEar(Z.ear); this.list.push(Z); return Z;
  }
  // the campaign's zombies: one at a given spot (o: state, yaw, called: it comes for the player, groan: seconds to its first groan)
  // (raw: no push out of walls, for one that starts inside a house; emerge: { nx, nz, until }: it walks out along n first)
  spawnAt(x, z, o = {}) {
    if (!o.raw) [x, z] = this.W.collide(x, z, 0.3); const Z = this.spawn(null, 0, [x, z]); Object.assign(Z, { x, z, y: this.W.H(x, z), tx: x, tz: z, yaw: o.yaw ?? Z.yaw, state: o.state || 'idle', until: this.W.now + (o.until ?? 30), shapes: null, tag: o.tag || null });
    if (o.called) { Z.called = true; Z.calledT = Z.calledAt = this.W.now; Z.calledBest = 1e9; }
    if (o.groan != null) Z.nextGroan = this.W.now + o.groan;
    if (o.emerge) Z.emerge = o.emerge;
    this.syncEar(Z); return Z;
  }
  clear() { for (const z of this.list.slice()) this.remove(z); }
  syncEar(Z) { const e = Z.ear; e.x = Z.x; e.y = Z.y; e.z = Z.z; e.alive = Z.state !== 'dead'; e.threshold = 34 - 8 * (this.cfg.detection - 1); }
  relink() { for (const Z of this.list) this.W.eco.addEar(Z.ear); } // after the world rebakes (new ecosystem)
  // ---- hearing (event-driven, from the ecosystem's time wheel)
  hear(Z, ev, L, d, t) {
    if (Z.state === 'dead') return;
    const L2 = L + 10 * Math.log10(HEARS[ev.kind] || 0.01); this.st.heard++;
    if (Z.state === 'pursue' && t - Z.seenT < 1.5) return; // it can see its prey: a sound does not distract it
    const keep = Z.interest - 2 * (t - Z.heardT); if (L2 < keep) return; // a fainter sound does not draw it from a louder one
    Z.interest = L2; Z.heardT = t;
    const err = d * 0.12 / this.cfg.detection, tx = ev.x + (this.r() - 0.5) * 2 * err, tz = ev.z + (this.r() - 0.5) * 2 * err;
    if (ev.src === 'player' && d < 4 + 2 * this.cfg.aggression) { Z.state = 'pursue'; Z.lastSeen = [ev.x, ev.z]; Z.seenT = t - 1; return; } // close enough to know
    if (Z.state === 'attack' || Z.state === 'hit') return;
    Z.state = 'investigate'; Z.tx = tx; Z.tz = tz; Z.until = t + 40; Z.heard = ev.kind;
  }
  // ---- the frame: AI at cfg.aiHz (staggered), movement and animation every frame near the player
  update(dt, P) {
    const W = this.W, cfg = this.cfg, t = W.now; this.frame++;
    let sim = 0, frozen = 0; const t0 = performance.now();
    for (const Z of this.list.slice()) {
      const dP = Math.hypot(Z.x - P.head[0], Z.z - P.head[2]); Z.dP = dP;
      if (Z.state === 'dead') { if (cfg.respawn && t - Z.deadT > cfg.respawnDelay) { this.remove(Z); if (this.list.length < cfg.count) this.spawn(P.head, 30); } continue; }
      if (dP > cfg.simDist && Z.state !== 'pursue' && !Z.called) { frozen++; Z.speed = 0; continue; }
      sim++;
      if (t >= Z.aiNext) { Z.aiNext = t + 1 / cfg.aiHz; this.think(Z, P, t); }
      this.move(Z, dt, P, t);
      this.syncEar(Z);
    }
    // zombies keep their distance from one another
    if (this.separate !== false) for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) { const a = this.list[i], b = this.list[j]; if (a.state === 'dead' || b.state === 'dead') continue; const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d < 0.6 && d > 1e-4) { const k = (0.6 - d) / d * 0.5; a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k; } }
    this.st.aiMs = this.st.aiMs * 0.9 + (performance.now() - t0) * 0.1; this.st.simulated = sim; this.st.frozen = frozen;
  }
  think(Z, P, t) {
    const W = this.W, cfg = this.cfg, r = this.r;
    if (Z.state === 'hit' && t - Z.hitT > 0.55) Z.state = 'pursue'; // the stagger
    if (Z.state === 'hit') return;
    // called (the last of a level): it knows where you are and keeps coming, wherever it is on the map
    if (Z.called && P.alive && Z.state !== 'pursue' && Z.state !== 'attack') { Z.state = 'investigate'; Z.tx = P.head[0]; Z.tz = P.head[2]; Z.until = t + 10; if (t > Z.nextGroan) Z.nextGroan = Math.min(Z.nextGroan, t + 1); }
    // sight
    const range = 26 * cfg.detection * W.daylight() * (P.crouch ? 0.7 : 1);
    if (P.alive && Z.dP < range) {
      const fx = Math.sin(Z.yaw), fz = Math.cos(Z.yaw), dx = P.head[0] - Z.x, dz = P.head[2] - Z.z, cosA = (fx * dx + fz * dz) / Math.max(Z.dP, 1e-3);
      if (cosA > 0.35 || Z.dP < 3 || Z.state === 'pursue') {
        const ey = Z.y + Z.h - 0.08, v = Math.max(W.sight(Z.x, ey, Z.z, P.head[0], P.head[1], P.head[2], range), W.sight(Z.x, ey, Z.z, P.head[0], P.head[1] - 0.55, P.head[2], range)) * (P.crouch ? 0.6 : 1) * (P.moving ? 1.3 : 1);
        if (v > 0.08) { Z.aware = Math.min(2, Z.aware + v * 2.2 / cfg.aiHz * cfg.detection); if (Z.aware > 1 || Z.state === 'pursue') { if (Z.state !== 'pursue' && Z.state !== 'attack') { Z.state = 'pursue'; this.st.seen++; this.groan(Z, t, 'zattack'); } Z.lastSeen = [P.head[0], P.head[2]]; Z.seenT = t; } }
        else Z.aware = Math.max(0, Z.aware - 0.3 / cfg.aiHz);
      }
    } else Z.aware = Math.max(0, Z.aware - 0.3 / cfg.aiHz);
    if (Z.state === 'pursue') {
      if (!P.alive) { Z.state = 'wander'; Z.until = t; }
      else if (t - Z.seenT > 5 + 5 * cfg.aggression) { Z.state = 'investigate'; Z.tx = Z.lastSeen[0]; Z.tz = Z.lastSeen[1]; Z.until = t + 20; } // lost it: go where it was last seen
      else if (Z.dP < 1.25 && t > Z.cool) { Z.state = 'attack'; Z.attackT = t; this.groan(Z, t, 'zattack'); }
      else { Z.tx = t - Z.seenT < 1 ? P.head[0] : Z.lastSeen[0]; Z.tz = t - Z.seenT < 1 ? P.head[2] : Z.lastSeen[1]; }
    }
    if (Z.state === 'attack') { const wind = 0.6 / cfg.aggression; if (t - Z.attackT > wind) { if (Z.dP < 1.7 && P.alive) P.damage(cfg.damage, Z); Z.cool = t + 1.1 / cfg.aggression; Z.state = 'pursue'; } }
    if (Z.state === 'investigate' && (Math.hypot(Z.tx - Z.x, Z.tz - Z.z) < 1.5 || t > Z.until)) { Z.state = 'idle'; Z.until = t + 5 + 7 * r(); Z.interest = -99; }
    if (Z.state === 'idle' && t > Z.until) { Z.state = 'wander'; const a = r() * 6.283, L = 6 + 10 * r(); Z.tx = clamp(Z.x + Math.cos(a) * L, -W.A.half + 4, W.A.half - 4); Z.tz = clamp(Z.z + Math.sin(a) * L, -W.A.half + 4, W.A.half - 4); Z.until = t + 15 + 15 * r(); }
    if (Z.state === 'wander' && (Math.hypot(Z.tx - Z.x, Z.tz - Z.z) < 1.2 || t > Z.until)) { Z.state = 'idle'; Z.until = t + 3 + 8 * r(); }
    if (t > Z.nextGroan) this.groan(Z, t, 'groan');
  }
  groan(Z, t, kind) {
    const W = this.W, play = Z.dP < this.cfg.audioDist;
    if (kind === 'groan') { W.sound({ kind: 'groan', x: Z.x, y: Z.y + Z.h - 0.1, z: Z.z, db: 66 + 4 * this.r(), src: 'zombie', srcObj: Z, who: `zombie ${Z.id}` }, play ? { name: 'groan', cat: 'zombie', prio: 6, rate: 0.78 + 0.15 * this.r() } : null); Z.nextGroan = t + (Z.state === 'pursue' || Z.called ? 3 + 4 * this.r() : 9 + 14 * this.r()); }
    else W.sound({ kind: 'zattack', x: Z.x, y: Z.y + Z.h - 0.1, z: Z.z, db: 74, src: 'zombie', srcObj: Z, who: `zombie ${Z.id}` }, play ? { name: 'zattack', cat: 'zombie', prio: 8, rate: 0.9 + 0.2 * this.r() } : null);
  }
  move(Z, dt, P, t) {
    const W = this.W, cfg = this.cfg, sp = cfg.speed * Z.gait;
    let want = { idle: 0, wander: 0.45, investigate: Z.called ? 1.1 + 0.55 * cfg.aggression : 0.95, pursue: 1.1 + 0.55 * cfg.aggression, attack: 0, hit: 0 }[Z.state] * sp;
    if (Z.emerge) { const e = Z.emerge; // stepping out of a doorway: straight out, through the wall it started behind
      if (t < e.until && Z.state !== 'dead') { const sp = 0.8; Z.x += e.nx * sp * dt; Z.z += e.nz * sp * dt; Z.y = W.H(Z.x, Z.z); Z.yaw = Math.atan2(e.nx, e.nz); Z.speed = sp; Z.phase += sp * dt / 0.72 * Math.PI; return; }
      Z.emerge = null; }
    if (Z.kv > 0.02) { const [cx, cz] = W.collide(Z.x + Z.kx * Z.kv * dt, Z.z + Z.kz * Z.kv * dt, 0.28, Z.y); Z.x = cx; Z.z = cz; Z.y = W.H(cx, cz); Z.kv *= Math.exp(-dt * 7); } // knocked back by a hit
    const tr = Z.tr; // the gait: the pace surges with each step and sags onto the bad leg; at speed it now and then trips
    if (want > 0) { want *= (1 + tr.lurch * Math.sin(Z.phase + 0.7)) * (1 - 0.4 * tr.limp * Math.max(0, -Math.cos(Z.phase + (tr.limpSide > 0 ? 0 : Math.PI))));
      if (t > Z.stumT + 3 && Z.speed > 0.9 && Z.rr() < tr.stumble * dt * Z.speed) Z.stumT = t; }
    if (t - Z.stumT < 0.8) want *= 0.2;
    let dx = Z.tx - Z.x, dz = Z.tz - Z.z, d = Math.hypot(dx, dz);
    if (Z.state === 'attack' || Z.state === 'pursue' && Z.dP < 1.0) { dx = P.head[0] - Z.x; dz = P.head[2] - Z.z; d = Math.hypot(dx, dz); if (Z.dP < 1.0) want = 0; }
    if (want > 0 && d > 0.3) {
      let dir = null; if (d > 3) { const age = W.navAge || 1.5; dir = W.flowDir(W.flow(Z.tx, Z.tz, Z.state === 'pursue' ? Math.min(0.8, age) : age * 2), Z.x, Z.z); }
      if (!dir) dir = [dx / d, dz / d];
      const yawT = Math.atan2(dir[0], dir[1]); let dy = ((yawT - Z.yaw + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI;
      Z.yaw += clamp(dy, -2.6 * dt, 2.6 * dt);
    } else if (d > 0.05 && (Z.state === 'attack' || Z.state === 'pursue')) { const yawT = Math.atan2(dx, dz), dy = ((yawT - Z.yaw + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI; Z.yaw += clamp(dy, -3 * dt, 3 * dt); }
    Z.speed += (want * (d > 0.3 ? 1 : 0) - Z.speed) * Math.min(1, dt * 5);
    if (Z.speed > 0.01) {
      const nx = Z.x + Math.sin(Z.yaw) * Z.speed * dt, nz = Z.z + Math.cos(Z.yaw) * Z.speed * dt, [cx, cz] = W.collide(nx, nz, 0.28, Z.y);
      const moved = Math.hypot(cx - Z.x, cz - Z.z); Z.x = cx; Z.z = cz; Z.y = W.H(cx, cz);
      Z.phase += moved / 0.72 * Math.PI; Z.stepAcc += moved;
      if (Z.stepAcc > 0.72) { Z.stepAcc -= 0.72; const fast = Z.state === 'pursue', surf = W.A.s.wear(Z.x, Z.z) > 0.5 ? 'step_dirt' : 'scuff';
        W.sound({ kind: 'scuff', x: Z.x, y: Z.y + 0.1, z: Z.z, db: fast ? 61 : 57, src: 'zombie', srcObj: Z, who: `zombie ${Z.id}` }, Z.dP < cfg.audioDist ? { name: surf, cat: 'zombie', prio: 4, rate: 0.82 + 0.1 * this.r() } : null); }
    }
    // keep out of the player
    const px = Z.x - P.head[0], pz = Z.z - P.head[2], pd = Math.hypot(px, pz); if (pd < 0.55 && pd > 1e-4 && P.alive) { Z.x = P.head[0] + px / pd * 0.55; Z.z = P.head[2] + pz / pd * 0.55; }
  }
  // a called zombie that has not closed in for a while (stuck behind trunks or logs) is moved to a walkable spot
  // 18-32 m from the player, out of sight, so the level can always be finished
  relocate(Z, P) {
    const W = this.W, A = W.A, r = this.r;
    for (let k = 0; k < 200; k++) { const a = r() * 6.283, d = 18 + 14 * r(); let x = P.head[0] + Math.cos(a) * d, z = P.head[2] + Math.sin(a) * d;
      if (Math.abs(x) > A.half - 4 || Math.abs(z) > A.half - 4) continue;
      if (this.okAt && !this.okAt(x, z)) continue; // the stage's own rule (the woods: not in the ravine)
      const c = W.cost[Math.floor((z + A.half) / A.cs) * A.n + Math.floor((x + A.half) / A.cs)]; if (!isFinite(c)) continue;
      if (k < 150 && W.sight(x, W.H(x, z) + 1.6, z, P.head[0], P.head[1], P.head[2], 40) > 0.05) continue;
      [x, z] = W.collide(x, z, 0.35); Object.assign(Z, { x, z, y: W.H(x, z), shapes: null }); this.syncEar(Z); return true; }
    return false;
  }
  // ---- damage from the player's weapon
  // part: head, body or limb; at: the world point struck; ci: the capsule struck (for the wound); d: the bullet's direction
  hit(Z, part, dmg, at, from, ci, d) {
    const W = this.W; if (Z.state === 'dead') return false;
    Z.hp -= dmg * (part === 'head' ? 2.5 : part === 'limb' ? 0.7 : 1); if (part === 'head') this.st.heads = (this.st.heads || 0) + 1; Z.hitT = W.now; Z.lastSeen = [from[0], from[2]]; Z.seenT = W.now - 0.5;
    if (part === 'head' && this.cfg.headshotKills !== false) { Z.hp = 0; Z.headless = true; } // one headshot kills (and takes the head)
    this.wound(Z, ci, at);
    // the reaction: the bullet's direction in the zombie's frame (hd: right, forward), the side it struck (hs), a shove along it
    const fx = Math.sin(Z.yaw), fz = Math.cos(Z.yaw), rx = Math.cos(Z.yaw), rz = -Math.sin(Z.yaw), dl = d ? Math.hypot(d[0], d[2]) || 1 : 1;
    if (d) { Z.hd = [(d[0] * rx + d[2] * rz) / dl, (d[0] * fx + d[2] * fz) / dl]; Z.kx = d[0] / dl; Z.kz = d[2] / dl; }
    Z.hs = clamp(((at[0] - Z.x) * rx + (at[2] - Z.z) * rz) / 0.18, -1, 1); Z.hpart = part; Z.hci = ci; Z.kv = part === 'limb' ? 0.9 : 1.7;
    const dead = Z.hp <= 0; if (this.gore && d) this.gore.spray(at, d, part, dead);
    if (part === 'limb' && (ci === 8 || ci === 10) && Z.lost == null && (dead || Z.rr() < 0.45)) { Z.lost = ci === 8 ? -1 : 1; if (this.gore && d) this.gore.spray(at, d, 'head', false); } // the forearm is shot away
    if (dead) { Z.state = 'dead'; Z.deadT = W.now; Z.speed = 0; Z.kv = 0; this.st.kills++; this.syncEar(Z);
      // the fall: a headshot crumples (toward the shooter or away); anything else throws the body along the bullet, a third of them spinning
      const hd = Z.hd || [0, -1]; Z.dk = part === 'head' ? 'crumple' : Z.rr() < 0.35 ? 'spin' : 'thrown'; Z.spin = Z.hs >= 0 ? 1 : -1;
      Z.fd = Z.dk === 'crumple' ? (Z.rr() < 0.5 ? [0, 1] : [hd[0] * 0.5, hd[1] < 0 ? -1 : 1]) : [hd[0], hd[1]]; { const l = Math.hypot(Z.fd[0], Z.fd[1]) || 1; Z.fd = [Z.fd[0] / l, Z.fd[1] / l]; }
      Z.fallDir = Z.fd[1] >= 0 ? 1 : -1;
      if (this.gore) { const wx = Z.fd[0] * rx + Z.fd[1] * fx, wz = Z.fd[0] * rz + Z.fd[1] * fz, sl = Z.dk === 'crumple' ? 0.15 : Z.dk === 'spin' ? 0.45 : 0.85, f = 0.75 * Z.h / 1.75;
        this.gore.pool(Z.x + (Z.kx || 0) * sl + wx * f, Z.z + (Z.kz || 0) * sl + wz * f); }
      this.onKill && this.onKill(Z, part);
      W.play(part === 'head' ? 'zhead' : 'zkill', { x: at[0], y: at[1], z: at[2] }, 78, { cat: 'weapon', prio: 30, rate: 0.92 + 0.16 * this.r() });
      W.sound({ kind: 'zdeath', x: Z.x, y: Z.y + 0.5, z: Z.z, db: 70, src: 'zombie', srcObj: Z, who: `zombie ${Z.id}` }, { name: 'zdeath', cat: 'zombie', prio: 7 }); return true; }
    Z.state = 'hit'; return false;
  }
  // a wound stays where the bullet went in: on the struck capsule, at the same height along it, on the same side (zombie frame)
  wound(Z, ci, p) {
    const c = Z.shapes && Z.shapes[ci]; if (!c) return;
    const [a, , b] = c, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    const q = uu > 1e-8 ? clamp(((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1] + (p[2] - a[2]) * u[2]) / uu, 0, 1) : 0;
    let dx = p[0] - a[0] - u[0] * q, dy = p[1] - a[1] - u[1] * q, dz = p[2] - a[2] - u[2] * q; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    const cy = Math.cos(Z.yaw), sy = Math.sin(Z.yaw); // into the zombie's frame (undo its yaw)
    (Z.wounds = Z.wounds || []).push({ ci, q, d: [dx * cy - dz * sy, dy, dx * sy + dz * cy] }); if (Z.wounds.length > 10) Z.wounds.shift();
  }
  // ---- pose: capsules [ax, ay, az, ra, bx, by, bz, rb, tones, part] in world space
  // Each zombie has its own build and gait (Z.tr: a limp on one side, a hunch, how it holds its arms, a tilted head, its
  // width and bulk), a lurching step, now and then a stumble; a hit throws the body along the bullet (a twist, a side-bend,
  // a buckled knee, an arm flung back); a death is one of three falls (thrown along the bullet, a spin, a headshot's
  // snap-back and crumple), slides a little, and twitches once it lies still.
  pose(Z, t) {
    const tr = Z.tr, h = Z.h / 1.75, fx = Math.sin(Z.yaw), fz = Math.cos(Z.yaw), rx = Math.cos(Z.yaw), rz = -Math.sin(Z.yaw);
    const ph = Z.phase, dead = Z.state === 'dead', walk = dead ? 0 : clamp(Z.speed / 0.8, 0, 1.4), run = Z.state === 'pursue' || Z.state === 'attack';
    const off = (sd) => (sd > 0 ? 0 : Math.PI), ls = tr.limpSide, hd = Z.hd || [0, -1];
    let lean = Z.lean + tr.hunch + (run ? 0.18 : 0) + 0.04 * Math.sin(ph * 2), roll = walk * (tr.limp * ls * 0.09 + 0.05 * Math.sin(ph)), twist = walk * 0.09 * Math.sin(ph);
    let armA = run ? 1.35 : Z.state === 'investigate' ? 0.9 : 0.25 + 0.15 * Math.sin(t * 0.7 + Z.id), armX = 0, kneeX = 0, headBack = 0;
    if (Z.state === 'attack') { const u = clamp((t - Z.attackT) / (0.6 / this.cfg.aggression), 0, 1); armA = 1.35 + 0.9 * Math.sin(Math.PI * u) - 0.6 * u; lean += 0.35 * Math.sin(Math.PI * u); }
    const su = (t - (Z.stumT ?? -9)) / 0.8, stum = !dead && su >= 0 && su < 1 ? Math.sin(Math.PI * su) : 0; // a stumble: pitch forward, arms out, knees give
    lean += 0.55 * stum; armA += 1.1 * stum; kneeX += 0.5 * stum;
    // a hit: the upper body is thrown along the bullet, twisted by the side it struck; a leg buckles, an arm is flung back
    const hu = (t - Z.hitT) / 0.6, he = !dead && hu >= 0 && hu < 1 ? (hu < 0.12 ? hu / 0.12 : (1 - (hu - 0.12) / 0.88) ** 2) : 0;
    const hsd = Z.hci === 3 || Z.hci === 4 || Z.hci === 7 || Z.hci === 8 ? -1 : 1, legHit = Z.hpart === 'limb' && Z.hci >= 3 && Z.hci <= 6, armHit = Z.hpart === 'limb' && Z.hci >= 7;
    if (he) { const k = Z.hpart === 'limb' ? 0.45 : 1; lean += hd[1] * 0.85 * he * k; roll += hd[0] * 0.55 * he * k; twist += (Z.hs || 0) * -hd[1] * 0.75 * he * k; if (Z.hpart === 'head') headBack = 0.14 * he; }
    // death
    let fallA = 0, slide = 0, tw = 0; const du = dead ? t - Z.deadT : 0, ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
    if (dead) {
      if (Z.dk === 'crumple') { // a headshot: the body snaps back, the knees fold, it topples
        const e = du < 0.08 ? du / 0.08 : Math.max(0, 1 - (du - 0.08) / 0.25); lean += hd[1] * 0.75 * e; roll += hd[0] * 0.5 * e;
        const fold = ease((du - 0.06) / 0.4); kneeX += 1.9 * fold; armA = 0.2 + 0.5 * fold; fallA = 1.45 * ease((du - 0.3) / 0.6) ** 2; slide = 0.15 * ease(du / 0.6);
      } else { // thrown along the bullet (spin: turning about itself as it goes)
        const e = Math.min(1, du / 0.1); lean += hd[1] * 0.6 * e; roll += hd[0] * 0.45 * e; armA = 1.35 + 1.3 * ease(du / 0.5);
        if (Z.dk === 'spin') twist += Z.spin * 2.1 * ease(du / 0.75);
        fallA = 1.5 * ease((du - 0.04) / (Z.dk === 'spin' ? 0.85 : 0.7)) ** 1.6; slide = (Z.dk === 'spin' ? 0.45 : 0.85) * (1 - (1 - clamp(du / 0.8, 0, 1)) ** 2); kneeX += 0.35 * ease(du / 0.5);
      }
      if (du > 0.9) tw = 0.4 * Math.exp(-(du - 0.9) * 1.1) * Math.max(0, Math.sin(du * tr.twF * 6.283)) ** 4; // a twitch once it lies still
    }
    const rot = (p, piv, a) => { const y = p[1] - piv[1], z = p[2] - piv[2], c = Math.cos(a), s = Math.sin(a); return [p[0], piv[1] + y * c - z * s, piv[2] + y * s + z * c]; }; // pitch (sagittal)
    const rotZ = (p, piv, a) => { const x = p[0] - piv[0], y = p[1] - piv[1], c = Math.cos(a), s = Math.sin(a); return [piv[0] + x * c + y * s, piv[1] - x * s + y * c, p[2]]; }; // roll: + leans right
    const rotY = (p, piv, a) => { const x = p[0] - piv[0], z = p[2] - piv[2], c = Math.cos(a), s = Math.sin(a); return [piv[0] + x * c + z * s, p[1], piv[2] - x * s + z * c]; }; // twist
    const caps = [], add = (a, ra, b, rb, tones, part) => caps.push([a, ra * h, b, rb * h, tones, part]);
    // local frame points (x right, y up, z forward)
    const pelvis = [0, 0.95, 0], legs = [];
    for (const sd of [-1, 1]) {
      const bad = sd === ls ? tr.limp : 0, s0 = Math.sin(ph + off(sd));
      let sw = walk * 0.55 * (1 - 0.45 * bad) * s0, kb = walk * (0.35 + 0.35 * Math.max(0, Math.sin(ph + off(sd) + 0.6))) * (1 - 0.7 * bad) + 0.08 + kneeX * (dead && Z.dk === 'crumple' ? 1 : 0.6);
      if (dead && Z.dk === 'crumple') sw += 1.0 * ease((du - 0.06) / 0.4) * (sd > 0 ? 1 : 0.85);
      if (he && legHit && hsd === sd) { kb += 1.0 * he; sw -= 0.35 * he; }
      if (tw && sd === tr.armSide) kb += tw;
      const hip = [sd * 0.11 * tr.wide + sd * bad * 0.06 * walk * Math.max(0, s0), 0.93, 0], knee = [hip[0], hip[1] - 0.45 * Math.cos(sw), hip[2] + 0.45 * Math.sin(sw)], ank = [hip[0], knee[1] - 0.45 * Math.cos(sw - kb), knee[2] + 0.45 * Math.sin(sw - kb) - 0.07 * bad * walk];
      legs.push([hip, knee, ank]);
    }
    const drop = Math.max(0, Math.min(legs[0][2][1], legs[1][2][1]) - 0.04); // bent knees lower the body: the feet stay on the ground
    const up = (p) => rot(rotZ(rotY(p, pelvis, twist), pelvis, roll), pelvis, lean); // the upper body twists, bends and leans about the pelvis
    const chest = up([0, 1.42, 0.02]), neck = up([0, 1.52, 0.04 + tr.hunch * 0.07]), head = up([tr.tilt * 0.08, 1.65 - tr.hunch * 0.07, 0.07 + tr.hunch * 0.12 + 0.05 * Math.sin(t * 1.3 + Z.id) - headBack]);
    const arms = [];
    for (const sd of [-1, 1]) {
      const hang = Z.lost === sd || tr.arms === 2 || tr.arms === 1 && sd === tr.armSide;
      let a = hang ? 0.08 + (0.3 * walk + 0.25 * stum) * Math.sin(ph + off(-sd)) + (run ? 0.12 : 0) + (dead ? armA * 0.6 : 0)
        : armA + (run ? 0.12 * Math.sin(ph + off(-sd)) : 0.3 * walk * Math.sin(ph + off(-sd))) + (tr.arms === 3 && sd === tr.armSide ? 0.45 : 0);
      if (he && armHit && hsd === sd) a -= 1.2 * he;
      if (tw && sd !== tr.armSide) a += 1.6 * tw;
      const sh = up([sd * 0.2 * tr.wide, 1.4, 0.02]), out = sd * (0.03 + (hang ? 0.0 : 0.04 * stum) + (dead && Z.dk !== 'crumple' ? 0.12 * ease(du / 0.5) : 0));
      const el = [sh[0] + out, sh[1] - 0.3 * Math.cos(a - lean), sh[2] + 0.3 * Math.sin(a - lean)], wr = [el[0] + out * 0.5, el[1] - 0.27 * Math.cos(a - lean + 0.25), el[2] + 0.27 * Math.sin(a - lean + 0.25)];
      arms.push([sh, el, wr, sd]);
    }
    const W = (p) => L0(p[0], p[1] - drop, p[2]);
    const sx = (Z.kx || 0) * slide, sz = (Z.kz || 0) * slide, fd = Z.fd || [0, -1];
    const L0 = (lx, ly, lz) => [Z.x + sx + rx * lx * h + fx * lz * h, Z.y + ly * h, Z.z + sz + rz * lx * h + fz * lz * h];
    let toW = W;
    if (fallA) { // the fall: the whole body turns about the feet toward fd (zombie frame) and settles on the ground
      const c = fd[1], s = fd[0], ca = Math.cos(fallA), sa = Math.sin(fallA);
      toW = (p) => { const y = p[1] - drop, x1 = p[0] * c - p[2] * s, z1 = p[0] * s + p[2] * c, y2 = y * ca - z1 * sa, z2 = y * sa + z1 * ca; return L0(x1 * c + z2 * s, Math.max(y2, 0.1), -x1 * s + z2 * c); };
    }
    const sh = Z.shirt, k = tr.thick;
    add(toW(pelvis), 0.15 * k, toW(chest), 0.19 * k, sh, 'body');
    if (Z.headless) { const top = toW(up([0, 1.58, 0.05])); add(toW(neck), 0.065, top, 0.055, BLOOD, 'body'); add(top, 0.05, top, 0.05, BLOOD, 'body'); } // the stump (two shapes, as many as neck and head)
    else { add(toW(neck), 0.06, toW(head), 0.06, SKIN, 'body'); add(toW(head), 0.12, toW(head), 0.12, SKIN, 'head'); }
    for (const [hip, knee, ank] of legs) { add(toW(hip), 0.075 * k, toW(knee), 0.065 * k, PANTS, 'limb'); add(toW(knee), 0.06 * k, toW(ank), 0.05 * k, PANTS, 'limb'); }
    for (const [s0, el, wr, sd] of arms) { add(toW(s0), 0.06 * k, toW(el), 0.05 * k, sh, 'limb');
      if (Z.lost === sd) { const e = toW(el), w = toW(wr), st = [e[0] + (w[0] - e[0]) * 0.22, e[1] + (w[1] - e[1]) * 0.22, e[2] + (w[2] - e[2]) * 0.22]; add(e, 0.05, st, 0.042, BLOOD, 'limb'); } // the forearm shot away: a stump
      else add(toW(el), 0.045 * k, toW(wr), 0.04 * k, SKIN, 'limb'); }
    if (Z.wounds) { const cy = Math.cos(Z.yaw), sy = Math.sin(Z.yaw);
      for (const w of Z.wounds) { const c = caps[w.ci]; if (!c) continue; const [a, ra, b, rb] = c, r = ra + (rb - ra) * w.q;
        const d = [w.d[0] * cy + w.d[2] * sy, w.d[1], -w.d[0] * sy + w.d[2] * cy], o = [a[0] + (b[0] - a[0]) * w.q + d[0] * r * 0.85, a[1] + (b[1] - a[1]) * w.q + d[1] * r * 0.85, a[2] + (b[2] - a[2]) * w.q + d[2] * r * 0.85];
        caps.push([o, 0.045, o, 0.045, BLOOD, 'wound']); } }
    return caps;
  }
  // every zombie's capsules for this frame (animation LOD: far ones re-posed every 4th frame), within the draw distance
  shapes(t) {
    const cfg = this.cfg, out = [], t0 = performance.now(); let drawn = 0;
    for (const Z of this.list) {
      if (Z.dP > cfg.drawDist) continue;
      if (!Z.shapes || Z.dP < cfg.animDist || this.frame - Z.poseF >= 4 || Z.state === 'dead' && t - Z.deadT < 3.4) { Z.shapes = this.pose(Z, t); Z.poseF = this.frame; }
      for (const c of Z.shapes) out.push(c); drawn++;
    }
    this.st.drawn = drawn; this.st.poseMs = this.st.poseMs * 0.9 + (performance.now() - t0) * 0.1;
    return out;
  }
  // a ray against every zombie's capsules: the nearest { Z, part, t } within maxD
  ray(o, d, maxD) {
    let best = null;
    for (const Z of this.list) {
      if (Z.state === 'dead' || !Z.shapes || Z.dP > maxD + 2) continue;
      Z.shapes.forEach(([a, ra, b, rb, , part], ci) => { if (part === 'wound') return; const tt = raySeg(o, d, a, b, Math.max(ra, rb) * 1.1); if (tt != null && tt < maxD && (!best || tt < best.t)) best = { Z, part, t: tt, ci }; });
    }
    return best;
  }
}
// distance along a ray to a capsule (segment a-b, radius r), or null: sampled closest approach, good enough for 11 bones
function raySeg(o, d, a, b, r) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const A = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], B = d[0] * u[0] + d[1] * u[1] + d[2] * u[2], C = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], D = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], E = u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
  const den = A * C - B * B; let s = den > 1e-9 ? (B * E - C * D) / den : 0, q = C > 1e-9 ? (A * E - B * D) / den : 0;
  if (!(den > 1e-9)) q = 0; q = clamp(q, 0, 1); if (C > 1e-9) s = (q * B - D) / A; else s = -D / A;
  if (s < 0) return null;
  const p = [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s], c = [a[0] + u[0] * q, a[1] + u[1] * q, a[2] + u[2] * q], dist = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
  if (dist > r) return null;
  return s - Math.sqrt(Math.max(0, r * r - dist * dist));
}
