// Tiny rolling sparkline renderer (canvas, no dependencies).
export class Spark {
  constructor(canvas, { min, max, seconds = 8, hz = 30, color = "#15202B", fill = "rgba(242,184,0,.35)" }) {
    this.c = canvas; this.ctx = canvas.getContext("2d"); this.min = min; this.max = max;
    this.n = seconds * hz; this.buf = new Array(this.n).fill(null); this.color = color; this.fill = fill;
    new ResizeObserver(() => this.fit()).observe(canvas);
  }
  fit() {
    const d = devicePixelRatio || 1, r = this.c.getBoundingClientRect();
    this.c.width = Math.max(1, r.width * d); this.c.height = Math.max(1, r.height * d); this.draw();
  }
  push(v) { this.buf.push(v); this.buf.shift(); }
  draw() {
    const { ctx, c } = this, w = c.width, h = c.height, pad = 3 * (devicePixelRatio || 1);
    ctx.clearRect(0, 0, w, h);
    const y = (v) => h - pad - ((Math.min(this.max, Math.max(this.min, v)) - this.min) / (this.max - this.min)) * (h - 2 * pad);
    if (this.min < 0 && this.max > 0) { ctx.strokeStyle = "rgba(21,32,43,.18)"; ctx.beginPath(); ctx.moveTo(0, y(0)); ctx.lineTo(w, y(0)); ctx.stroke(); }
    ctx.beginPath(); let started = false, lastX = 0;
    this.buf.forEach((v, i) => {
      if (v === null) return;
      const x = (i / (this.n - 1)) * w;
      if (!started) { ctx.moveTo(x, y(v)); started = true; } else ctx.lineTo(x, y(v));
      lastX = x;
    });
    if (!started) return;
    ctx.strokeStyle = this.color; ctx.lineWidth = 1.6 * (devicePixelRatio || 1); ctx.lineJoin = "round"; ctx.stroke();
    ctx.lineTo(lastX, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fillStyle = this.fill; ctx.fill();
  }
}
