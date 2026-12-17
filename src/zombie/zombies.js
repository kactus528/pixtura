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
      aiNext: W.now + r() / this.cfg.aiHz, shirt: CLOTH[Math.floor(r() * CLOTH.length)], gait: 0.85 + 0.3 * r(), lean: 0.15 + 0.2 * r(), shapes: null, poseF: -1, interest: -99, heardT: -99 };
    Z.ear = { x, y: Z.y, z, earH: 1.6, maxR: 140, alive: true, weight: (ev) => (ev.srcObj === Z ? 0 : HEARS[ev.kind] || 0),
      threshold: 0, react: () => 0.25 + 0.5 * this.r(), onHear: (ev, L, d, t) => this.hear(Z, ev, L, d, t) };
    this.syncEar(Z); W.eco.addEar(Z.ear); this.list.push(Z); return Z;
  }
  // the campaign's zombies: one at a given spot (o: state, yaw, called: it comes for the player, groan: seconds to its first groan)
  spawnAt(x, z, o = {}) {
    [x, z] = this.W.collide(x, z, 0.3); const Z = this.spawn(null, 0, [x, z]); Object.assign(Z, { x, z, y: this.W.H(x, z), tx: x, tz: z, yaw: o.yaw ?? Z.yaw, state: o.state || 'idle', until: this.W.now + (o.until ?? 30), shapes: null, tag: o.tag || null });
    if (o.called) { Z.called = true; Z.calledT = Z.calledAt = this.W.now; Z.calledBest = 1e9; }
    if (o.groan != null) Z.nextGroan = this.W.now + o.groan;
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
    if (Z.state === 'hit' && t - Z.hitT > 0.35) Z.state = 'pursue';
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
    let dx = Z.tx - Z.x, dz = Z.tz - Z.z, d = Math.hypot(dx, dz);
    if (Z.state === 'attack' || Z.state === 'pursue' && Z.dP < 1.0) { dx = P.head[0] - Z.x; dz = P.head[2] - Z.z; d = Math.hypot(dx, dz); if (Z.dP < 1.0) want = 0; }
    if (want > 0 && d > 0.3) {
      let dir = null; if (d > 3) { const age = W.navAge || 1.5; dir = W.flowDir(W.flow(Z.tx, Z.tz, Z.state === 'pursue' ? Math.min(0.8, age) : age * 2), Z.x, Z.z); }
      if (!dir) dir = [dx / d, dz / d];
      const yawT = Math.atan2(dir[0], dir[1]); let dy = ((yawT - Z.yaw + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI;
      Z.yaw += clamp(dy, -2.6 * dt, 2.6 * dt);
    } else if (d > 0.05 && (Z.state === 'attack' || Z.state === 'pursue')) { const yawT = Math.atan2(dx, dz), dy = ((yawT - Z.yaw + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI; Z.yaw += clamp(dy, -3 * dt, 3 * dt); }
    Z.speed += (want * (d > 0.3 ? 1 : 0) - Z.speed) * Math.min(1, dt * 3);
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
    const dead = Z.hp <= 0; if (this.gore && d) this.gore.spray(at, d, part, dead);
    if (dead) { Z.state = 'dead'; Z.deadT = W.now; Z.speed = 0; Z.fallDir = this.r() < 0.6 ? -1 : 1; this.st.kills++; this.syncEar(Z);
      if (this.gore) { const f = Z.fallDir * 0.75; this.gore.pool(Z.x + Math.sin(Z.yaw) * f, Z.z + Math.cos(Z.yaw) * f); }
      this.onKill && this.onKill(Z);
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
  pose(Z, t) {
    const h = Z.h / 1.75, fx = Math.sin(Z.yaw), fz = Math.cos(Z.yaw), rx = Math.cos(Z.yaw), rz = -Math.sin(Z.yaw);
    const ph = Z.phase, walk = clamp(Z.speed / 0.8, 0, 1.4), run = Z.state === 'pursue' || Z.state === 'attack';
    let lean = Z.lean + (run ? 0.18 : 0) + 0.04 * Math.sin(ph * 2), armA = run ? 1.35 : Z.state === 'investigate' ? 0.9 : 0.25 + 0.15 * Math.sin(t * 0.7 + Z.id);
    if (Z.state === 'attack') { const u = clamp((t - Z.attackT) / (0.6 / this.cfg.aggression), 0, 1); armA = 1.35 + 0.9 * Math.sin(Math.PI * u) - 0.6 * u; lean += 0.35 * Math.sin(Math.PI * u); }
    if (Z.state === 'hit') lean -= 0.45 * Math.sin(Math.PI * clamp((t - Z.hitT) / 0.35, 0, 1));
    const L = (lx, ly, lz) => [Z.x + rx * lx * h + fx * lz * h, Z.y + ly * h, Z.z + rz * lx * h + fz * lz * h];
    const rot = (p, piv, a) => { const y = p[1] - piv[1], z = p[2] - piv[2], c = Math.cos(a), s = Math.sin(a); return [p[0], piv[1] + y * c - z * s, piv[2] + y * s + z * c]; }; // local sagittal rotation
    const caps = [], add = (a, ra, b, rb, tones, part) => caps.push([a, ra * h, b, rb * h, tones, part]);
    // local frame points (x right, y up, z forward) before the trunk lean
    const pelvis = [0, 0.95, 0], legs = [];
    for (const sd of [-1, 1]) {
      const sw = walk * 0.55 * Math.sin(ph + (sd > 0 ? 0 : Math.PI)), kb = walk * (0.35 + 0.35 * Math.max(0, Math.sin(ph + (sd > 0 ? 0.6 : Math.PI + 0.6)))) + 0.08;
      const hip = [sd * 0.11, 0.93, 0], knee = [hip[0], hip[1] - 0.45 * Math.cos(sw), hip[2] + 0.45 * Math.sin(sw)], ank = [hip[0], knee[1] - 0.45 * Math.cos(sw - kb), knee[2] + 0.45 * Math.sin(sw - kb)];
      legs.push([hip, knee, ank]);
    }
    const up = (p) => rot(p, pelvis, lean); // the upper body leans about the pelvis
    const chest = up([0, 1.42, 0.02]), neck = up([0, 1.52, 0.04]), head = up([0, 1.65, 0.07 + 0.05 * Math.sin(t * 1.3 + Z.id)]);
    const arms = [];
    for (const sd of [-1, 1]) {
      const a = armA + (run ? 0.12 * Math.sin(ph + (sd > 0 ? Math.PI : 0)) : 0.3 * walk * Math.sin(ph + (sd > 0 ? Math.PI : 0))), sh = up([sd * 0.2, 1.4, 0.02]);
      const el = [sh[0] + sd * 0.03, sh[1] - 0.3 * Math.cos(a - lean), sh[2] + 0.3 * Math.sin(a - lean)], wr = [el[0], el[1] - 0.27 * Math.cos(a - lean + 0.25), el[2] + 0.27 * Math.sin(a - lean + 0.25)];
      arms.push([sh, el, wr]);
    }
    let pts = { pelvis, chest, neck, head, legs, arms };
    const W = (p) => L(p[0], p[1], p[2]);
    let toW = W;
    if (Z.state === 'dead') { // the fall: the whole body turns about the feet, forward or back, and settles on the ground
      const u = clamp((t - Z.deadT) / 0.8, 0, 1), a = Z.fallDir * 1.45 * u * u;
      toW = (p) => { const q = rot(p, [0, 0, 0], a); q[1] = Math.max(q[1], 0.1); return W(q); };
    }
    const sh = Z.shirt;
    add(toW(pts.pelvis), 0.15, toW(pts.chest), 0.19, sh, 'body');
    if (Z.headless) { const top = toW(up([0, 1.58, 0.05])); add(toW(pts.neck), 0.065, top, 0.055, BLOOD, 'body'); add(top, 0.05, top, 0.05, BLOOD, 'body'); } // the stump (two shapes, as many as neck and head)
    else { add(toW(pts.neck), 0.06, toW(pts.head), 0.06, SKIN, 'body'); add(toW(pts.head), 0.12, toW(pts.head), 0.12, SKIN, 'head'); }
    for (const [hip, knee, ank] of legs) { add(toW(hip), 0.075, toW(knee), 0.065, PANTS, 'limb'); add(toW(knee), 0.06, toW(ank), 0.05, PANTS, 'limb'); }
    for (const [s0, el, wr] of arms) { add(toW(s0), 0.06, toW(el), 0.05, sh, 'limb'); add(toW(el), 0.045, toW(wr), 0.04, SKIN, 'limb'); }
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
      if (!Z.shapes || Z.dP < cfg.animDist || this.frame - Z.poseF >= 4 || Z.state === 'dead' && t - Z.deadT < 1) { Z.shapes = this.pose(Z, t); Z.poseF = this.frame; }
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
