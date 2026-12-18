// Keyboard and touch-pad command sources. Both expose the same shape: { vx, wz, sit } plus one-shot events.
export class KeyInput {
  constructor(onJump) {
    this.k = new Set(); this.sit = false; this.onJump = onJump; this.enabled = false;
    addEventListener("keydown", (e) => this.down(e));
    addEventListener("keyup", (e) => this.k.delete(e.code));
    addEventListener("blur", () => this.k.clear());
  }
  down(e) {
    if (!this.enabled || e.repeat || e.target.closest?.("input, select, textarea, dialog")) return;
    this.k.add(e.code);
    if (e.code === "KeyX") this.sit = !this.sit;
    else if (e.code === "KeyJ") this.onJump();
    else if (e.code === "KeyF") { this.sit = false; }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  }
  read() {
    const h = (c) => this.k.has(c) ? 1 : 0;
    const stop = this.k.has("KeyF");
    const vx = stop ? 0 : h("KeyW") + h("ArrowUp") - h("KeyS") - h("ArrowDown");
    const wz = stop ? 0 : h("KeyA") + h("ArrowLeft") - h("KeyD") - h("ArrowRight");
    if (vx || wz) this.sit = false;
    return { vx: Math.max(-1, Math.min(1, vx)), wz: Math.max(-1, Math.min(1, wz)), sit: this.sit };
  }
}

export class TouchInput {
  constructor(root, stick, knob, onJump) {
    this.vx = 0; this.wz = 0; this.sit = false; this.onJump = onJump; this.id = null;
    const move = (e) => {
      const r = stick.getBoundingClientRect(), R = r.width / 2;
      let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
      const m = Math.hypot(dx, dy); if (m > R) { dx *= R / m; dy *= R / m; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const nx = dx / R, ny = dy / R, dz = 0.18;
      this.vx = Math.abs(ny) < dz ? 0 : -Math.sign(ny) * (Math.abs(ny) - dz) / (1 - dz);
      this.wz = Math.abs(nx) < dz ? 0 : -Math.sign(nx) * (Math.abs(nx) - dz) / (1 - dz);
      if (this.vx || this.wz) this.sit = false;
    };
    const end = () => { this.id = null; this.vx = this.wz = 0; knob.style.transform = ""; };
    stick.addEventListener("pointerdown", (e) => { this.id = e.pointerId; stick.setPointerCapture(e.pointerId); move(e); });
    stick.addEventListener("pointermove", (e) => { if (e.pointerId === this.id) move(e); });
    stick.addEventListener("pointerup", end); stick.addEventListener("pointercancel", end);
    root.querySelectorAll("[data-touch]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.touch;
      if (a === "sit") this.sit = !this.sit; else if (a === "jump") this.onJump(); else { this.sit = false; end(); }
    }));
  }
  read() { return { vx: this.vx, wz: this.wz, sit: this.sit }; }
}
