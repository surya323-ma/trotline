# Architecture

**Why the server draws nothing.** Server-side MuJoCo rendering needs OpenGL (EGL or OSMesa) and is slow on shared CPUs. Instead the server streams the poses of the 13 rigid bodies at 30 Hz and the browser draws the compiled MuJoCo meshes with Three.js, easing poses between packets. The server image therefore needs no GPU or GL libraries.

**Coordinate frames.** MuJoCo is z-up; Three.js is y-up. The robot group is rotated -90 degrees about X, so MuJoCo positions and quaternions are applied unchanged. World-space helpers (ground, trail, markers) use `(x, z, -y)`.

**Mesh export.** MuJoCo recentres meshes on their inertial frame at compile time, so `model_export.py` sends the compiled vertices rather than the STL files, which keeps them aligned with `geom_pos` and `geom_quat`.

**Sessions.** Each WebSocket owns a `Session`: a model, a data block and a physics thread running at real time with a 0.1 s catch-up cap. The control loop (100 Hz) lives in `controller.py`; the gait generator is in `locomotion.py`; jumping is a state machine (crouch, extend, flight, land, recover) in `jump.py`.

**Safety layers.** Browser: gesture confirmation frames, flicker rejection, jump re-arming. Server: command watchdog, clamped inputs, rate limiting, E-stop that aborts jumps and locks the pose, session cap and idle reaping.

**Extending.** Add a gesture in `gesture.js` and `GESTURES`; add a terrain in `sim.TERRAINS` and a button in `index.html`; add a course step type in `mission.js`.
