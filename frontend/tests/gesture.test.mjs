// Run with: node --test frontend/tests
import test from "node:test";
import assert from "node:assert/strict";
import { classifyStatic, Recognizer } from "../js/gesture.js";

const MCP_ANG = { thumb: -60, index: -18, middle: 0, ring: 16, pinky: 32 };
const rad = (d) => (d * Math.PI) / 180;

// Synthetic 21-point hand; `ext` = set of extended finger names.
function hand(ext, cx = 0.5, cy = 0.5, rot = 0, scale = 0.25) {
  const pts = new Array(21);
  const wx = cx, wy = cy + scale * 0.55; pts[0] = [wx, wy];
  const P = (ang, r) => { const a = rad(ang + rot); return [wx + Math.sin(a) * r * scale, wy - Math.cos(a) * r * scale]; };
  const base = { thumb: 1, index: 5, middle: 9, ring: 13, pinky: 17 };
  const L = [0.30, 0.22, 0.18];
  for (const [name, i0] of Object.entries(base)) {
    const ang = MCP_ANG[name], mcp = P(ang * 0.6, 0.55);
    if (name === "thumb") {
      pts[1] = P(-30, 0.25); pts[2] = P(-45, 0.5);
      pts[3] = P(-55, ext.has(name) ? 0.7 : 0.45); pts[4] = P(-60, ext.has(name) ? 0.9 : 0.4); continue;
    }
    pts[i0] = mcp;
    if (ext.has(name)) {
      for (let k = 1; k < 4; k++) {
        const s = L.slice(0, k).reduce((a, b) => a + b, 0) * scale * 1.3;
        pts[i0 + k] = [mcp[0] + Math.sin(rad(ang * 0.4 + rot)) * s, mcp[1] - Math.cos(rad(ang * 0.4 + rot)) * s];
      }
    } else {
      const dx = Math.sin(rad(rot)), dy = -Math.cos(rad(rot));
      pts[i0 + 1] = [mcp[0] + dx * 0.12 * scale, mcp[1] + dy * 0.12 * scale];
      pts[i0 + 2] = [mcp[0] + dx * 0.10 * scale, mcp[1] + dy * 0.02 * scale];
      pts[i0 + 3] = [wx + (mcp[0] - wx) * 0.6, wy + (mcp[1] - wy) * 0.55];
    }
  }
  return pts.map(([x, y]) => ({ x, y }));
}
const S = (...n) => new Set(n);
const ALL = S("index", "middle", "ring", "pinky");
let T = 0;
const feed = (rec, lm, n) => { let r; for (let i = 0; i < n; i++) { T += 0.033; r = rec.update(lm, T); } return r; };

test("static classification is rotation invariant", () => {
  const cases = [[S(), "FIST"], [S("index"), "ONE"], [S("index", "middle"), "TWO"],
                 [S("index", "middle", "ring"), "THREE"], [ALL, "FIVE"]];
  for (const rot of [0, 25, -25, 90]) for (const [ext, want] of cases)
    assert.equal(classifyStatic(hand(ext, 0.5, 0.5, rot)).kind, want, `${want} @ ${rot}`);
});

test("open palm walks straight anywhere in frame, no steering by default", () => {
  const rec = new Recognizer();
  for (const [cx, cy] of [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.2]]) {
    const r = feed(rec, hand(ALL, cx, cy), 12);
    assert.ok(r.vx > 0 && r.vy === 0 && r.wz === 0 && !r.sit);
  }
});

test("steering option turns toward the palm offset", () => {
  const rec = new Recognizer({ steer: true });
  assert.ok(feed(rec, hand(ALL, 0.85, 0.5), 20).wz > 0);
  assert.ok(feed(rec, hand(ALL, 0.12, 0.5), 20).wz < 0);
  assert.equal(feed(rec, hand(ALL, 0.5, 0.5), 20).wz, 0);
});

test("one finger backs up; two sits and holds; fist stands and stops", () => {
  const rec = new Recognizer();
  assert.ok(feed(rec, hand(S("index")), 12).vx < 0);
  let r = feed(rec, hand(S("index", "middle")), 12); assert.ok(r.sit && r.vx === 0);
  assert.ok(feed(rec, hand(S("index", "middle")), 30).sit);
  r = feed(rec, hand(S()), 12); assert.ok(!r.sit && r.vx === 0);
});

test("jump fires exactly once, ignores flicker, re-arms after leaving", () => {
  let rec = new Recognizer(); feed(rec, hand(ALL), 8);
  const three = S("index", "middle", "ring");
  let fl = 0; for (let i = 0; i < 4; i++) { T += 0.033; fl += rec.update(hand(three), T).jump; }
  assert.equal(fl, 0);
  feed(rec, hand(ALL), 8);
  let j = 0; for (let i = 0; i < 40; i++) { T += 0.033; j += rec.update(hand(three), T).jump; }
  assert.equal(j, 1);
  feed(rec, hand(ALL), 8);
  j = 0; for (let i = 0; i < 20; i++) { T += 0.033; j += rec.update(hand(three), T).jump; }
  assert.equal(j, 1);
});

test("fast fold 5 -> 3 -> 2 does not jump or sit", () => {
  const rec = new Recognizer(); feed(rec, hand(ALL), 10);
  let bad = false;
  for (const ext of [S("index", "middle", "ring"), S("index", "middle")])
    for (let i = 0; i < 3; i++) { const r = feed(rec, hand(ext), 1); bad ||= r.jump || r.sit; }
  assert.equal(bad, false);
});

test("lost tracking yields zero command", () => {
  const rec = new Recognizer(); feed(rec, hand(ALL), 10);
  T += 1; let r = rec.update(null, T);
  assert.ok(!r.tracking && r.vx === 0 && r.wz === 0);
});
