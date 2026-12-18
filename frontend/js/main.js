import { Stage } from "./scene.js";
import { Link } from "./net.js";
import { Recognizer, GESTURES } from "./gesture.js";
import { HandTracker } from "./tracker.js";
import { KeyInput, TouchInput } from "./input.js";
import { Spark } from "./charts.js";
import { Mission, STEPS } from "./mission.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const title = (s) => s.charAt(0) + s.slice(1).toLowerCase();

const app = { mode: "hand", speed: 1, last: null, cmdSent: 0, rows: [], frame: 0, gesture: "NONE", modelReady: false, started: false };
const stage = new Stage($("#viewport"));
const rec = new Recognizer();
const tracker = new HandTracker($("#camVideo"), $("#camCanvas"));
const keys = new KeyInput(() => link.send({ t: "jump" }));
const touch = new TouchInput($("#touchpad"), $("#stick"), $("#stickKnob"), () => link.send({ t: "jump" }));
const sparks = {
  vx: new Spark($("#spVx"), { min: -0.6, max: 0.9 }),
  z: new Spark($("#spZ"), { min: 0.1, max: 0.6 }),
  tilt: new Spark($("#spTilt"), { min: 0, max: 30 }),
};

// ---- log ------------------------------------------------------------------
function log(msg, kind = "info") {
  const li = document.createElement("li"); li.dataset.k = kind;
  const t = app.last ? app.last.time.toFixed(1) : "0.0";
  li.innerHTML = `<time>${t}s</time><span></span>`; li.lastChild.textContent = msg;
  const ul = $("#log"); ul.prepend(li); while (ul.children.length > 80) ul.lastChild.remove();
}

// ---- segmented controls ---------------------------------------------------
function seg(root, attr, onPick) {
  $$("button", root).forEach((b) => b.addEventListener("click", () => {
    $$("button", root).forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    onPick(b.dataset[attr]);
  }));
}
const setSeg = (root, attr, v) => $$("button", root).forEach((b) => b.setAttribute("aria-checked", String(b.dataset[attr] === v)));

// ---- network ----------------------------------------------------------------
const link = new Link({
  status(s, m) {
    const pill = $("#netPill"), txt = $("#netTxt");
    pill.dataset.s = s === "online" ? "on" : s === "connecting" ? "wait" : "off";
    txt.textContent = { online: "live", connecting: "connecting", offline: "reconnecting", busy: "server full", error: "server error" }[s];
    if (s === "busy" || s === "error") $("#ovStatus").textContent = m.msg;
    if (s === "online") { stage.resetView(); log("Connected to simulation"); }
  },
  rtt(ms) { $("#netTxt").textContent = `live ${ms} ms`; },
  message(m) { if (m.t === "state") onState(m); else if (m.t === "event") log(m.msg, m.kind); },
});

// ---- state from server ------------------------------------------------------
function onState(s) {
  app.last = s; stage.update(s);
  const [vx] = s.vel;
  $("#hudState").textContent = title(s.state.replace(/^JUMP: /, "Jump · "));
  $("#hudDir").textContent = s.estop ? "motors locked" : s.dir !== "-" ? s.dir.toLowerCase() : s.paused ? "paused" : "standing by";
  $("#hudState").parentElement.dataset.warn = s.estop ? "1" : "0";
  $("#tVx").textContent = vx.toFixed(2); $("#tZ").textContent = s.base[2].toFixed(2); $("#tTilt").textContent = s.tilt.toFixed(1);
  sparks.vx.push(vx); sparks.z.push(s.base[2]); sparks.tilt.push(s.tilt);
  const names = ["FR", "FL", "RR", "RL"];
  s.feet.forEach((c, i) => $(`[data-foot="${names[i]}"]`).classList.toggle("down", !!c));
  const j = s.jump; $("#tJump").textContent = j.active ? j.phase.toLowerCase() : j.pending ? "braking" : j.ready ? "ready" : `${j.cool.toFixed(1)} s`;
  $("#btnEstop").classList.toggle("on", s.estop); $("#btnEstop").textContent = s.estop ? "Release" : "E-stop";
  $("#btnPause").textContent = s.paused ? "Resume" : "Pause";
  setSeg($('[data-env="terrain"]'), "v", s.env.terrain); setSeg($('[data-env="gravity"]'), "v", s.env.gravity);
  if (++app.frame % 6 === 0) {
    $("#jointTable").innerHTML = ["FR", "FL", "RR", "RL"].map((n, i) =>
      `<tr><th>${n}</th>${[0, 1, 2].map((k) => `<td>${s.joints[i * 3 + k].toFixed(0)}°</td>`).join("")}</tr>`).join("");
  }
  if (app.rows.length < 6000) app.rows.push([s.time, ...s.base, vx, s.vel[1], s.tilt, s.state, app.gesture].join(","));
  const dt = 1 / 30; mission.update(s, s.time, dt); renderMissionTime();
}

