// Zombie Lab: the player. A grounded body separate from the inspection controls (no flying, no manual elevation):
//   locomotion  stick walking relative to the head or the moving hand, smooth or snap turning about the head, gravity,
//               terrain following, slopes too steep to climb, collision with trunks and logs (room-scale walking is
//               collided too: the world is pushed back, never the view swung), physical crouching (a low head is quieter
//               and harder to see). No head bobbing, no camera shake, nothing moves the view unasked.
//   weapon      a handgun in the dominant hand: aim with the hand, trigger fires, A/X reloads (desktop: click, R).
//               Recoil animates the gun only; the hand vibrates. Bullets hit zombies (head, body, limbs), trunks or ground, and
//               leave a mark: a wound and blood, or a hole in bark or earth.
//   body        health, damage from zombies, death and a quick restart; unlimited ammunition and invulnerability optional.
// Every sound the player makes goes through world.sound (heard by birds, insects and zombies whether or not it is played).
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const P_DEFAULTS = { speed: 2.2, sprint: 1.6, turn: 'smooth', turnSpeed: 120, snapAngle: 30, moveRel: 'head', vignette: 0.5, hand: 'right',
  health: 100, mag: 12, ammo: 60, damage: 34, unlimited: false, invulnerable: false, rate: 0.16, reloadTime: 1.4, campHud: false };
const GUN = [[0.05, 0.05, 0.06], [0.13, 0.13, 0.15], [0.3, 0.3, 0.33]], SKIN = [[0.32, 0.22, 0.17], [0.58, 0.43, 0.33], [0.8, 0.64, 0.5]];
const FLASH = [[1, 0.85, 0.45], [1, 0.85, 0.45], [1, 0.93, 0.7]];

