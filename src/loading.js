// Loading progress: scene builders are generators that yield { stage, p } (p: 0..1 of the build) between pieces of
// work. Tests and the existing API run them straight through (runSync); the app runs them a slice at a time
// (runAsync), handing control back to the browser so the page, the progress bar and the headset keep drawing.

export function runSync(gen) { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }

// run a generator in time slices of about sliceMs; between slices onStep(lastYield) and await next() (a frame)
export async function runAsync(gen, onStep, next, sliceMs = 40) {
  let r = gen.next(), t = performance.now();
  while (!r.done) {
    if (performance.now() - t > sliceMs) { onStep(r.value); await next(); t = performance.now(); }
    r = gen.next();
  }
  return r.value;
}

// map an inner generator's progress p (0..1) into [a, b] of the outer build, under its own stage name if it has none
export function* within(gen, a, b, stage) {
  let r = gen.next();
  while (!r.done) { const v = r.value || {}; yield { stage: v.stage || stage, p: a + (b - a) * (v.p || 0) }; r = gen.next(); }
  return r.value;
}

// keep module state (e.g. a builder's current layout) across yields: other code may run between slices
export function* keeping(gen, restore) {
  let r = gen.next();
  while (!r.done) { yield r.value; restore(); r = gen.next(); }
  return r.value;
}

// the on-screen panel (desktop) and the lines for the headset panel. One load at a time.
export class Loader {
  constructor(root) {
    this.active = false; this.el = document.createElement('div'); this.el.className = 'loading'; this.el.hidden = true;
    this.el.setAttribute('role', 'progressbar'); this.el.setAttribute('aria-valuemin', '0'); this.el.setAttribute('aria-valuemax', '100');
    this.el.innerHTML = '<b></b><span class="ls"></span><div class="lb"><i></i></div><span class="lt"></span>';
    root.appendChild(this.el);
    [this.tEl, this.sEl, this.bEl, this.xEl] = [this.el.querySelector('b'), this.el.querySelector('.ls'), this.el.querySelector('i'), this.el.querySelector('.lt')];
  }
  start(title) { this.active = true; this.title = title; this.stage = 'Starting'; this.p = 0; this.t0 = performance.now(); this.el.hidden = false; this.draw(); }
  set(stage, p) { if (!this.active) return; if (stage) this.stage = stage; this.p = Math.max(this.p, Math.min(1, p)); this.draw(); }
  done() { if (!this.active) return; this.active = false; this.el.hidden = true; this.ms = performance.now() - this.t0; }
  secs() { return ((performance.now() - this.t0) / 1000).toFixed(0); }
  draw() {
    const pc = Math.round(this.p * 100);
    this.tEl.textContent = `Loading ${this.title}`; this.sEl.textContent = `${this.stage}…`; this.bEl.style.width = pc + '%';
    this.xEl.textContent = `${pc}% · ${this.secs()} s (the seconds keep counting while it works)`; this.el.setAttribute('aria-valuenow', String(pc));
  }
  lines() { // headset panel (HudText): "B <p>" draws a bar
    return [`H LOADING ${this.title.toUpperCase()}`, `M ${this.stage}…`, `B ${this.p}`, `M ${Math.round(this.p * 100)}% · ${this.secs()} s`, 'E the seconds keep counting while it works'];
  }
}
