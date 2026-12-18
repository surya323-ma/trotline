// WebSocket link to the simulation server with auto-reconnect and round-trip timing.
export class Link {
  constructor(handlers) {
    this.h = handlers; this.ws = null; this.rtt = 0; this.retry = 0; this.closed = false; this.timer = null;
  }
  get open() { return this.ws && this.ws.readyState === 1; }
  connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.h.status?.("connecting");
    this.ws.onopen = () => { this.retry = 0; this.pinger = setInterval(() => this.send({ t: "ping", ts: performance.now() }), 2000); };
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "pong") { this.rtt = Math.round(performance.now() - m.ts); this.h.rtt?.(this.rtt); }
      else if (m.t === "hello") this.h.status?.("online", m);
      else if (m.t === "busy" || m.t === "error") { this.closed = true; this.h.status?.(m.t, m); }
      else this.h.message?.(m);
    };
    this.ws.onclose = () => {
      clearInterval(this.pinger);
      if (this.closed) return;
      this.h.status?.("offline");
      this.timer = setTimeout(() => this.connect(), Math.min(8000, 500 * 2 ** this.retry++));
    };
  }
  send(obj) { if (this.open) this.ws.send(JSON.stringify(obj)); }
}
