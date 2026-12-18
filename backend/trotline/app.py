"""FastAPI application: static frontend, model export, health endpoints and the control WebSocket."""
import asyncio
import json
import mimetypes
import os
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import __version__, model_export, settings
from .session import Session
from .sim import GRAVITIES, TERRAINS, Simulation

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/javascript", ".js")

CFG = settings.load()
STARTED = time.time()
SESSIONS: dict[str, Session] = {}
_MODEL_CACHE: dict = {}


def _model_ready():
    return os.path.isfile(os.path.join(CFG["paths"]["models"], CFG["sim"]["scene"]))


def _ensure_export():
    """Compile the model once and cache the JSON description and mesh blobs."""
    if _MODEL_CACHE:
        return _MODEL_CACHE
    sim = Simulation(CFG)
    meta = model_export.describe(sim.model)
    meta["joints"] = ["FR_hip", "FR_thigh", "FR_calf", "FL_hip", "FL_thigh", "FL_calf",
                      "RR_hip", "RR_thigh", "RR_calf", "RL_hip", "RL_thigh", "RL_calf"]
    meta["feet"] = ["FR", "FL", "RR", "RL"]
    _MODEL_CACHE["meta"] = meta
    _MODEL_CACHE["meshes"] = {i: model_export.mesh_bytes(sim.model, i) for i in range(sim.model.nmesh)}
    return _MODEL_CACHE


@asynccontextmanager
async def lifespan(app):
    reaper = asyncio.create_task(_reap_idle())
    yield
    reaper.cancel()
    for s in list(SESSIONS.values()):
        s.close()


async def _reap_idle():
    while True:
        await asyncio.sleep(15)
        now = time.monotonic()
        for sid, s in list(SESSIONS.items()):
            if now - s.last_seen > CFG["server"]["idle_timeout_s"]:
                s.close()
                SESSIONS.pop(sid, None)


app = FastAPI(title="Trotline", version=__version__, lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
    return resp


@app.get("/api/health")
def health():
    ok = _model_ready()
    return JSONResponse({"status": "ok" if ok else "model-missing", "version": __version__}, status_code=200 if ok else 503)


@app.get("/api/stats")
def stats():
    return {"version": __version__, "uptime_s": round(time.time() - STARTED), "sessions": len(SESSIONS),
            "max_sessions": CFG["server"]["max_sessions"], "terrains": list(TERRAINS), "gravities": list(GRAVITIES)}


@app.get("/api/model")
def model_meta():
    if not _model_ready():
        raise HTTPException(503, "Go1 model files missing - run backend/scripts/fetch_model.py")
    return JSONResponse(_ensure_export()["meta"], headers={"Cache-Control": "public, max-age=3600"})


@app.get("/api/model/mesh/{idx}")
def model_mesh(idx: int):
    if not _model_ready():
        raise HTTPException(503, "Go1 model files missing")
    blob = _ensure_export()["meshes"].get(idx)
    if blob is None:
        raise HTTPException(404, "unknown mesh")
    return Response(blob, media_type="application/octet-stream", headers={"Cache-Control": "public, max-age=86400"})


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    allowed = CFG["server"]["allowed_origins"]
    origin = ws.headers.get("origin")
    if allowed and origin and origin not in allowed:
        await ws.close(code=1008)
        return
    await ws.accept()
    if not _model_ready():
        await ws.send_json({"t": "error", "msg": "Go1 model files missing on server"})
        await ws.close(code=1011)
        return
    if len(SESSIONS) >= CFG["server"]["max_sessions"]:
        await ws.send_json({"t": "busy", "msg": "All simulation slots are in use. Try again in a minute."})
        await ws.close(code=1013)
        return
    sid = uuid.uuid4().hex[:8]
    loop = asyncio.get_running_loop()
    session = await loop.run_in_executor(None, Session, CFG, sid)
    SESSIONS[sid] = session
    await ws.send_json({"t": "hello", "sid": sid, "version": __version__, "state_hz": CFG["server"]["state_hz"]})
    sender = asyncio.create_task(_pump(ws, session))
    window, count = time.monotonic(), 0
    try:
        while True:
            raw = await ws.receive_text()
            now = time.monotonic()
            if now - window >= 1.0:
                window, count = now, 0
            count += 1
            if count > CFG["server"]["max_msgs_per_s"] or len(raw) > 2048:
                continue  # drop floods and oversized frames
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            if msg.get("t") == "ping":
                await ws.send_json({"t": "pong", "ts": msg.get("ts")})
            else:
                session.apply(msg)
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        session.close()
        SESSIONS.pop(sid, None)


async def _pump(ws: WebSocket, session: Session):
    period = 1.0 / CFG["server"]["state_hz"]
    try:
        while True:
            await ws.send_json(session.snapshot())
            for ev in session.drain_events():
                await ws.send_json(ev)
            await asyncio.sleep(period)
    except Exception:
        pass


FRONTEND = CFG["paths"]["frontend"]
if os.path.isdir(FRONTEND):
    @app.get("/")
    def index():
        return FileResponse(os.path.join(FRONTEND, "index.html"))

    app.mount("/", StaticFiles(directory=FRONTEND), name="static")
