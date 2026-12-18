import numpy as np
from .locomotion import pose_targets

IDLE, CROUCH, EXTEND, FLIGHT, LAND, RECOVER = "IDLE", "CROUCH", "EXTEND", "FLIGHT", "LAND", "RECOVER"

KP, KD = 2.9, 0.17
KR, KDR = 2.0, 0.2
DMAX = 0.07
KX, KXD = 0.47, 0.16
X_EXT = -0.10
T_CROUCH, T_EXTEND_MAX = 0.45, 0.16


class JumpController:
    def __init__(self, cfg):
        j = cfg["jump"]
        self.crouch_h = j["crouch_height"]
        self.extend_h = j["extend_height"]
        self.tuck_h = j["tuck_height"]
        self.cooldown = j["cooldown_s"]
        self.stand_h = cfg["gait"]["body_height"]
        self.x_shift = cfg["gait"].get("x_shift", 0.0)
        self.state = IDLE
        self.t = 0.0
        self.cool_left = 0.0
        self.height = self.stand_h
        self._dp = 0.0
        self._dr = 0.0
        self._sw = 0.0
        self._xe = 0.0

    @property
    def active(self):
        return self.state != IDLE

    @property
    def ready(self):
        return self.state == IDLE and self.cool_left <= 0.0

    def reset(self):
        self.state, self.t, self.cool_left = IDLE, 0.0, 0.0
        self.height = self.stand_h
        self._dp = self._dr = self._sw = self._xe = 0.0

    def trigger(self):
        if not self.ready:
            return False
        self.state, self.t = CROUCH, 0.0
        return True

    def abort(self):
        if self.state != IDLE:
            self.state, self.t = RECOVER, 0.0

    def update(self, dt, feet_in_contact, att=(0.0, 0.0, 0.0, 0.0)):
        roll, pitch, wx, wy = att
        if self.cool_left > 0:
            self.cool_left = max(0.0, self.cool_left - dt)
        if self.state == IDLE:
            return None
        self.t += dt
        fb, self._xe = 0.0, 0.0
        if self.state == CROUCH:
            a = min(1.0, self.t / T_CROUCH)
            self.height = self.stand_h + (self.crouch_h - self.stand_h) * (a * a * (3 - 2 * a))
            if self.t >= T_CROUCH + 0.15:
                self.state, self.t = EXTEND, 0.0
        elif self.state == EXTEND:
            self.height, fb, self._xe = self.extend_h, 1.0, X_EXT
            if (feet_in_contact == 0 and self.t > 0.03) or self.t > T_EXTEND_MAX:
                self.state, self.t = FLIGHT, 0.0
        elif self.state == FLIGHT:
            a = min(1.0, self.t / 0.1)
            self.height = self.extend_h + (self.tuck_h - self.extend_h) * a
            if (feet_in_contact >= 1 and self.t > 0.12) or self.t > 1.0:
                self.state, self.t = LAND, 0.0
        elif self.state == LAND:
            self.height, fb = self.stand_h - 0.03, 0.5
            if self.t > 0.30:
                self.state, self.t = RECOVER, 0.0
        elif self.state == RECOVER:
            a = min(1.0, self.t / 0.5)
            self.height, fb = (self.stand_h - 0.03) + 0.03 * a, 0.5
            if self.t >= 0.5:
                self.state, self.t = IDLE, 0.0
                self.cool_left = self.cooldown
                self.height = self.stand_h
                fb = 0.0
        dp = float(np.clip(KP * pitch + KD * wy, -DMAX, DMAX))
        dr = float(np.clip(KR * roll + KDR * wx, -DMAX, DMAX))
        self._dp, self._dr = fb * dp, fb * dr
        self._sw = float(np.clip(-KX * pitch - KXD * wy, -0.09, 0.09)) if self.state in (FLIGHT, LAND) else 0.0
        return self.height

    def targets(self):
        x = self.x_shift + self._xe + self._sw
        return pose_targets(self.height + self._dp, self.height - self._dp, x, x, h_left_bias=-self._dr)