export class ZPlayer {
  constructor(world, cfg = {}) { this.W = world; this.cfg = { ...P_DEFAULTS, ...cfg }; this.rig = { pos: [0, 0, 0], yaw: 0 }; this.reset(); }
  reset() {
    const c = this.cfg; this.hp = c.health; this.alive = true; this.deadT = 0; this.mag = c.mag; this.reserve = c.ammo; this.reloadUntil = 0;
    this.lastShot = -9; this.recoil = 0; this.flashUntil = 0; this.hurtT = -9; this.vy = 0; this.crouch = false; this.moving = false; this.sprint = false;
    this.turning = 0; this.vig = 0; this.shots = 0; this.hits = 0; this.head = [0, 1.7, 0]; this.gun = null; this.off = null; this.pads = [];
    this.lastHit = null; this.snapArmed = true; this.armed = c.armed !== false; // the campaign starts unarmed: the pistol is picked up
  }
  place(x, z, yaw) { const W = this.W; [x, z] = W.collide(x, z, 0.3); this.rig.pos = [x, W.H(x, z), z]; this.rig.yaw = yaw; this.vy = 0; }
  // ---- movement: move = world [x, z] in m/s from the stick; head = the head's world position (room-scale included)
  locomote(dt, head, move) {
    const W = this.W, R = this.rig; let dx = move[0] * dt, dz = move[1] * dt;
    if (dx || dz) { // a slope too steep to walk up stops the stick (walking down is fine)
      const h0 = W.H(head[0], head[2]), steep = (ax, az) => (W.H(head[0] + ax, head[2] + az) - h0) / (Math.hypot(ax, az) || 1) > 1.1;
      if (steep(dx, dz)) { if (dx && !steep(dx, 0)) dz = 0; else if (dz && !steep(0, dz)) dx = 0; else { dx = 0; dz = 0; } } // slide along it if one axis is walkable
    }
    const [cx, cz] = W.collide(head[0] + dx, head[2] + dz, 0.22, R.pos[1]);
    R.pos[0] += cx - head[0]; R.pos[2] += cz - head[2];
    const g = W.H(cx, cz); // terrain following and gravity (the rig's floor is the ground under the head)
    if (R.pos[1] > g + 0.02) { this.vy -= 9.8 * dt; R.pos[1] = Math.max(g, R.pos[1] + this.vy * dt); } else { R.pos[1] = g; this.vy = 0; }
    this.moving = Math.hypot(move[0], move[1]) > 0.2;
  }
  // turning about the head, so the view pivots in place (a = radians, positive = left)
  turnBy(a, head) { const R = this.rig, c = Math.cos(a), s = Math.sin(a), rx = R.pos[0] - head[0], rz = R.pos[2] - head[2]; R.pos[0] = head[0] + c * rx + s * rz; R.pos[2] = head[2] - s * rx + c * rz; R.yaw += a; }
  stick(dt, head, yawRef, mx, my, tx) { // shared by VR (sticks) and the desktop (keys): mx right, my forward (both -1..1), tx turn
    const c = this.cfg, sp = c.speed * (this.sprint ? c.sprint : 1) * (this.crouch ? 0.55 : 1) * (this.alive ? 1 : 0);
    const fx = -Math.sin(yawRef), fz = -Math.cos(yawRef), rx = Math.cos(yawRef), rz = -Math.sin(yawRef);
    this.locomote(dt, head, [(fx * my + rx * mx) * sp, (fz * my + rz * mx) * sp]);
    this.turning = 0;
    if (c.turn === 'snap') { if (Math.abs(tx) > 0.7 && this.snapArmed) { this.snapArmed = false; this.turnBy(-Math.sign(tx) * c.snapAngle * Math.PI / 180, head); this.turning = 1; } else if (Math.abs(tx) < 0.3) this.snapArmed = true; }
    else if (Math.abs(tx) > 0.15) { this.turnBy(-tx * c.turnSpeed * Math.PI / 180 * dt, head); this.turning = Math.abs(tx); }
    this.W.gait.mod = this.crouch ? -9 : this.sprint ? 3 : 0;
  }
  // ---- the gun: frame = { o, X, Y, Z } (barrel along -Z), now = world time
  trigger(frame, horde, pads) {
    const W = this.W, c = this.cfg, t = W.now;
    if (!this.alive || !frame || !this.armed) return null;
    if (t < this.reloadUntil || t - this.lastShot < c.rate) return null;
    const mz = this.muzzle(frame);
    if (this.mag <= 0) { W.sound({ kind: 'dry', x: mz[0], y: mz[1], z: mz[2], db: 48, src: 'player', who: 'you (dry fire)' }, { name: 'dry', cat: 'weapon', prio: 10 }); this.lastShot = t; this.buzz(pads, 0.2, 20); return null; }
    if (!c.unlimited) this.mag--;
    this.lastShot = t; this.recoil = 1; this.flashUntil = t + 0.05; this.shots++;
    W.sound({ kind: 'shot', x: mz[0], y: mz[1], z: mz[2], db: 118, src: 'player', who: 'you (gunshot)' }, { name: 'shot', cat: 'weapon', prio: 40, rate: 0.96 + 0.08 * W.r() });
    this.buzz(pads, 1, 60);
    const d = [-frame.Z[0], -frame.Z[1], -frame.Z[2]], maxD = 120;
    const hz = horde.ray(mz, d, maxD), tt = W.rayTrunk(mz[0], mz[1], mz[2], d[0], d[1], d[2], maxD), tg = W.rayGround(mz[0], mz[1], mz[2], d[0], d[1], d[2], maxD);
    const best = Math.min(hz ? hz.t : Infinity, tt, tg); if (!isFinite(best)) { this.lastHit = null; return null; }
    const p = [mz[0] + d[0] * best, mz[1] + d[1] * best, mz[2] + d[2] * best];
    if (hz && hz.t === best) {
      this.hits++; const killed = horde.hit(hz.Z, hz.part, c.damage, p, this.head, hz.ci, d);
      W.sound({ kind: 'impact', x: p[0], y: p[1], z: p[2], db: 66, src: 'player', who: 'you (hit a zombie)' }, { name: 'hit_flesh', cat: 'weapon', prio: 20 });
      this.lastHit = { what: hz.part, killed, d: best, t }; return this.lastHit;
    }
    const wall = tt === best && W.rayHit && W.rayHit.n; // a cottage, crate or cart: the hole lies on the struck face
    if (horde.gore) horde.gore.hole(p, d, tt === best, wall || null); // every shot leaves a mark
    W.sound({ kind: 'impact', x: p[0], y: p[1], z: p[2], db: tt === best ? 74 : 62, src: 'player', who: 'you (bullet impact)' }, { name: tt === best ? 'hit_wood' : 'step_dirt', cat: 'weapon', prio: 15, rate: tt === best ? 1 : 0.7 });
    this.lastHit = { what: tt === best ? 'tree' : 'ground', d: best, t }; return this.lastHit;
  }
  reload(frame) {
    const W = this.W, c = this.cfg, t = W.now; if (!this.alive || !this.armed || t < this.reloadUntil || this.mag >= c.mag || (!c.unlimited && this.reserve <= 0)) return false;
    const take = c.unlimited ? c.mag - this.mag : Math.min(c.mag - this.mag, this.reserve);
    this.reloadUntil = t + c.reloadTime; this.pendingAmmo = take; if (!c.unlimited) this.reserve -= take;
    const mz = frame ? this.muzzle(frame) : this.head;
    W.sound({ kind: 'reload', x: mz[0], y: mz[1], z: mz[2], db: 52, src: 'player', who: 'you (reloading)' }, null); // heard by zombies; what you hear is staged below
    this.rStage = 0; this.reloadStep(); return true;
  }
  // the reload's sound and feel, in time with it: magazine out (at once), magazine in (55%), slide racked (88%: ready)
  reloadStep() {
    if (!this.reloadUntil) return; const W = this.W, rt = this.cfg.reloadTime, u = 1 - (this.reloadUntil - W.now) / rt;
    const stages = [[0, 'mag_out', 58, 0.35, 25], [0.55, 'mag_in', 62, 0.6, 35], [0.88, 'slide', 64, 0.8, 45]];
    while (this.rStage < stages.length && u >= stages[this.rStage][0]) { const [, n, db, k, ms] = stages[this.rStage++]; W.playHead(n, db, 0.96 + 0.08 * W.r()); this.buzz(this.allPads, k, ms); }
  }
  muzzle(f) { return this.local(f, [0, 0.035, -0.19]); }
  local(f, p) { return [f.o[0] + f.X[0] * p[0] + f.Y[0] * p[1] + f.Z[0] * p[2], f.o[1] + f.X[1] * p[0] + f.Y[1] * p[1] + f.Z[1] * p[2], f.o[2] + f.X[2] * p[0] + f.Y[2] * p[1] + f.Z[2] * p[2]]; }
  buzz(pads, k, ms) { for (const gp of pads || []) { const h = gp && gp.hapticActuators && gp.hapticActuators[0]; try { if (h && h.pulse) h.pulse(k, ms); else if (gp && gp.vibrationActuator) gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: k }); } catch (e) { /* unsupported */ } } }
  damage(n, Z) {
    const W = this.W; if (!this.alive) return;
    this.hurtT = W.now; this.dmgTaken = (this.dmgTaken || 0) + n; W.playHead('hurt', 58, 0.95 + 0.1 * W.r()); this.buzz(this.allPads, 0.8, 120);
    if (this.cfg.invulnerable) return;
    this.hp = Math.max(0, this.hp - n);
    if (this.hp <= 0) { this.alive = false; this.deadT = W.now; }
    void Z;
  }
  update(dt) {
    const t = this.W.now;
    this.recoil *= Math.exp(-dt * 14);
    this.reloadStep();
    if (this.reloadUntil && t >= this.reloadUntil) { this.mag += this.pendingAmmo || 0; this.pendingAmmo = 0; this.reloadUntil = 0; }
    const want = this.alive ? this.cfg.vignette * Math.max(this.moving ? 1 : 0, this.turning) : 0;
    this.vig += (want - this.vig) * Math.min(1, dt * (want > this.vig ? 10 : 4));
  }
  // ---- shapes: the gun, the hands, the muzzle flash; capsules as [A, ra, B, rb, tones, emissive]
  shapes(out) {
    const f = this.gun, t = this.W.now;
    if (f && !this.armed) out.push([this.local(f, [0, -0.01, 0.02]), 0.045, this.local(f, [0, -0.04, 0.045]), 0.04, SKIN, 0]); // an empty hand
    else if (f) {
      const k = this.recoil, ca = Math.cos(k * 0.32), sa = Math.sin(k * 0.32), piv = [0, -0.05, 0.03];
      const L = (p) => { const y = p[1] - piv[1], z = p[2] - piv[2]; return this.local(f, [p[0], piv[1] + y * ca - z * sa, piv[2] + y * sa + z * ca + k * 0.025]); };
      const reloading = t < this.reloadUntil, drop = reloading ? 0.05 * Math.sin(Math.PI * clamp((this.reloadUntil - t) / this.cfg.reloadTime, 0, 1)) : 0;
      out.push([L([0, 0.035, 0.04]), 0.019, L([0, 0.035, -0.17]), 0.017, GUN, 0]); // slide and barrel
      out.push([L([0, 0.008, 0.035]), 0.017, L([0, -0.085 - drop, 0.06]), 0.015, GUN, 0]); // grip (the magazine drops while reloading)
      out.push([L([0, -0.01, 0.02]), 0.045, L([0, -0.04, 0.045]), 0.04, SKIN, 0]); // the hand round the grip
      if (t < this.flashUntil) out.push([L([0, 0.035, -0.22]), 0.035, L([0, 0.035, -0.3]), 0.02, FLASH, 1]);
    }
    if (this.off) out.push([this.off, 0.045, [this.off[0], this.off[1] - 0.03, this.off[2]], 0.04, SKIN, 0]);
    return out;
  }
}
// a frame from a column-major 4x4 matrix (WebXR pose in world): origin and axes
export const frameOf = (M) => ({ o: [M[12], M[13], M[14]], X: [M[0], M[1], M[2]], Y: [M[4], M[5], M[6]], Z: [M[8], M[9], M[10]] });
