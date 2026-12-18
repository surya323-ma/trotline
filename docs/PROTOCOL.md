# WebSocket protocol (`/ws`)

JSON text frames. Frames over 2 KB and more than `max_msgs_per_s` messages per second are dropped.

## Client to server
| Message | Fields |
|---|---|
| `cmd` | `vx` (-1..1 forward), `vy` (unused, 0), `wz` (-1..1 turn left positive), `sit` (bool). Send at ~20 Hz; silence for 0.6 s stops the robot. |
| `jump` | none; ignored unless the robot is standing, settled and off cooldown |
| `estop` | `on` (bool) |
| `reset`, `pause` (`on`) | |
| `env` | `terrain`: grip, grass, wet, ice; `gravity`: earth, mars, moon |
| `ping` | `ts` (echoed in `pong`) |

## Server to client
| Message | Fields |
|---|---|
| `hello` | `sid`, `version`, `state_hz` |
| `state` | `time`, `rtf`, `p` (13x3 body positions), `q` (13x4 w,x,y,z), `base` [x,y,z,yaw], `vel` [body vx, vy], `tilt`, `feet` [FR,FL,RR,RL], `joints` (12 deg), `state`, `dir`, `estop`, `sit`, `jump{ready,active,phase,cool,pending}`, `paused`, `env` |
| `event` | `kind` (info, warn), `msg` |
| `busy` / `error` | `msg`; socket then closes |
| `pong` | `ts` |

## REST
`GET /api/health` (503 if model missing), `GET /api/stats`, `GET /api/model` (bodies, meshes, visual geoms), `GET /api/model/mesh/{i}` (binary: u32 nv, u32 nf, f32 verts, u32 faces).
