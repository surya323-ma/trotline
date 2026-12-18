"""Exports the visual meshes of the loaded MuJoCo model so Three.js can draw them.

MuJoCo re-centres meshes on their inertial frame when compiling, so we send the
*compiled* vertices (model.mesh_vert), which line up with geom_pos / geom_quat."""
import struct

import mujoco
import numpy as np


def _name(m, obj, i):
    return mujoco.mj_id2name(m, obj, i) or f"{obj}_{i}"


def describe(m):
    bodies = [{"id": b - 1, "name": _name(m, mujoco.mjtObj.mjOBJ_BODY, b), "parent": int(m.body_parentid[b]) - 1}
              for b in range(1, m.nbody)]
    meshes = [{"id": i, "name": _name(m, mujoco.mjtObj.mjOBJ_MESH, i),
               "vertices": int(m.mesh_vertnum[i]), "faces": int(m.mesh_facenum[i])} for i in range(m.nmesh)]
    geoms = []
    for g in range(m.ngeom):
        if m.geom_type[g] != mujoco.mjtGeom.mjGEOM_MESH or m.geom_group[g] != 2:
            continue
        geoms.append({"body": int(m.geom_bodyid[g]) - 1, "mesh": int(m.geom_dataid[g]),
                      "pos": np.round(m.geom_pos[g], 6).tolist(), "quat": np.round(m.geom_quat[g], 6).tolist()})
    feet = [_name(m, mujoco.mjtObj.mjOBJ_GEOM, g) for g in range(m.ngeom) if m.geom_type[g] == mujoco.mjtGeom.mjGEOM_SPHERE
            and mujoco.mj_id2name(m, mujoco.mjtObj.mjOBJ_GEOM, g)]
    return {"bodies": bodies, "meshes": meshes, "geoms": geoms, "joints": [], "feet": feet}


def mesh_bytes(m, i):
    """Binary layout: uint32 nv, uint32 nf, float32[nv*3], uint32[nf*3] (little endian)."""
    va, vn = int(m.mesh_vertadr[i]), int(m.mesh_vertnum[i])
    fa, fn = int(m.mesh_faceadr[i]), int(m.mesh_facenum[i])
    verts = np.ascontiguousarray(m.mesh_vert[va:va + vn], dtype="<f4")
    faces = np.ascontiguousarray(m.mesh_face[fa:fa + fn], dtype="<u4")
    return struct.pack("<II", vn, fn) + verts.tobytes() + faces.tobytes()
