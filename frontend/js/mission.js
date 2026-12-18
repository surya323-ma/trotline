// Agility course: reach a gate, sit, jump, walk back. Evaluated in the browser from server state.
export const STEPS = [
  { id: "gate", text: "Walk to the gate", hint: "1.6 m ahead", target: [1.6, 0], r: 0.4, type: "reach" },
  { id: "sit", text: "Sit for 2 seconds", hint: "two fingers", type: "sit", hold: 2 },
  { id: "jump", text: "Stand and jump", hint: "three fingers", type: "jump" },
  { id: "home", text: "Return to start", hint: "backward or turn", target: [0, 0], r: 0.4, type: "reach" },
];

export class Mission {
  constructor(onChange) { this.onChange = onChange; this.reset(); }
  reset() { this.active = false; this.i = 0; this.t0 = 0; this.elapsed = 0; this.done = false; this.sitT = 0; this.jumped = false; this.onChange?.(); }
  start(now) { this.reset(); this.active = true; this.t0 = now; this.onChange?.(); }
  get step() { return this.active && !this.done ? STEPS[this.i] : null; }
  update(s, now, dt) {
    if (!this.active || this.done) return;
    this.elapsed = now - this.t0;
    const st = this.step;
    let ok = false;
    if (st.type === "reach") ok = Math.hypot(s.base[0] - st.target[0], s.base[1] - st.target[1]) < st.r;
    else if (st.type === "sit") { this.sitT = s.state === "SITTING" ? this.sitT + dt : 0; ok = this.sitT >= st.hold; }
    else if (st.type === "jump") { if (s.jump.active) this.jumped = true; ok = this.jumped && !s.jump.active && s.base[2] > 0.24; }
    if (ok) {
      this.i++; this.sitT = 0; this.jumped = false;
      if (this.i >= STEPS.length) { this.done = true; this.active = false; }
      this.onChange?.(true);
    }
  }
  best() { try { return parseFloat(localStorage.getItem("trotline.best")) || null; } catch { return null; } }
  saveBest() { try { const b = this.best(); if (!b || this.elapsed < b) localStorage.setItem("trotline.best", this.elapsed.toFixed(1)); } catch { /* storage blocked */ } }
}
