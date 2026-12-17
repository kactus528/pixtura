// Zombie Lab: blood, marks and ammunition pickups. All of it is drawn as actor capsules (the same pass as the zombies):
//   spray     every bullet that hits a zombie throws droplets out of the exit side and a little back toward the shooter;
//             they fly under gravity as short streaks and, where they land, leave a splat on the ground.
//   marks     flat discs (actor shapes with the "flat" flag: a disc facing a given normal, ragged at the art-pixel scale):
//             blood splats and pools on the ground, bullet holes in bark and earth. A ring buffer (cfg.marks) bounds them.
//   pickups   ammunition boxes (with a magazine floating still above them) tossed out of zombies (on a kill, by chance; or by a living zombie when you have none left
//             and none is lying about). Walk over one to take it. They never spin or bob: a still box with a blinking glint.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const G_DEFAULTS = { blood: true, bloodAmount: 1, marks: 300, headshotKills: true, dropChance: 0.35, dropAmmo: 12, levels: true, levelStep: 6, dread: true, dreadTime: 180 };
export const BLOOD = [[0.2, 0.012, 0.012], [0.4, 0.025, 0.02], [0.58, 0.06, 0.045]];
const POOL = [[0.11, 0.008, 0.008], [0.24, 0.015, 0.012], [0.34, 0.03, 0.022]];
const HOLE_WOOD = [[0.04, 0.03, 0.02], [0.07, 0.05, 0.035], [0.1, 0.075, 0.05]], HOLE_DIRT = [[0.05, 0.04, 0.03], [0.09, 0.07, 0.05], [0.13, 0.1, 0.07]];
const PISTOL = [[0.05, 0.05, 0.06], [0.13, 0.13, 0.15], [0.3, 0.3, 0.33]];
const MAG = [[0.2, 0.2, 0.23], [0.42, 0.42, 0.47], [0.75, 0.75, 0.8]], BOX = [[0.12, 0.14, 0.06], [0.24, 0.28, 0.12], [0.36, 0.4, 0.2]], BRASS = [[0.45, 0.33, 0.1], [0.75, 0.58, 0.2], [0.95, 0.82, 0.4]], GLINT = [[1, 0.9, 0.5], [1, 0.9, 0.5], [1, 0.95, 0.7]];

