# Trotline

**A gesture command deck for a simulated quadruped robot.** Hold up your hand and a Unitree Go1 walks, sits and jumps in a real physics engine. Hand tracking runs in your browser, physics runs on the server, and the robot is drawn live in 3D.

```
 Browser                                          Server (Docker / Render)
 ┌──────────────────────────────┐   WebSocket     ┌─────────────────────────────┐
 │ Webcam → MediaPipe hands     │  cmd 20 Hz ───▶ │ FastAPI  /ws                │
 │ Gesture recogniser (JS)      │                 │  └ Session thread per user  │
 │ Keyboard / touch joystick    │ ◀─── state 30 Hz│     MuJoCo Go1 @ 500 Hz     │
 │ Three.js scene (STL meshes)  │                 │     Trot gait + jump + sit  │
 │ Telemetry, course, log, CSV  │  REST: /api/*   │     Command watchdog 0.6 s  │
 └──────────────────────────────┘                 └─────────────────────────────┘
```

No video ever leaves your device. The server only receives three numbers (forward, turn, sit) and a few button events.

## Features

- **Three ways to drive**: hand camera, keyboard, or an on-screen joystick for phones.
- **Hand vocabulary with live confirmation rings**: open palm forward, one finger back, two fingers sit, three fingers jump, fist stop. Optional palm-position steering.
- **Real physics, remote**: MuJoCo simulates the Go1; the server streams body poses and the browser renders the original STL meshes with shadows.
- **Four camera modes**: follow, chase, top-down, free orbit.
- **Environment lab**: terrain (grip, grass, wet, ice) and gravity (Earth, Mars, Moon) change at runtime.
- **Agility course**: walk to a gate, sit 2 s, jump, return. Timer and personal best.
- **Telemetry**: live sparklines for speed, height and tilt, foot-contact pads, joint angles, event log, CSV export.
- **Safety**: E-stop, pause, reset, server-side command watchdog (no command for 0.6 s stops the robot), message rate limit, session cap, idle reaper.
- **Self-hosted front end**: Three.js, MediaPipe and the hand model are baked into the image. No CDN needed at runtime (only the Google Fonts stylesheet, which has fallbacks).

## Quick start (local)

Requires Python 3.10+ and Node 18+ (Node only for the gesture tests).

```bash
git clone https://github.com/<you>/trotline.git && cd trotline
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
make setup            # or: pip install -r requirements-dev.txt && python backend/scripts/fetch_model.py
make run              # or: cd backend && python -m trotline
```

Open <http://localhost:8000>. Browsers allow the camera on `localhost` and on HTTPS only.

## Docker

```bash
docker build -t trotline .
docker run --rm -p 8000:8000 trotline
# or
docker compose up --build
```

The build downloads the Go1 model, Three.js, MediaPipe and the hand model once. The image runs as a non-root user with a health check on `/api/health`.

## Push to GitHub

```bash
git init && git add . && git commit -m "Trotline v1.0.0"
git branch -M main
git remote add origin https://github.com/<you>/trotline.git
git push -u origin main
```

`.github/workflows/ci.yml` then runs the Python physics/API tests, the Node gesture tests and a Docker build with a health check on every push.

## Deploy on Render

1. Push the repo to GitHub.
2. In Render: **New > Blueprint**, select the repo. `render.yaml` creates a Docker web service with the health check preset.
   (Or **New > Web Service > Docker** and keep the defaults. Render supplies `PORT`.)
3. Open the `onrender.com` URL. It is HTTPS, so the webcam works.

Sizing notes:
- The free plan has 0.1 CPU. It runs, but the simulation will lag (see the live `rtf` value in the API state, 1.0 is real time). Use **Starter** or larger for smooth demos.
- Keep one instance. Sessions live in process memory, so do not scale horizontally without sticky sessions.
- `MAX_SESSIONS` caps concurrent robots. Roughly one session per 0.25 CPU is a good rule.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 8000 | HTTP port (Render sets it) |
| `MAX_SESSIONS` | 3 | Simultaneous simulations; extra users see "server full" |
| `STATE_HZ` | 30 | State broadcast rate |
| `IDLE_TIMEOUT_S` | 300 | Sessions with no messages are closed |
| `ALLOWED_ORIGINS` | any | Comma-separated Origin allow-list for the WebSocket |
| `TROTLINE_MODEL_DIR` | `./models` | Where `unitree_go1/scene.xml` lives |

Gait, limits and jump tuning are in `backend/trotline/config.json`.

## Controls

| Hand | Action |
|---|---|
| Open palm (four fingers) | Walk forward (steer with palm position if enabled) |
| One finger | Walk backward |
| Two fingers | Sit and hold |
| Three fingers | Jump (3 s cooldown, not while sitting) |
| Fist | Stop and stand |
| No hand | Robot stops, posture held |

Keys (Keys mode): `W S` forward/back, `A D` turn, `X` sit, `J` jump, `F` stop. Always on: `Space` E-stop, `P` pause, `R` reset, `V` next camera.

## Project layout

```
backend/trotline/   app.py (API + WS)  session.py  sim.py  controller.py  locomotion.py  jump.py  model_export.py
backend/scripts/    fetch_model.py (Go1 model, Three.js, MediaPipe, hand model)
backend/tests/      physics + API tests (pytest)
frontend/           index.html  css/app.css  js/{main,scene,gesture,tracker,input,net,charts,mission}.js
frontend/tests/     gesture tests (node --test)
docs/               ARCHITECTURE.md  PROTOCOL.md
```

## Tests

```bash
make test
```

Covers straight forward/backward walking, sit and stand, jump height and landing, no jump while sitting, E-stop, walking on grass and wet terrain, Mars-gravity jump, model export integrity, WebSocket walk, E-stop and garbage-input handling, and the gesture recogniser (rotation invariance, flicker rejection, single jump, re-arming).

## Troubleshooting

- **Camera denied or missing**: use HTTPS or localhost, allow the permission, close other apps using the camera, or switch to Keys / Touch.
- **Hand not detected**: good light, whole hand in frame, palm facing the camera.
- **"server full"**: raise `MAX_SESSIONS` or wait for an idle session to expire.
- **Laggy simulation on Render**: upgrade the plan; check `rtf` in `/ws` state messages.
- **Build cannot download assets**: the build needs access to github.com raw content, registry.npmjs.org and storage.googleapis.com.

## Credits

Gait, jump and sit logic adapted from the "Go1 Gesture Control" project by tubakhxn. Go1 model by Unitree Robotics (BSD-3-Clause) via MuJoCo Menagerie. See [NOTICE.md](NOTICE.md). Simulation only; no real robot is controlled.

## License

MIT for this project's code (see LICENSE). Third-party assets keep their own licences.
