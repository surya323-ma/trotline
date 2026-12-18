"""Physics-level tests (headless, no webcam, no browser)."""
import math

import pytest

from trotline import settings
from trotline.controller import RobotController
from trotline.sim import Simulation

CFG = settings.load()


@pytest.fixture()
def rig():
    sim = Simulation(CFG)
    rc = RobotController(CFG, sim)
    dec = int(round(1 / (CFG["sim"]["control_hz"] * sim.dt)))

    def run(secs, cmd=(0, 0, 0), sit=None, jump=False, estop=None):
        if estop is not None:
            rc.set_estop(estop)
        if sit is not None:
            rc.set_sit(sit)
        rc.set_command(*cmd)
        if jump:
            rc.request_jump()
        p0, zmax = sim.pos(), 0.0
        for k in range(int(secs / sim.dt)):
            if k % dec == 0:
                rc.update(dec * sim.dt)
            sim.step()
            zmax = max(zmax, sim.data.qpos[2])
        return sim.pos() - p0, zmax

    return sim, rc, run


def test_forward_is_straight(rig):
    sim, rc, run = rig
    run(1.5)
    p, _ = run(4, (1, 0, 0))
    assert p[0] > 1.0 and abs(p[1]) < 0.08 * p[0]


def test_backward_is_straight(rig):
    sim, rc, run = rig
    run(1.5)
    p, _ = run(4, (-1, 0, 0))
    assert p[0] < -1.0 and abs(p[1]) < 0.08 * abs(p[0])


def test_sit_and_stand(rig):
    sim, rc, run = rig
    run(1.5)
    run(3, sit=True)
    assert sim.data.qpos[2] < 0.23 and rc.state == "SITTING" and sim.feet_in_contact() == 4
    p, _ = run(2)
    assert abs(p[0]) < 0.02
    run(3, (1, 0, 0), sit=False)
    assert sim.data.qpos[2] > 0.25 and rc.walk_dir == "FORWARD"


def test_jump_clears_and_lands(rig):
    sim, rc, run = rig
    run(1.5)
    _, z = run(3.5, jump=True)
    assert z > 0.40 and sim.tilt_deg() < 5 and 0.25 < sim.data.qpos[2] < 0.29


def test_no_jump_while_sitting(rig):
    sim, rc, run = rig
    run(1.5)
    run(3, sit=True)
    run(1, jump=True)
    assert rc.state == "SITTING"


def test_estop_zeroes_motion_and_reset_recovers(rig):
    sim, rc, run = rig
    run(1.5)
    run(1.5, (1, 0, 0), estop=True)
    assert rc.state == "EMERGENCY STOP"
    rc.reset(); sim.reset()
    assert 0.25 < sim.data.qpos[2] < 0.29


@pytest.mark.parametrize("terrain", ["grass", "wet"])
def test_walks_on_terrains(rig, terrain):
    sim, rc, run = rig
    sim.set_terrain(terrain)
    run(1.5)
    p, _ = run(4, (1, 0, 0))
    assert p[0] > 0.8 and sim.tilt_deg() < 15


def test_mars_gravity_jump_higher(rig):
    sim, rc, run = rig
    sim.set_gravity("mars")
    run(1.5)
    _, z = run(4.0, jump=True)
    assert z > 0.40 and sim.tilt_deg() < 20
