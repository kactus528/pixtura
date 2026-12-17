// Zombie Lab: the shared environment. One bake of the forest serves hearing, sight, navigation and collision; one
// ecosystem (the atmospheric sound grammar's) carries every sound event between the player, the wildlife and the zombies.
//
//   bake        acoustics (acoustics.js: 2 m cells of terrain height, foliage loss, understory, zones) + obstacles (tree
//               trunks as circles, fallen logs as capsules, in a 2 m spatial hash) + a navigation cost per cell.
//               Rebaked whenever the forest's density (population) changes; nothing here depends on the renderer.
//   events      sound(): the single way anything in the lab makes a sound. The event always reaches the ecosystem
//               (birds, insects, zombies hear it by the same propagation); playback is separate and optional: it is
//               asked of the sink (the atmospheric sound engine) only when sound is on, and the sink may still cull it.
//   clock       the world's own (game) time: advances with the simulation, stops when it is paused, works with no audio.
//   sight       a march through the same cells: terrain in the way blocks, trunks in the way block, understory and low
//               foliage between the eyes thin the view (exp of the summed density), dusk and night shorten it.
//   navigation  flow fields (Dijkstra over the 48 x 48 cells) toward a goal, cached per goal cell; trunks are avoided
//               locally by collision sliding, not by the grid.
//   collision   circles against trunk circles and log capsules from the hash; terrain following from the height map.
import { bakeAcoustics, propagate, cellOf, AC } from '../sound/acoustics.js';
import { Ecosystem } from '../sound/grammar.js';
import { Gait } from '../sound/gait.js';
import { rng } from '../sound/synth.js';
import { understoryFor } from '../battlefield.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const RB = 1 << 20; // obstacle ids from here up are buildings and boxes (oriented rectangles: src/village.js)
const local = (o, x, z) => { const dx = x - o.cx, dz = z - o.cz; return [dx * o.c - dz * o.s, dx * o.s + dz * o.c]; };

