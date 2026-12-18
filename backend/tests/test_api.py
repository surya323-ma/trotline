import struct
import time

import pytest
from fastapi.testclient import TestClient

from trotline.app import app

client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_model_export_consistent():
    meta = client.get("/api/model").json()
    assert len(meta["bodies"]) == 13 and len(meta["joints"]) == 12 and meta["geoms"]
    for m in meta["meshes"]:
        blob = client.get(f"/api/model/mesh/{m['id']}").content
        nv, nf = struct.unpack("<II", blob[:8])
        assert (nv, nf) == (m["vertices"], m["faces"])
        assert len(blob) == 8 + nv * 12 + nf * 12
    assert client.get("/api/model/mesh/99").status_code == 404


def test_stats():
    s = client.get("/api/stats").json()
    assert "ice" in s["terrains"] and "moon" in s["gravities"]


def test_websocket_walk_and_estop():
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["t"] == "hello"
        x0 = None
        deadline = time.time() + 12
        last = None
        while time.time() < deadline:
            ws.send_json({"t": "cmd", "vx": 1, "vy": 0, "wz": 0, "sit": False})
            msg = ws.receive_json()
            if msg["t"] != "state":
                continue
            x0 = msg["base"][0] if x0 is None else x0
            last = msg
            if msg["base"][0] - x0 > 0.5:
                break
        assert last and last["base"][0] - x0 > 0.5
        assert len(last["p"]) == 39 and len(last["q"]) == 52 and len(last["feet"]) == 4
        ws.send_json({"t": "estop", "on": True})
        for _ in range(40):
            msg = ws.receive_json()
            if msg["t"] == "state" and msg["estop"]:
                break
        else:
            pytest.fail("estop not reflected")


def test_websocket_ignores_garbage():
    with client.websocket_connect("/ws") as ws:
        ws.receive_json()
        ws.send_text("not json")
        ws.send_text("[1,2,3]")
        ws.send_json({"t": "cmd", "vx": "NaN", "vy": 9e9, "wz": None})
        ws.send_json({"t": "ping", "ts": 5})
        for _ in range(50):
            m = ws.receive_json()
            if m["t"] == "pong":
                assert m["ts"] == 5
                break
        else:
            pytest.fail("no pong")