export class Gore {
  constructor(world, cfg) { this.W = world; this.cfg = { ...G_DEFAULTS, ...cfg }; this.drops = []; this.marks = []; this.mi = 0; this.loot = []; this.st = { drops: 0, marks: 0, picked: 0 }; }
  clear() { this.drops = []; this.marks = []; this.mi = 0; this.loot = []; }
  // the ground's normal (finite differences of the world's height)
  gN(x, z) { const H = this.W.H, e = 0.25, hx = H(x + e, z) - H(x - e, z), hz = H(x, z + e) - H(x, z - e), l = Math.hypot(hx, 2 * e, hz); return [-hx / l, 2 * e / l, -hz / l]; }
  mark(p, n, r, tones, grow = 0) { // a flat disc; grow > 0: it spreads from a fifth of r over that many seconds (a pool)
    const max = Math.max(0, this.cfg.marks | 0); if (!max) return;
    const m = { p, n, r, tones, t0: this.W.now, grow };
    if (this.marks.length < max) this.marks.push(m); else { this.marks[this.mi % max] = m; this.mi = (this.mi + 1) % max; }
    if (this.marks.length > max) this.marks.length = max;
  }
  groundMark(x, z, r, tones, grow) { const n = this.gN(x, z), y = this.W.H(x, z) + 0.035; this.mark([x, y, z], n, r, tones, grow); }
  hole(p, d, tree, n0 = null) { // a bullet hole where a shot struck bark or earth (n0: the struck face's normal: walls, crates)
    if (n0) { this.mark([p[0] + n0[0] * 0.02, p[1], p[2] + n0[2] * 0.02], n0, 0.025, HOLE_WOOD); return; }
    if (tree) { const l = Math.hypot(d[0], d[2]) || 1, n = [-d[0] / l, 0, -d[2] / l]; this.mark([p[0] + n[0] * 0.03, p[1], p[2] + n[2] * 0.03], n, 0.022, HOLE_WOOD); }
    else this.groundMark(p[0], p[2], 0.03, HOLE_DIRT);
  }
  // blood from a hit at p along the bullet's direction d (part: head, body, limb; kill: the shot killed)
  spray(p, d, part, kill) {
    const c = this.cfg; if (!c.blood || c.bloodAmount <= 0) return;
    const r = this.W.r, n = Math.round((part === 'head' ? (kill ? 46 : 26) : part === 'limb' ? 10 : 16) * c.bloodAmount);
    for (let i = 0; i < n; i++) {
      const back = r() < 0.25, sp = (back ? 0.8 : 1.6) + r() * (part === 'head' && kill ? 4.5 : 3), k = back ? -0.6 : 1;
      let vx = d[0] * k + (r() - 0.5) * 1.1, vy = d[1] * k + (r() - 0.5) * 1.1 + (part === 'head' && kill ? 0.9 : 0.35), vz = d[2] * k + (r() - 0.5) * 1.1;
      const l = Math.hypot(vx, vy, vz) || 1; vx *= sp / l; vy *= sp / l; vz *= sp / l;
      this.drops.push({ x: p[0], y: p[1], z: p[2], px: p[0], py: p[1], pz: p[2], vx, vy, vz, r: 0.012 + r() * 0.016, life: 1.6 });
    }
    if (this.drops.length > 700) this.drops.splice(0, this.drops.length - 700);
  }
  pool(x, z) { if (this.cfg.blood) this.groundMark(x, z, 0.45 + 0.2 * this.W.r(), POOL, 4); }
  // an ammunition box tossed from p (it lands and stays put)
  drop(p, ammo) {
    const r = this.W.r, a = r() * 6.283;
    this.loot.push({ x: p[0], y: p[1], z: p[2], vx: Math.cos(a) * 1.2, vy: 2.2, vz: Math.sin(a) * 1.2, yaw: r() * 3.14, rest: false, ammo, t0: this.W.now }); this.st.drops++;
  }
  update(dt, P, onPick) {
    const W = this.W, H = W.H;
    for (let i = this.drops.length - 1; i >= 0; i--) { const q = this.drops[i];
      q.px = q.x; q.py = q.y; q.pz = q.z; q.vy -= 9.8 * dt; q.vx *= 1 - 0.6 * dt; q.vz *= 1 - 0.6 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.life -= dt;
      const g = H(q.x, q.z);
      if (q.y <= g + 0.02) { if (W.r() < 0.55) this.groundMark(q.x, q.z, 0.05 + q.r * 4 + W.r() * 0.07, W.r() < 0.5 ? BLOOD : POOL); this.drops.splice(i, 1); }
      else if (q.life <= 0) this.drops.splice(i, 1);
    }
    for (let i = this.loot.length - 1; i >= 0; i--) { const b = this.loot[i];
      if (!b.rest) { b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; [b.x, b.z] = W.collide(b.x, b.z, 0.12); const g = H(b.x, b.z) + 0.06; if (b.y <= g) { b.y = g; b.rest = true; } }
      if (P && P.alive && W.now - b.t0 > 0.4 && Math.hypot(b.x - P.head[0], b.z - P.head[2]) < 0.9 && Math.abs(b.y - (P.head[1] - 1.2)) < 1.4) { this.loot.splice(i, 1); this.st.picked++; onPick && onPick(b); }
    }
    this.st.marks = this.marks.length;
  }
  // capsules [A, ra, B, rb, tones, kind] (kind 0 lit, 1 emissive, 2 flat disc with normal B - A) near the player
  shapes(out, head, maxD = 45) {
    const t = this.W.now, near = (p, d) => Math.abs(p[0] - head[0]) < d && Math.abs(p[2] - head[2]) < d;
    for (const q of this.drops) if (near([q.x, 0, q.z], maxD)) out.push([[q.px, q.py, q.pz], q.r, [q.x, q.y, q.z], q.r * 0.8, BLOOD, 0]);
    for (const m of this.marks) { if (!near(m.p, maxD)) continue; const r = m.grow ? m.r * (0.2 + 0.8 * clamp((t - m.t0) / m.grow, 0, 1) ** 0.5) : m.r;
      out.push([m.p, r, [m.p[0] + m.n[0], m.p[1] + m.n[1], m.p[2] + m.n[2]], r, m.tones, 2]); }
    for (const b of this.loot) { if (!near([b.x, 0, b.z], maxD + 20)) continue;
      if (b.kind === 'gun') { // the campaign's pistol, lying on its crate, and the same pistol floating still above it with a glint
        const fx = Math.cos(b.yaw) * 0.1, fz = Math.sin(b.yaw) * 0.1, my = b.y + 0.75;
        for (const y of [b.y + 0.03, my]) { out.push([[b.x - fx, y + 0.06, b.z - fz], 0.022, [b.x + fx * 1.2, y + 0.06, b.z + fz * 1.2], 0.02, PISTOL, 0]); out.push([[b.x - fx * 0.7, y + 0.05, b.z - fz * 0.7], 0.02, [b.x - fx * 1.0, y - 0.06, b.z - fz * 1.0], 0.018, PISTOL, 0]); }
        if ((t - b.t0) % 1.1 < 0.3) out.push([[b.x, my + 0.22, b.z], 0.035, [b.x, my + 0.22, b.z], 0.035, GLINT, 1]);
        continue; }
      const fx = Math.cos(b.yaw) * 0.11, fz = Math.sin(b.yaw) * 0.11, rx = -fz * 0.4, rz = fx * 0.4;
      out.push([[b.x - fx, b.y, b.z - fz], 0.06, [b.x + fx, b.y, b.z + fz], 0.06, BOX, 0]); // the box
      for (const s of [-1, 0, 1]) out.push([[b.x + rx * s - fx * 0.3, b.y + 0.06, b.z + rz * s - fz * 0.3], 0.014, [b.x + rx * s - fx * 0.3, b.y + 0.1, b.z + rz * s - fz * 0.3], 0.012, BRASS, 0]); // cartridges
      // a magazine floating above the box: still (it never spins or bobs), lit, with a blinking glint
      const my = b.y + 0.8;
      out.push([[b.x - fx * 0.15, my - 0.15, b.z - fz * 0.15], 0.055, [b.x + fx * 0.1, my + 0.13, b.z + fz * 0.1], 0.055, MAG, 0]); // the magazine, slightly tilted
      out.push([[b.x + fx * 0.12, my + 0.19, b.z + fz * 0.12], 0.038, [b.x + fx * 0.3, my + 0.2, b.z + fz * 0.3], 0.032, BRASS, 1]); // the top round, bright
      if ((t - b.t0) % 1.1 < 0.3) out.push([[b.x, my + 0.32, b.z], 0.035, [b.x, my + 0.32, b.z], 0.035, GLINT, 1]);
    }
    return out;
  }
}
