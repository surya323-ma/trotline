"""One simulation per connected browser: a physics thread plus a command watchdog."""
import collections
import threading
import time

import numpy as np

from .controller import RobotController
from .sim import GRAVITIES, TERRAINS, Simulation


class Session:
    def __init__(self, cfg, sid):
        self.sid = sid
        self.cfg = cfg
        self.sim = Simulation(cfg)
        self.rc = RobotController(cfg, self.sim)
        self.lock = threading.RLock()
        self.dec = max(1, int(round(1.0 / (cfg["sim"]["control_hz"] * self.sim.dt))))
        self.dt_ctrl = self.dec * self.sim.dt
        self.cmd_timeout = cfg["server"]["cmd_timeout_s"]
        self.paused = False
        self.rtf = 1.0
        self.events = collections.deque(maxlen=64)
        self.last_cmd = time.monotonic()
        self.last_seen = time.monotonic()
        self.created = time.time()
        self._quit = False
        self._prev_state = ""
        self._i = 0
        self.thread = threading.Thread(target=self._run, daemon=True, name=f"sim-{sid}")
        self.thread.start()

    # -- physics loop ------------------------------------------------------
    def _run(self):
        last, acc = time.perf_counter(), 0.0
        while not self._quit:
            now = time.perf_counter()
            wall, last = now - last, now
            if self.paused:
                acc = 0.0
                time.sleep(0.01)
                continue
            acc = min(acc + wall, 0.1)
            n = 0
            with self.lock:
                if time.monotonic() - self.last_cmd > self.cmd_timeout:
                    self.rc.set_command(0, 0, 0)  # watchdog: no fresh command -> stop
                while acc >= self.sim.dt:
                    if self._i % self.dec == 0:
                        self.rc.update(self.dt_ctrl)
                    self.sim.step()
                    self._i += 1
                    acc -= self.sim.dt
                    n += 1
                self._track_events()
            if wall > 0 and n:
                self.rtf = 0.95 * self.rtf + 0.05 * min(1.5, n * self.sim.dt / wall)
            time.sleep(0.002)

    def _track_events(self):
        head = self.rc.state.split(":")[0]
        if head != self._prev_state:
            if self._prev_state or head != "STANDING":
                self.events.append(("state", head.title()))
            self._prev_state = head

    def close(self):
        self._quit = True

    # -- inbound messages --------------------------------------------------
    def apply(self, msg):
        """Apply one validated client message. Unknown fields are ignored."""
        self.last_seen = time.monotonic()
        t = msg.get("t")
        with self.lock:
            if t == "cmd":
                vx, vy, wz = (_clamp(msg.get(k, 0.0)) for k in ("vx", "vy", "wz"))
                self.rc.set_command(vx, vy, wz)
                self.rc.set_sit(bool(msg.get("sit", False)))
                self.last_cmd = time.monotonic()
            elif t == "jump":
                self.rc.request_jump()
            elif t == "estop":
                on = bool(msg.get("on", True))
                self.rc.set_estop(on)
                self.events.append(("warn" if on else "info", "Emergency stop engaged" if on else "Emergency stop released"))
            elif t == "reset":
                self.sim.reset()
                self.rc.reset()
                self.events.append(("info", "Robot reset"))
            elif t == "pause":
                self.paused = bool(msg.get("on", True))
                self.events.append(("info", "Simulation paused" if self.paused else "Simulation resumed"))
            elif t == "env":
                if msg.get("terrain") in TERRAINS:
                    self.sim.set_terrain(msg["terrain"])
                    self.events.append(("info", f"Terrain: {msg['terrain']}"))
                if msg.get("gravity") in GRAVITIES:
                    self.sim.set_gravity(msg["gravity"])
                    self.events.append(("info", f"Gravity: {msg['gravity']}"))

    # -- outbound snapshot -------------------------------------------------
    def snapshot(self):
        with self.lock:
            s, rc, jc = self.sim, self.rc, self.rc.jump
            pos, quat = s.body_poses()
            vxb, vyb = s.body_vel()
            p = s.pos()
            snap = {
                "t": "state", "time": round(float(s.data.time), 3), "rtf": round(self.rtf, 2),
                "p": np.round(pos, 4).tolist(), "q": np.round(quat, 4).tolist(),
                "base": [round(float(p[0]), 3), round(float(p[1]), 3), round(float(p[2]), 3), round(s.yaw(), 3)],
                "vel": [round(vxb, 3), round(vyb, 3)], "tilt": round(s.tilt_deg(), 2),
                "feet": [int(f) for f in s.foot_contacts()],
                "joints": np.round(np.degrees(s.joint_angles()), 1).tolist(),
                "state": rc.state, "dir": rc.walk_dir, "estop": rc.estop, "sit": rc.want_sit,
                "jump": {"ready": bool(jc.ready), "active": bool(jc.active), "phase": jc.state,
                         "cool": round(float(jc.cool_left), 2), "pending": bool(rc.pending_jump)},
                "paused": self.paused, "env": {"terrain": s.terrain, "gravity": s.gravity},
            }
        return snap

    def drain_events(self):
        out = []
        while self.events:
            kind, text = self.events.popleft()
            out.append({"t": "event", "kind": kind, "msg": text})
        return out


def _clamp(v, lo=-1.0, hi=1.0):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return 0.0
    return lo if v != v else max(lo, min(hi, v))