// ---- gesture ladder ---------------------------------------------------------
function handIcon(f) {
  const xs = [14, 25, 36, 47];
  const fingers = f.map((up, i) => `<rect x="${xs[i] - 4}" y="${up ? 8 : 34}" width="8" height="${up ? 34 : 8}" rx="4"/>`).join("");
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="currentColor">${fingers}<rect x="10" y="30" width="42" height="26" rx="10"/><rect x="2" y="34" width="12" height="8" rx="4" transform="rotate(-28 8 38)"/></g></svg>`;
}
const ladder = $("#ladder");
for (const [k, g] of Object.entries(GESTURES)) {
  const li = document.createElement("li"); li.dataset.g = k;
  li.innerHTML = `<div class="ring">${handIcon(g.fingers)}</div><div><b>${g.label}</b><span>${g.action}</span></div>`;
  ladder.appendChild(li);
}
function paintLadder(r) {
  $$("li", ladder).forEach((li) => {
    const k = li.dataset.g, raw = r.tracking && r.raw === k;
    li.classList.toggle("raw", raw); li.classList.toggle("on", r.tracking && r.confirmed === k);
    li.style.setProperty("--p", raw ? Math.round(r.progress * 360) + "deg" : "0deg");
  });
}

// ---- mission ------------------------------------------------------------------
const mission = new Mission((advanced) => {
  const st = mission.step;
  stage.setMarker(st?.type === "reach" ? st.target : null, st?.r || 1);
  $("#missionList").innerHTML = STEPS.map((s, i) =>
    `<li class="${i < mission.i || mission.done ? "done" : i === mission.i && mission.active ? "cur" : ""}"><b>${s.text}</b><span>${s.hint}</span></li>`).join("");
  $("#missionStep").textContent = mission.done ? "Complete" : st ? st.text : "Ready";
  $("#btnMission").textContent = mission.active ? "Abort" : mission.done ? "Run again" : "Start course";
  if (advanced && mission.done) { mission.saveBest(); log(`Course complete in ${mission.elapsed.toFixed(1)} s`, "good"); }
  else if (advanced) log(`Step done: ${STEPS[mission.i - 1].text}`, "good");
  const b = mission.best(); $("#missionBest").textContent = b ? `Best ${b.toFixed(1)} s` : "";
  $("#missionChip").dataset.on = mission.active || mission.done ? "1" : "0";
});
function renderMissionTime() { $("#missionTime").textContent = `${mission.elapsed.toFixed(1)} s`; }
$("#btnMission").addEventListener("click", () => { mission.active ? mission.reset() : mission.start(app.last ? app.last.time : 0); });

// ---- camera / hand -------------------------------------------------------------
async function toggleCamera(force) {
  const want = force ?? !tracker.running;
  if (!want) { tracker.stop(); rec.reset(); $("#camMsg").hidden = false; $("#camMsg").textContent = "Camera is off"; $("#btnCam").textContent = "Start camera"; $("#camTag").textContent = "idle"; return; }
  $("#camMsg").hidden = false; $("#camMsg").textContent = "Loading hand model"; $("#btnCam").disabled = true;
  try {
    await tracker.start(); $("#camMsg").hidden = true; $("#btnCam").textContent = "Stop camera"; log(`Hand tracking on (${tracker.backend})`);
  } catch (e) {
    const denied = e.name === "NotAllowedError";
    $("#camMsg").textContent = denied ? "Camera permission denied. Allow it in the address bar, or use Keys or Touch." : `Could not start: ${e.message}`;
    log("Camera unavailable", "warn");
  }
  $("#btnCam").disabled = false;
}
$("#btnCam").addEventListener("click", () => toggleCamera());
$("#optSkeleton").addEventListener("change", () => {});

// ---- modes ----------------------------------------------------------------------
function setMode(m) {
  app.mode = m; keys.enabled = m === "keys";
  setSeg($("#modeSeg"), "mode", m);
  $("#touchpad").hidden = m !== "touch";
  if (m === "hand" && !tracker.running && app.started) toggleCamera(true);
  if (m !== "hand" && tracker.running) toggleCamera(false);
  if (m === "keys") log("Keys: W S forward back, A D turn, X sit, J jump, F stop");
  if (m === "hand" && innerWidth < 900) setView("gestures");
}
seg($("#modeSeg"), "mode", setMode);
$$("[data-start]").forEach((b) => b.addEventListener("click", () => {
  if (!app.modelReady) return;
  app.started = true; $("#overlay").hidden = true; setMode(b.dataset.start);
  if (b.dataset.start === "hand") toggleCamera(true);
}));
seg($("#camSeg"), "cam", (v) => stage.setMode(v));

// ---- header buttons, settings, shortcuts ---------------------------------------
$("#btnEstop").addEventListener("click", () => link.send({ t: "estop", on: !(app.last && app.last.estop) }));
$("#btnPause").addEventListener("click", () => link.send({ t: "pause", on: !(app.last && app.last.paused) }));
$("#btnReset").addEventListener("click", () => { link.send({ t: "reset" }); stage.resetView(); mission.reset(); });
$("#btnSettings").addEventListener("click", () => $("#dlgSettings").showModal());
$$("[data-env]").forEach((root) => seg(root, "v", (v) => link.send({ t: "env", [root.dataset.env]: v })));
$("#optSpeed").addEventListener("input", (e) => { app.speed = +e.target.value; $("#optSpeedOut").textContent = Math.round(app.speed * 100) + "%"; });
$("#optSteer").addEventListener("change", (e) => { rec.steer = e.target.checked; log(rec.steer ? "Palm steering on" : "Palm steering off"); });
$("#optTrail").addEventListener("change", (e) => stage.setTrail(e.target.checked));
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, select, textarea") || e.repeat || !app.started) return;
  if (e.code === "Space") { e.preventDefault(); $("#btnEstop").click(); }
  else if (e.code === "KeyP") $("#btnPause").click();
  else if (e.code === "KeyR") $("#btnReset").click();
  else if (e.code === "KeyV") { const o = ["follow", "chase", "top", "free"], c = $$("#camSeg button"), i = c.findIndex((b) => b.getAttribute("aria-checked") === "true"); c[(i + 1) % o.length].click(); }
});
$("#btnCsv").addEventListener("click", () => {
  const blob = new Blob(["time,x,y,z,yaw,vx,vy,tilt,state,gesture\n" + app.rows.join("\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "trotline-telemetry.csv" });
  a.click(); URL.revokeObjectURL(a.href);
});

// ---- mobile tabs ------------------------------------------------------------------
function setView(v) { document.body.dataset.view = v; $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === v))); stage.resize(); }
$$(".tabs button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.tab)));

// ---- main loop ---------------------------------------------------------------------
let prev = performance.now(), sendAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  let cmd = { vx: 0, wz: 0, sit: rec.sit }, jump = false;
  if (app.mode === "hand" && tracker.running) {
    const res = rec.update(tracker.detect(now), now / 1000);
    cmd = { vx: res.vx, wz: res.wz, sit: res.sit }; jump = res.jump;
    paintLadder(res);
    const g = GESTURES[res.confirmed];
    tracker.draw(res, $("#optSkeleton").checked, res.tracking ? (g ? g.label : "Detecting") : "");
    $("#camTag").textContent = res.tracking ? "tracking" : "searching";
    if (res.confirmed !== app.gesture) { app.gesture = res.confirmed; if (g) log(`Gesture: ${g.label} - ${g.action.toLowerCase()}`); }
  } else if (app.mode === "keys") cmd = keys.read();
  else if (app.mode === "touch") cmd = touch.read();
  if (!(app.mode === "hand" && tracker.running)) paintLadder({ tracking: false });
  if (jump) link.send({ t: "jump" });
  if (now - sendAt > 50) {
    sendAt = now;
    const vx = cmd.vx * app.speed;
    link.send({ t: "cmd", vx, vy: 0, wz: cmd.wz, sit: cmd.sit });
    $("#cmdChip").textContent = `forward ${vx.toFixed(2)} · turn ${cmd.wz.toFixed(2)}${cmd.sit ? " · sit" : ""}`;
  }
  if (app.frame % 2 === 0) Object.values(sparks).forEach((s) => s.draw());
  stage.tick(dt);
}

// ---- boot -------------------------------------------------------------------------
mission.onChange();
link.connect();
stage.loadRobot((p) => { $("#ovStatus").textContent = `Loading robot model ${Math.round(p * 100)}%`; })
  .then(() => { app.modelReady = true; $("#ovStatus").textContent = "Ready. Pick how you want to drive."; $("#overlay").classList.add("ready"); })
  .catch((e) => { $("#ovStatus").textContent = "Could not load robot model: " + e.message; });
requestAnimationFrame(frame);
