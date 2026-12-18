"""Headless MuJoCo wrapper for the Go1. No rendering happens on the server:
the browser draws the robot from the body poses we stream."""
import math
import os

import mujoco
import numpy as np

JOINTS = ["FR_hip", "FR_thigh", "FR_calf", "FL_hip", "FL_thigh", "FL_calf",
          "RR_hip", "RR_thigh", "RR_calf", "RL_hip", "RL_thigh", "RL_calf"]
FEET = ("FR", "FL", "RR", "RL")
TERRAINS = {"grip": 1.0, "grass": 0.7, "wet": 0.45, "ice": 0.22}
GRAVITIES = {"earth": 9.81, "mars": 3.71, "moon": 1.62}


class Simulation:
    def __init__(self, cfg):
        path = os.path.join(cfg["paths"]["models"], cfg["sim"]["scene"])
        self.model = mujoco.MjModel.from_xml_path(path)
        self.data = mujoco.MjData(self.model)
        self.dt = self.model.opt.timestep
        self.foot_ids = [self.model.geom(n).id for n in FEET]
        self.floor_id = self.model.geom("floor").id
        self.trunk_id = self.model.body("trunk").id
        self.home = np.array(self.model.key_ctrl[0]).copy()
        self.terrain, self.gravity = "grip", "earth"
        self.reset()

    # -- lifecycle ---------------------------------------------------------
    def reset(self):
        mujoco.mj_resetDataKeyframe(self.model, self.data, 0)
        self.data.ctrl[:] = self.home
        mujoco.mj_forward(self.model, self.data)

    def step(self, n=1):
        for _ in range(n):
            mujoco.mj_step(self.model, self.data)

    def set_ctrl(self, q):
        lo, hi = self.model.actuator_ctrlrange[:, 0], self.model.actuator_ctrlrange[:, 1]
        self.data.ctrl[:] = np.clip(q, lo, hi)

    # -- environment -------------------------------------------------------
    def set_terrain(self, name):
        mu = TERRAINS[name]
        self.model.geom_friction[self.floor_id, 0] = mu
        for f in self.foot_ids:
            self.model.geom_friction[f, 0] = max(mu, 0.2) if name == "ice" else 0.8
        self.terrain = name

    def set_gravity(self, name):
        self.model.opt.gravity[:] = (0.0, 0.0, -GRAVITIES[name])
        self.gravity = name

    # -- sensing -----------------------------------------------------------
    def foot_contacts(self):
        hit = set()
        d = self.data
        for i in range(d.ncon):
            c = d.contact[i]
            for f in self.foot_ids:
                if (c.geom1 == f and c.geom2 == self.floor_id) or (c.geom2 == f and c.geom1 == self.floor_id):
                    hit.add(f)
        return [f in hit for f in self.foot_ids]

    def feet_in_contact(self):
        return sum(self.foot_contacts())

    def yaw(self):
        w, x, y, z = self.data.qpos[3:7]
        return math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))

    def tilt_deg(self):
        up = self.data.xmat[self.trunk_id].reshape(3, 3)[2, 2]
        return math.degrees(math.acos(max(-1.0, min(1.0, up))))

    def attitude(self):
        w, x, y, z = self.data.qpos[3:7]
        pitch = math.asin(max(-1.0, min(1.0, 2 * (w * y - z * x))))
        roll = math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
        return roll, pitch, float(self.data.qvel[3]), float(self.data.qvel[4])

    def pos(self):
        return self.data.qpos[:3].copy()

    def body_vel(self):
        yaw = self.yaw()
        vx, vy = self.data.qvel[0], self.data.qvel[1]
        c, s = math.cos(yaw), math.sin(yaw)
        return c * vx + s * vy, -s * vx + c * vy

    def joint_angles(self):
        return self.data.qpos[7:19].copy()

    # -- export for the browser -------------------------------------------
    def body_poses(self):
        """Poses of every body except the world: flat lists (x,y,z) and (w,x,y,z)."""
        return (self.data.xpos[1:].reshape(-1).tolist(), self.data.xquat[1:].reshape(-1).tolist())
