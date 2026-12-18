import math
import numpy as np
from .locomotion import TrotGait, stand_targets, pose_targets
from .jump import JumpController, IDLE


GAIN_RIGHT = 1.9
SIT = dict(h_front=0.30, h_rear=0.10, x_front=-0.02, x_rear=-0.09)
SIT_TIME, STAND_TIME = 1.4, 1.0


def _wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


class RobotController:
    def __init__(self, cfg, sim):
        self.cfg, self.sim = cfg, sim
        self.lim = cfg["limits"]
        self.gait = TrotGait(cfg)
        self.jump = JumpController(cfg)
        self.stand_h = cfg["gait"]["body_height"]
        self.cmd = np.zeros(3)
        self.target = np.zeros(3)
        self.estop = False
        self.pending_jump = False
        self.pending_t = 0.0
        self.q_cmd = sim.home.copy()
        self.yaw_ref = sim.yaw()
        self.state = "STANDING"
        self.walk_dir = "-"
        self._estop_h = 0.20
        self.want_sit = False
        self.sit_blend = 0.0
        self._q_stand = stand_targets(self.stand_h, self.gait.x_shift)
        self._q_sit = pose_targets(SIT["h_front"], SIT["h_rear"], SIT["x_front"], SIT["x_rear"])
        self._h = self.stand_h

    def set_command(self, vx, vy, wz):
        self.target = np.array([vx, vy, wz], dtype=float)

    def set_sit(self, on):
        self.want_sit = bool(on) and not self.estop

    def request_jump(self):
        if not self.estop and self.jump.ready and self.sit_blend <= 0.0 and not self.want_sit:
            self.pending_jump = True
            self.pending_t = 0.0

    def set_estop(self, on):
        self.estop = on
        if on:
            self.target[:] = 0
            self.pending_jump = False
            self.want_sit = False
            self.jump.abort()

    def reset(self):
        self.gait.reset()
        self.jump.reset()
        self.cmd[:] = 0
        self.target[:] = 0
        self.pending_jump = False
        self.q_cmd = self.sim.home.copy()
        self.yaw_ref = self.sim.yaw()
        self.estop = False
        self.want_sit = False
        self.sit_blend = 0.0
        self._h = self.stand_h

    def update(self, dt):
        L = self.lim
        feet = self.sim.feet_in_contact()
        scale = np.array([L["max_vx"], L["max_vy"], L["max_wz"]])
        sitting = self.want_sit or self.sit_blend > 0.0
        tgt = np.zeros(3) if (self.estop or self.jump.active or sitting) else self.target * scale
        if self.pending_jump:
            tgt[:] = 0
        for i in range(3):
            err = tgt[i] - self.cmd[i]
            rate = (L["accel"] if abs(tgt[i]) > abs(self.cmd[i]) else L["decel"]) * scale[i]
            self.cmd[i] += float(np.clip(err, -rate * dt, rate * dt))

        if self.pending_jump:
            self.pending_t += dt
            vxb, vyb = self.sim.body_vel()
            settled = (self.sit_blend <= 0.0 and np.all(np.abs(self.cmd) < 0.02) and self.gait.amp < 0.02 and feet == 4
                       and abs(vxb) < 0.06 and abs(vyb) < 0.06
                       and float(np.max(np.abs(self.q_cmd - stand_targets(self.stand_h, self.gait.x_shift)))) < 0.06)
            if settled and self.jump.ready:
                self.jump.trigger()
                self.pending_jump = False
            elif self.pending_t > 3.0:
                self.pending_jump = False
        jh = self.jump.update(dt, feet, self.sim.attitude())
        if jh is not None:
            q = self.jump.targets()
            self.q_cmd = q
            self.sim.set_ctrl(q)
            self.state = f"JUMP: {self.jump.state}"
            self.walk_dir = "-"
            self.gait.reset()
            self.yaw_ref = self.sim.yaw()
            return

        calm = self.gait.amp < 0.02 and float(np.max(np.abs(self.cmd))) < 0.03
        if self.want_sit and not self.estop and calm:
            self.sit_blend = min(1.0, self.sit_blend + dt / SIT_TIME)
        elif not self.want_sit and self.sit_blend > 0.0:
            self.sit_blend = max(0.0, self.sit_blend - dt / STAND_TIME)
        if self.sit_blend > 0.0:
            a = self.sit_blend
            q = self._q_stand + (self._q_sit - self._q_stand) * (a * a * (3 - 2 * a))
            self.q_cmd = self.q_cmd + np.clip(q - self.q_cmd, -14.0 * dt, 14.0 * dt)
            self.sim.set_ctrl(self.q_cmd)
            self.gait.reset()
            self.yaw_ref = self.sim.yaw()
            self.walk_dir = "-"
            self.state = "SITTING" if (self.want_sit and a >= 1.0) else ("SITTING DOWN" if self.want_sit else "STANDING UP")
            return

        vx, vy, wz = self.cmd
        vx_g = vx * (1.55 if vx > 0 else 0.95) + 0.45 * abs(vy)
        vy_g = vy * (1.0 if vy > 0 else GAIN_RIGHT)
        if abs(wz) > 0.02 or abs(self.target[2]) > 0.05:
            self.yaw_ref = self.sim.yaw()
            wz_g = wz
        else:
            wz_g = float(np.clip(-1.5 * _wrap(self.sim.yaw() - self.yaw_ref), -0.35, 0.35)) if self.gait.amp > 0.05 else 0.0
            if self.gait.amp <= 0.05:
                self.yaw_ref = self.sim.yaw()
        h_t = self._estop_h if self.estop else self.stand_h
        self._h += float(np.clip(h_t - self._h, -0.12 * dt, 0.12 * dt))
        height = self._h
        q = self.gait.targets(dt, vx_g, vy_g, wz_g, height=height)
        rate = 14.0 * dt
        self.q_cmd = self.q_cmd + np.clip(q - self.q_cmd, -rate, rate)
        self.sim.set_ctrl(self.q_cmd)

        spd = np.abs(self.cmd)
        if self.estop:
            self.state, self.walk_dir = "EMERGENCY STOP", "-"
        elif self.pending_jump:
            self.state, self.walk_dir = "BRAKING FOR JUMP", "-"
        elif spd[0] < 0.02 and spd[1] < 0.02 and spd[2] < 0.03:
            self.state = "STOPPING" if self.gait.amp > 0.05 else "STANDING"
            self.walk_dir = "-"
        else:
            self.state = "WALKING"
            if spd[0] >= spd[1] and spd[0] >= spd[2] * 0.5:
                self.walk_dir = "FORWARD" if vx > 0 else "BACKWARD"
            elif spd[1] > 0:
                self.walk_dir = "LEFT" if vy > 0 else "RIGHT"
            else:
                self.walk_dir = "TURN LEFT" if wz > 0 else "TURN RIGHT"
