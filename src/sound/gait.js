// The player's own sounds from the movement of the feet: steps by ground surface, legs through the understory, breath
// with exertion, clothing, and the odd stick snapping. Pure logic: it decides what happens and when, reports each sound
// to the ecosystem (emit) so creatures can hear it, and asks its owner to play it (which may play nothing at all).
// Shared by the atmospheric sound engine (Forest Walk, its own clock) and the Zombie Lab world (game clock), so the two
// never disagree about what a footstep is. Moved here unchanged from the engine.
//
// o: { A: baked acoustics, eco: () => Ecosystem, r: () => random 0..1, feet(name, db, rate), head(name, db, rate),
//      st: stats ({ teleports }), cfg: { steps } }
import { surfaceAt } from './acoustics.js';

export const STEP_DB = { litter: 56, dirt: 49, moss: 41, grass: 50, needles: 47 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export class Gait {
  constructor(o) {
    this.o = o; this.mod = 0; // mod: dB added to each step (the Zombie Lab: crouching, sprinting); 0 in the Forest Walk
    this.pl = { last: null, acc: 0, speed: 0, E: 0, phase: false, nextBreath: 0, steps: 0, snaps: 0, surf: '', veg: 0 };
  }
  update(t, dt, feet) {
    const P = this.pl, o = this.o, r = o.r;
    if (!feet || !o.cfg.steps) { P.last = null; P.speed = 0; return; }
    if (!P.last) { P.last = feet.slice(); return; }
    const dx = feet[0] - P.last[0], dz = feet[2] - P.last[2], dy = feet[1] - P.last[1], m = Math.hypot(dx, dz); P.last = feet.slice();
    if (m > 1.5) { P.acc = 0; P.speed = 0; o.st.teleports++; return; } // a teleport: no steps
    P.speed = P.speed * 0.7 + (m / dt) * 0.3; P.acc += m;
    const run = P.speed > 3, stride = clamp(0.65 + 0.11 * P.speed, 0.65, 1.5);
    P.E += dt * ((Math.max(0, P.speed - 1.4) / 4.5) ** 2 * 0.35 + Math.max(0, dy / dt) * 0.06); P.E -= dt * P.E / 14; P.E = clamp(P.E, 0, 1.2);
    if (P.acc >= stride && P.speed > 0.25) { P.acc = Math.min(P.acc - stride, stride * 0.5); this.step(t, feet, run); }
    if (P.E > 0.12 && t >= P.nextBreath) { // breathing follows exertion; heavy panting is loud enough for creatures
      P.phase = !P.phase; const E = Math.min(1, P.E), cyc = Math.max(1.1, 4 - 2.6 * E);
      o.head(P.phase ? 'inhale' : 'exhale', 22 + 26 * E, 0.95 + 0.1 * r()); P.nextBreath = t + cyc * (P.phase ? 0.42 : 0.58);
      if (E > 0.55 && !P.phase) o.eco().emit({ kind: 'breath', x: feet[0], y: feet[1] + 1.6, z: feet[2], db: 34 + 12 * E, src: 'player', who: 'you' }, t);
    }
  }
  step(t, f, run) {
    const o = this.o, r = o.r, s = surfaceAt(o.A, f[0], f[2]), db = STEP_DB[s.surf] + (run ? 5 : 0) + this.mod, P = this.pl; P.steps++; P.surf = s.surf; P.veg = s.veg;
    o.feet('step_' + s.surf, db, 0.95 + 0.1 * r());
    o.eco().emit({ kind: 'step', x: f[0], y: f[1] + 0.05, z: f[2], db, src: 'player', who: 'you', surf: s.surf }, t);
    if (s.veg > 0.25) { const bd = 40 + 14 * s.veg + (run ? 4 : 0) + this.mod; o.feet('brush', bd, 0.95 + 0.1 * r()); o.eco().emit({ kind: 'brush', x: f[0], y: f[1] + 0.4, z: f[2], db: bd, src: 'player', who: 'you' }, t); }
    if (r() < 0.5) o.head('cloth', 28 + (run ? 6 : 0));
    if (r() < s.dead * (run ? 0.12 : 0.045)) this.snap(t, f, 'underfoot');
  }
  snap(t, f, why = 'button') { // a dry stick breaks under the player
    const o = this.o, r = o.r;
    o.feet('snap', 76, 0.9 + 0.2 * r()); this.pl.snaps++;
    return o.eco().emit({ kind: 'snap', x: f[0], y: f[1] + 0.05, z: f[2], db: 76, src: 'player', who: `you (${why})` }, t);
  }
}
