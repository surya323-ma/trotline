import math
import numpy as np

LEGS = ["FR", "FL", "RR", "RL"]
HIP_XY = {"FR": (0.1881, -0.04675), "FL": (0.1881, 0.04675),
          "RR": (-0.1881, -0.04675), "RL": (-0.1881, 0.04675)}
SIDE = {"FR": -1.0, "FL": 1.0, "RR": -1.0, "RL": 1.0}
L1 = L2 = 0.213
OFF = 0.08
LIM_AB = (-0.80, 0.80)
LIM_TH = (-0.60, 4.40)
LIM_KN = (-2.75, -0.95)


def leg_ik(leg, x, y, z):
    off = SIDE[leg] * OFF
    l2 = y * y + z * z - off * off
    l = math.sqrt(max(l2, 1e-6))
    ab = math.atan2(z, y) - math.atan2(-l, off)
    d = min(math.hypot(x, l), 2 * L1 * 0.999)
    psi = math.atan2(-x, l)
    phi = math.acos(d / (2 * L1))
    th = psi + phi
    kn = -2 * phi
    return (float(np.clip(ab, *LIM_AB)), float(np.clip(th, *LIM_TH)), float(np.clip(kn, *LIM_KN)))


class TrotGait:
    def __init__(self, cfg):
        g = cfg["gait"]
        self.freq = g["frequency_hz"]
        self.duty = g["duty"]
        self.height = g["body_height"]
        self.swing_h = g["swing_height"]
        self.x_shift = g.get("x_shift", 0.0)
        self.phase = 0.0
        self.amp = 0.0
        self.phase_off = {"FR": 0.0, "RL": 0.0, "FL": 0.5, "RR": 0.5}

    def reset(self):
        self.phase = 0.0
        self.amp = 0.0

    def targets(self, dt, vx, vy, wz, height=None):
        h = self.height if height is None else height
        speed = abs(vx) + abs(vy) + abs(wz) * 0.25
        target_amp = 1.0 if speed > 0.01 else 0.0
        rate = 4.0 * dt
        self.amp += float(np.clip(target_amp - self.amp, -rate, rate))
        if self.amp > 0.0:
            self.phase = (self.phase + self.freq * dt) % 1.0
        T_st = self.duty / self.freq
        out = np.zeros(12)
        for i, leg in enumerate(LEGS):
            hx, hy = HIP_XY[leg]
            sx = vx - wz * hy
            sy = vy + wz * hx
            ph = (self.phase + self.phase_off[leg]) % 1.0
            if ph < self.duty:
                s = ph / self.duty
                px = sx * T_st * (0.5 - s)
                py = sy * T_st * (0.5 - s)
                lift = 0.0
            else:
                s = (ph - self.duty) / (1.0 - self.duty)
                f = s - math.sin(2 * math.pi * s) / (2 * math.pi)
                px = sx * T_st * (-0.5 + f)
                py = sy * T_st * (-0.5 + f)
                lift = self.swing_h * 0.5 * (1 - math.cos(2 * math.pi * s)) * self.amp
            if self.amp < 1e-3 and target_amp == 0.0:
                px = py = lift = 0.0
            z = -h + lift
            ab, th, kn = leg_ik(leg, self.x_shift + px, SIDE[leg] * OFF + py, z)
            out[3 * i:3 * i + 3] = (ab, th, kn)
        return out


def stand_targets(height=0.27, x_shift=0.0):
    out = np.zeros(12)
    for i, leg in enumerate(LEGS):
        out[3 * i:3 * i + 3] = leg_ik(leg, x_shift, SIDE[leg] * OFF, -height)
    return out


def pose_targets(h_front, h_rear, x_front, x_rear, h_left_bias=0.0):
    out = np.zeros(12)
    for i, leg in enumerate(LEGS):
        front = leg[0] == "F"
        h = (h_front if front else h_rear) + (h_left_bias if leg[1] == "L" else -h_left_bias)
        x = x_front if front else x_rear
        out[3 * i:3 * i + 3] = leg_ik(leg, x, SIDE[leg] * OFF, -h)
    return out
