// Pure gesture logic (no DOM). Landmarks are MediaPipe's 21 normalised hand points: [{x,y}, ...].
export const FIST = "FIST", ONE = "ONE", TWO = "TWO", THREE = "THREE", FIVE = "FIVE", OTHER = "OTHER";

export const GESTURES = {
  [FIVE]:  { label: "Open palm",   action: "Walk forward", fingers: [1, 1, 1, 1] },
  [ONE]:   { label: "One finger",  action: "Walk backward", fingers: [1, 0, 0, 0] },
  [TWO]:   { label: "Two fingers", action: "Sit and hold", fingers: [1, 1, 0, 0] },
  [THREE]: { label: "Three fingers", action: "Jump", fingers: [1, 1, 1, 0] },
  [FIST]:  { label: "Fist",        action: "Stop and stand", fingers: [0, 0, 0, 0] },
};

const FINGERS = { index: [5, 6, 8], middle: [9, 10, 12], ring: [13, 14, 16], pinky: [17, 18, 20] };
const PALM = [0, 5, 9, 13, 17];
export const DEFAULT_CONFIRM = { FIST: 3, ONE: 6, TWO: 8, THREE: 9, FIVE: 6, OTHER: 4 };

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function fingerStates(lm) {
  const w = lm[0], out = {};
  for (const [name, [mcp, pip, tip]] of Object.entries(FINGERS)) {
    const dTip = dist(lm[tip], w), dPip = dist(lm[pip], w), dMcp = dist(lm[mcp], w);
    out[name] = dTip > dPip * 1.06 && dTip > dMcp * 1.35;
  }
  return out;
}

export function classifyStatic(lm) {
  const st = fingerStates(lm);
  const n = Object.values(st).filter(Boolean).length;
  const kind = [FIST, ONE, TWO, THREE, FIVE][n] ?? OTHER;
  return { kind, count: n === 4 ? 5 : n, states: st };
}

export function palmCenter(lm) {
  let x = 0, y = 0;
  for (const i of PALM) { x += lm[i].x; y += lm[i].y; }
  return { x: x / PALM.length, y: y / PALM.length };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Recognizer {
  constructor(opts = {}) {
    this.need = { ...DEFAULT_CONFIRM, ...(opts.confirm || {}) };
    this.lostTimeout = opts.lostTimeout ?? 0.35;
    this.speed = opts.speed ?? 1.0;
    this.steer = opts.steer ?? false;      // palm x position turns the robot while walking forward
    this.steerGain = opts.steerGain ?? 2.2;
    this.reset();
  }

  reset() {
    this.confirmed = "NONE"; this.cand = "NONE"; this.candN = 0;
    this.ema = null; this.jumpArmed = true; this.sit = false; this.lastSeen = -1e9;
    this.last = { tracking: false, raw: "NONE", confirmed: "NONE", vx: 0, vy: 0, wz: 0, jump: false, sit: false,
                  fingers: -1, center: { x: 0.5, y: 0.5 }, progress: 0, states: null };
  }

  update(lm, now) {
    if (!lm) {
      if (now - this.lastSeen > this.lostTimeout) {
        this.confirmed = "NONE"; this.cand = "NONE"; this.candN = 0; this.ema = null; this.jumpArmed = true;
        this.last = { ...this.last, tracking: false, raw: "NONE", confirmed: "NONE", vx: 0, vy: 0, wz: 0, jump: false,
                      fingers: -1, progress: 0, sit: this.sit, states: null };
      }
      return this.last;
    }
    this.lastSeen = now;
    const { kind: raw, count, states } = classifyStatic(lm);
    if (raw === this.cand) this.candN++; else { this.cand = raw; this.candN = 1; }
    const need = this.need[raw] ?? 4;
    if (this.candN >= need && raw !== this.confirmed) {
      this.confirmed = raw;
      if (raw !== THREE) this.jumpArmed = true;
      if ([FIST, ONE, THREE, FIVE].includes(raw)) this.sit = false;
      else if (raw === TWO) this.sit = true;
    }
    const c = palmCenter(lm), a = 0.45;
    this.ema = this.ema ? { x: this.ema.x + a * (c.x - this.ema.x), y: this.ema.y + a * (c.y - this.ema.y) } : c;
    const res = { tracking: true, raw, confirmed: this.confirmed, vx: 0, vy: 0, wz: 0, jump: false, sit: this.sit,
                  fingers: count, center: this.ema, states,
                  progress: raw === this.confirmed ? 1 : Math.min(1, this.candN / need) };
    if (this.confirmed === FIVE) {
      res.vx = this.speed;
      if (this.steer) {
        const off = this.ema.x - 0.5, dz = 0.1;   // raw (un-mirrored) x: larger = user's left = turn left (+wz)
        res.wz = Math.abs(off) < dz ? 0 : clamp(Math.sign(off) * (Math.abs(off) - dz) * this.steerGain, -1, 1);
      }
    } else if (this.confirmed === ONE) res.vx = -this.speed;
    else if (this.confirmed === THREE && this.jumpArmed && this.candN >= this.need[THREE] && raw === THREE) {
      res.jump = true; this.jumpArmed = false;
    }
    this.last = res;
    return res;
  }
}
