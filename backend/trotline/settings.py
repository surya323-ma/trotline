"""Runtime configuration: config.json defaults overridden by environment variables."""
import json
import os

PKG_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(PKG_DIR, "..", ".."))


def load():
    with open(os.path.join(PKG_DIR, "config.json")) as fh:
        cfg = json.load(fh)
    env = os.environ
    cfg["paths"] = {
        "models": env.get("TROTLINE_MODEL_DIR", os.path.join(ROOT, "models")),
        "frontend": env.get("TROTLINE_FRONTEND_DIR", os.path.join(ROOT, "frontend")),
    }
    srv = cfg["server"]
    srv["max_sessions"] = int(env.get("MAX_SESSIONS", srv["max_sessions"]))
    srv["state_hz"] = int(env.get("STATE_HZ", srv["state_hz"]))
    srv["idle_timeout_s"] = float(env.get("IDLE_TIMEOUT_S", srv["idle_timeout_s"]))
    srv["allowed_origins"] = [o.strip() for o in env.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]
    return cfg