export class EnvWorld {
  constructor(opt = {}) {
    this.seed = opt.seed || 7; this.now = 0; this.sink = null; this.S = opt.S || {};
    this.listener = [0, 1.7, 0]; this.st = { teleports: 0, events: 0, played: 0, sight: 0, flows: 0, flowMs: 0, bakes: 0 };
    this.r = rng(this.seed * 17 + 3);
  }
  // ---- bake (on entering, and again when the population changes)
  bake(bf, pop, opt = {}) {
    const t0 = performance.now();
    pop = Math.min(pop, bf.trees.length);
    // a volumetric map: everything walks on its floor layer (src/terrain/floor.js), walls come from the volume itself
    this.vol = opt.vol || null; if (this.vol) bf = Object.create(bf, { H: { value: this.vol.F.H } });
    const ug = opt.ug && opt.ug.fields && String(opt.ug.sig).endsWith(',' + pop + ']') ? opt.ug : understoryFor(bf);
    this.bf = bf; this.pop = pop; this.H = bf.H;
    this.A = bakeAcoustics(bf, ug, pop);
    this.obstacles(bf, pop, opt.mirrorN || [1, 0, 0]);
    this.navGrid();
    this.flows = new Map();
    this.resetCreatures();
    this.bakeMs = performance.now() - t0; this.st.bakes++;
    if (this.sink && this.sink.state !== 'off' && this.sink.world === this) this.sink.rebake(this.S);
    return this.bakeMs;
  }
  resetCreatures() {
    const keep = this.eco ? this.eco.ears : [];
    this.eco = new Ecosystem(this.A, { play: (n, p, db, o) => this.play(n, p, db, o), listener: () => this.listener }, { seed: this.seed, walker: false });
    for (const e of keep) this.eco.addEar(e); // the zombies keep listening in the new forest
    this.gait = new Gait({ A: this.A, eco: () => this.eco, r: () => this.r(), st: this.st, cfg: { steps: true },
      feet: (n, db, rate) => this.sink && this.sink.state === 'on' ? this.sink.playFeet(n, db, rate) : null,
      head: (n, db, rate) => this.sink && this.sink.state === 'on' ? this.sink.playHead(n, db, rate) : null });
  }
  obstacles(bf, pop, mn) {
    const n = Math.round(AC.half * 2 / 2), cells = Array.from({ length: n * n }, () => []), circ = [], caps = [];
    const put = (x0, z0, x1, z1, i) => { for (let j = Math.max(0, Math.floor((z0 + AC.half) / 2)); j <= Math.min(n - 1, Math.floor((z1 + AC.half) / 2)); j++) for (let k = Math.max(0, Math.floor((x0 + AC.half) / 2)); k <= Math.min(n - 1, Math.floor((x1 + AC.half) / 2)); k++) cells[j * n + k].push(i); };
    for (const t of bf.trees.slice(0, pop)) {
      const pr = bf.protos[t.variant], sk = pr.gen && pr.gen.sk, s = t.scale;
      if (!sk) continue;
      const xf = (v) => { let [x, y, z] = v; y -= pr.gen.g0; if (t.mirror) { const d = x * mn[0] + z * mn[2]; x -= 2 * d * mn[0]; z -= 2 * d * mn[2]; } const c = Math.cos(t.turn), sn = Math.sin(t.turn); return [t.pos[0] + (c * x + sn * z) * s, t.pos[1] + y * s, t.pos[2] + (-sn * x + c * z) * s]; };
      if (t.log) { // a fallen log: its level-0 limbs as capsules near the ground
        for (const br of sk.branches) { if (br.level !== 0 || br.root) continue;
          for (let k = 0; k + 1 < br.pts.length; k += 2) { const a = xf(br.pts[k]), b = xf(br.pts[Math.min(k + 2, br.pts.length - 1)]), r = Math.max(br.rad[k], br.rad[Math.min(k + 2, br.rad.length - 1)]) * s;
            if (Math.min(a[1], b[1]) - bf.H((a[0] + b[0]) / 2, (a[2] + b[2]) / 2) > 1.2) continue; // too high to bump into
            const i = caps.length; caps.push({ ax: a[0], az: a[2], bx: b[0], bz: b[2], r: r + 0.05, top: Math.max(a[1], b[1]) + r });
            put(Math.min(a[0], b[0]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[2], b[2]) + r, ~i); } }
        continue;
      }
      const tr = sk.branches.find((b) => b.level === 0 && !b.root); if (!tr) continue;
      const r = Math.max(0.12, tr.rad[0] * s * 0.9), i = circ.length; circ.push({ x: t.pos[0], z: t.pos[2], r, h: pr.height * s });
      put(t.pos[0] - r, t.pos[2] - r, t.pos[0] + r, t.pos[2] + r, i);
    }
    const rects = [];
    if (bf.village) { // the village: barrels, posts and the well as circles; cottages, crates and the cart as oriented boxes
      for (const c of bf.village.circles) { const i = circ.length; circ.push({ x: c.x, z: c.z, r: c.r, h: c.h }); put(c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, i); }
      for (const o of bf.village.rects) { const i = rects.length, e = Math.hypot(o.w, o.d); rects.push(o); put(o.cx - e, o.cz - e, o.cx + e, o.cz + e, RB + i); }
      for (const c of bf.village.caps || []) { const i = caps.length; caps.push(c); put(Math.min(c.ax, c.bx) - c.r, Math.min(c.az, c.bz) - c.r, Math.max(c.ax, c.bx) + c.r, Math.max(c.az, c.bz) + c.r, ~i); } // the woods' rim guard
    }
    this.ob = { n, cells, circ, caps, rects };
  }
  // navigation cost per 2 m cell: open ground 1, understory and slope cost more, cells mostly filled by trunks or logs avoided
  navGrid() {
    const A = this.A, n = A.n, cost = new Float32Array(A.N);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, h = A.h[k], hx = A.h[j * n + Math.min(n - 1, i + 1)] - A.h[j * n + Math.max(0, i - 1)], hz = A.h[Math.min(n - 1, j + 1) * n + i] - A.h[Math.max(0, j - 1) * n + i];
      let slope = Math.hypot(hx, hz) / (2 * A.cs);
      if (this.vol) { // a volume map: the floor flood already judged steps; neighbours across a wall (a rim over a slot) say nothing about this cell's slope
        const nb = (q) => Math.abs(A.h[q] - h) < 2.5 ? A.h[q] : h, sx = nb(j * n + Math.min(n - 1, i + 1)) - nb(j * n + Math.max(0, i - 1)), sz = nb(Math.min(n - 1, j + 1) * n + i) - nb(Math.max(0, j - 1) * n + i);
        slope = Math.min(0.8, Math.hypot(sx, sz) / (2 * A.cs)); }
      let fill = 0; for (const o of this.ob.cells[k]) { if (o >= RB) { const R = this.ob.rects[o - RB], [lx, lz] = local(R, -A.half + (i + 0.5) * A.cs, -A.half + (j + 0.5) * A.cs);
        const q = Math.max(Math.abs(lx) - R.w, Math.abs(lz) - R.d); fill += q < 0.35 ? 99 : q < 1 ? 0.8 : 0; continue; } // a building on the cell's centre closes it
        fill += o >= 0 ? Math.PI * this.ob.circ[o].r ** 2 : 0.6; }
      cost[k] = slope > 0.9 || fill > 2.4 ? Infinity : 1 + 0.6 * A.veg[k] + 2.5 * Math.max(0, slope - 0.25) + 0.4 * fill; void h;
      if (this.vol && isFinite(cost[k])) { // the floor layer: a cell the flood mostly did not reach, or with too little headroom, is closed
        const F = this.vol.F, x0 = -A.half + i * A.cs, z0 = -A.half + j * A.cs; let got = 0, low = 0;
        for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const x = x0 + (a + 0.5) * A.cs / 4, z = z0 + (b + 0.5) * A.cs / 4; got += F.R(x, z); if (F.C(x, z) - F.H(x, z) < 2.1) low++; }
        if (got < 7) cost[k] = Infinity; /* 7 of 16: a 3 m slot running diagonally across the 2 m grid still leaves its cells open */ else cost[k] += 0.15 * low;
      }
    }
    this.cost = cost;
  }
  // a flow field toward (x, z): distance to the goal per cell; cached per goal cell for a while
  flow(x, z, maxAge = 1.5) {
    const A = this.A, g = cellOf(A, x, z); let F = this.flows.get(g);
    if (F && this.now - F.t < maxAge) return F;
    const t0 = performance.now(), n = A.n, d = new Float32Array(A.N).fill(Infinity), heap = [];
    const push = (k, v) => { heap.push([v, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    d[g] = 0; push(g, 0);
    while (heap.length) { const [v, k] = pop(); if (v > d[k]) continue; const i = k % n, j = (k / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const q = jj * n + ii, c = (this.cost[q] + this.cost[k]) * 0.5 * (di && dj ? 1.414 : 1); if (!isFinite(c) || (this.vol && Math.abs(A.h[q] - A.h[k]) > 2.5)) continue; /* a volume map: no step between a rim and the floor below it */ if (v + c < d[q]) { d[q] = v + c; push(q, d[q]); } } } // push the stored (32-bit) value: a 64-bit key a hair above it would be skipped as stale and the field cut short
    F = { d, t: this.now, g }; this.flows.set(g, F); if (this.flows.size > 24) this.flows.delete(this.flows.keys().next().value);
    this.st.flows++; this.st.flowMs += performance.now() - t0;
    return F;
  }
  // the direction to walk from (x, z) along a flow field: toward the neighbouring cell nearest the goal
  flowDir(F, x, z) {
    const A = this.A, n = A.n, k = cellOf(A, x, z), i = k % n, j = (k / n) | 0; let best = F.d[k], bx = 0, bz = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const v = F.d[jj * n + ii]; if (this.vol && Math.abs(A.h[jj * n + ii] - A.h[k]) > 2.5) continue; if (v < best) { best = v; bx = di; bz = dj; } }
    if (!bx && !bz) return null; // in the goal cell (or cut off): go straight
    const cx = -A.half + (i + bx + 0.5) * A.cs, cz = -A.half + (j + bz + 0.5) * A.cs, l = Math.hypot(cx - x, cz - z) || 1;
    return [(cx - x) / l, (cz - z) / l];
  }
  // ---- collision: push a circle of radius r at (x, z) out of trunks and logs; feet at height y (logs can be stepped over)
  collide(x, z, r, y = null) {
    const ob = this.ob, n = ob.n;
    for (let pass = 0; pass < 2; pass++) {
      const i0 = clamp(Math.floor((x - r + AC.half) / 2), 0, n - 1), i1 = clamp(Math.floor((x + r + AC.half) / 2), 0, n - 1), j0 = clamp(Math.floor((z - r + AC.half) / 2), 0, n - 1), j1 = clamp(Math.floor((z + r + AC.half) / 2), 0, n - 1);
      let moved = false;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const o of ob.cells[j * n + i]) {
        let px, pz, rr;
        if (o >= RB) { const R = ob.rects[o - RB], [lx, lz] = local(R, x, z), qx = clamp(lx, -R.w, R.w), qz = clamp(lz, -R.d, R.d), ex = lx - qx, ez = lz - qz, e = Math.hypot(ex, ez);
          let nx, nz; if (e > 1e-5) { if (e >= r) continue; nx = qx + ex / e * r; nz = qz + ez / e * r; }
          else { const fx = R.w - Math.abs(lx), fz = R.d - Math.abs(lz); if (fx < fz) { nx = Math.sign(lx || 1) * (R.w + r); nz = lz; } else { nx = lx; nz = Math.sign(lz || 1) * (R.d + r); } }
          x = R.cx + nx * R.c + nz * R.s; z = R.cz - nx * R.s + nz * R.c; moved = true; continue; }
        if (o >= 0) { const c = ob.circ[o]; px = c.x; pz = c.z; rr = c.r; }
        else { const c = ob.caps[~o]; if (y != null && y + 0.35 > c.top) continue; const ex = c.bx - c.ax, ez = c.bz - c.az, L2 = ex * ex + ez * ez || 1e-6, t = clamp(((x - c.ax) * ex + (z - c.az) * ez) / L2, 0, 1); px = c.ax + ex * t; pz = c.az + ez * t; rr = c.r; }
        const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz), m = rr + r;
        if (d < m) { const k = d > 1e-5 ? (m - d) / d : 0; x += d > 1e-5 ? dx * k : m; z += d > 1e-5 ? dz * k : 0; moved = true; }
      }
      if (!moved) break;
    }
    if (this.vol) { const p = [x, y ?? this.H(x, z), z]; this.vol.map.collide(p, r); x = p[0]; z = p[2]; } // rock walls: caves, tunnels, ravine sides
    const lim = AC.half - 1; return [clamp(x, -lim, lim), clamp(z, -lim, lim)];
  }
  // a ray along the ground plane against trunks (bullets): the distance to the first trunk within maxD, or Infinity
  rayTrunk(ox, oy, oz, dx, dy, dz, maxD) {
    const ob = this.ob, l = Math.hypot(dx, dz); this.rayHit = null; if (l < 1e-6) return Infinity; let best = Infinity;
    const seen = new Set(), step = 1;
    for (let s = 0; s <= maxD; s += step) {
      const x = ox + dx * s, z = oz + dz * s, i = Math.floor((x + AC.half) / 2), j = Math.floor((z + AC.half) / 2);
      for (let jj = j - 1; jj <= j + 1; jj++) for (let ii = i - 1; ii <= i + 1; ii++) { if (ii < 0 || jj < 0 || ii >= ob.n || jj >= ob.n) continue;
        for (const o of ob.cells[jj * ob.n + ii]) { if (o < 0 || seen.has(o)) continue; seen.add(o);
          if (o >= RB) { const R = ob.rects[o - RB], [lx, lz] = local(R, ox, oz), ux = dx * R.c - dz * R.s, uz = dx * R.s + dz * R.c; // slabs in the box's frame
            let t0 = 0, t1 = maxD, ax = 0; for (const [p, u, h, k] of [[lx, ux, R.w, 0], [lz, uz, R.d, 1]]) { if (Math.abs(u) < 1e-9) { if (Math.abs(p) > h) { t0 = Infinity; break; } continue; }
              let a = (-h - p) / u, b = (h - p) / u; if (a > b) [a, b] = [b, a]; if (a > t0) { t0 = a; ax = k; } t1 = Math.min(t1, b); }
            if (t0 > t1 || t0 >= best || t0 > maxD) continue; const y = oy + dy * t0; if (y < R.y0 || y > R.top) continue;
            best = t0; const s0 = ax === 0 ? -Math.sign(ux) : -Math.sign(uz), nl = ax === 0 ? [s0, 0] : [0, s0]; this.rayHit = { kind: R.prop || 'wall', n: [nl[0] * R.c + nl[1] * R.s, 0, -nl[0] * R.s + nl[1] * R.c] }; continue; }
          const c = ob.circ[o];
          const fx = ox - c.x, fz = oz - c.z, a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), cc = fx * fx + fz * fz - c.r * c.r, disc = b * b - 4 * a * cc; if (disc < 0) continue;
          const t = (-b - Math.sqrt(disc)) / (2 * a); if (t < 0 || t > maxD) continue; const y = oy + dy * t; if (y < this.H(c.x, c.z) - 0.2 || y > this.H(c.x, c.z) + Math.min(c.h, 6)) continue; if (t < best) { best = t; this.rayHit = { kind: 'trunk' }; } } }
      if (best < s) break;
    }
    return best;
  }
  rayGround(ox, oy, oz, dx, dy, dz, maxD) { // the ground, and on a volume map the rock overhead too (arches, tunnel roofs)
    const C = this.vol && this.vol.F.C;
    for (let s = 0.5; s <= maxD; s += 0.5) { const x = ox + dx * s, z = oz + dz * s, y = oy + dy * s; if (y < this.H(x, z) || (C && y > C(x, z))) return s; } return Infinity; }
  // ---- sight from an eye to a target point: 0 (hidden) .. 1 (plain view); daylight from the hour
  sight(ax, ay, az, bx, by, bz, range) {
    this.st.sight++;
    const A = this.A, dx = bx - ax, dz = bz - az, d = Math.hypot(dx, by - ay, dz); if (d > range) return 0;
    const steps = Math.max(1, Math.ceil(d / 1.0)), sl = d / steps; let dens = 0;
    for (let k = 1; k < steps; k++) {
      const t = k / steps, x = ax + dx * t, z = az + dz * t, y = ay + (by - ay) * t, c = cellOf(A, x, z), g = A.h[c];
      if (y < g + 0.15) return 0; // a rise in the ground
      if (this.vol && y > this.vol.F.C(x, z) - 0.1) return 0; // rock overhead (an arch, a tunnel's roof)
      const above = y - g; dens += (above < 1.1 ? 0.22 * A.veg[c] : 0) + (above > 3 ? 0.03 * A.canopy[c] : 0) + 0.018 * A.fol[c] / 0.1;
    }
    if (this.rayTrunk(ax, ay, az, dx / d, (by - ay) / d, dz / d, d - 0.4) < d - 0.4) return 0; // a trunk in the way
    return Math.exp(-dens * sl) * (1 - clamp(d / range, 0, 1) ** 2);
  }
  daylight() { const h = this.S.hour ?? 15.5; return clamp(0.25 + 0.75 * Math.min(1, Math.max(0, (h - 5.5) / 2.5)) * Math.min(1, Math.max(0, (20.5 - h) / 2.5)), 0.25, 1); }
  // ---- sound: perception always, playback when there is a sink and it is on
  sound(ev, play) {
    this.st.events++;
    if (play && this.sink && this.sink.state === 'on') { const v = this.sink.play(play.name, ev, ev.db, { cat: play.cat || 'zombie', prio: play.prio || 0, rate: play.rate || 1, move: play.move || null, who: ev.srcObj || null }); if (v) this.st.played++; }
    return this.eco.emit(ev, this.now);
  }
  play(name, pos, db, o) { return this.sink && this.sink.state === 'on' ? this.sink.play(name, pos, db, o) : null; } // the ecosystem's own creatures
  loopHead(name, cat) { return this.sink && this.sink.state === 'on' && this.sink.loopHead ? this.sink.loopHead(name, cat) : null; }
  playHead(name, db, rate) { return this.sink && this.sink.state === 'on' ? this.sink.playHead(name, db, rate) : null; }
  snap(why = 'button') { const f = this.gait.pl.last || [this.listener[0], this.H(this.listener[0], this.listener[2]), this.listener[2]]; return this.gait.snap(this.now, f, why); }
  // ---- the clock and the creatures: once per frame (dt in seconds); feet = the player's feet on the ground, or null
  tick(dt, head, feet, S) {
    this.S = S; this.now += dt; this.listener = head.slice();
    this.gAcc = (this.gAcc || 0) + dt;
    if (this.gAcc >= 0.05) { const g = Math.min(this.gAcc, 0.25); this.gAcc = 0; this.gait.update(this.now, g, feet); if (feet && this.sink && this.sink.state === 'on' && this.sink.placeFeet) this.sink.placeFeet(feet); }
    if (!(this.now - (this.tWx ?? -9) < 0.2)) { this.tWx = this.now; this.eco.setWorld({ hour: S.hour ?? 15.5, wind: S.wind ?? 0.6, overcast: S.overcast || 0, snow: S.snow || 0, rain: this.sink && this.sink.cfg ? this.sink.cfg.rain || 0 : 0 }); }
    this.eco.tick(this.now);
  }
}
