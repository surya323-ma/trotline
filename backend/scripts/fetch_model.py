"""Download the Unitree Go1 MuJoCo model (mujoco_menagerie, BSD-3) and the MediaPipe hand model.

Run at Docker build time or once locally:  python backend/scripts/fetch_model.py
"""
import io, os, sys, tarfile, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODEL_DIR = os.path.join(ROOT, "models", "unitree_go1")
RAW = "https://raw.githubusercontent.com/google-deepmind/mujoco_menagerie/main/unitree_go1/"
FILES = ["go1.xml", "LICENSE", "assets/trunk.stl", "assets/hip.stl", "assets/thigh.stl",
         "assets/thigh_mirror.stl", "assets/calf.stl"]
HAND_URL = ("https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/"
            "float16/1/hand_landmarker.task")
HAND_DEST = os.path.join(ROOT, "frontend", "models", "hand_landmarker.task")

SCENE = """<mujoco model="trotline scene">
  <include file="go1.xml"/>
  <statistic center="0 0 0.1" extent="0.8"/>
  <worldbody>
    <geom name="floor" size="0 0 0.05" type="plane" friction="1.0 0.005 0.0001" rgba="0.4 0.5 0.6 1"/>
  </worldbody>
</mujoco>
"""


def get(url, dest, min_size=1):
    if os.path.isfile(dest) and os.path.getsize(dest) >= min_size:
        return
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    print("downloading", url)
    req = urllib.request.Request(url, headers={"User-Agent": "trotline-setup"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
        f.write(r.read())


VENDOR_DIR = os.path.join(ROOT, "frontend", "vendor")
NPM = "https://registry.npmjs.org/"
# (tarball, {member inside package/ : destination inside frontend/vendor/})
VENDOR = [
    (NPM + "three/-/three-0.160.0.tgz",
     {"build/three.module.js": "three.module.js",
      "examples/jsm/controls/OrbitControls.js": "addons/controls/OrbitControls.js"}),
    (NPM + "@mediapipe/tasks-vision/-/tasks-vision-0.10.14.tgz",
     {"vision_bundle.mjs": "mediapipe/vision_bundle.mjs",
      "wasm/vision_wasm_internal.js": "mediapipe/wasm/vision_wasm_internal.js",
      "wasm/vision_wasm_internal.wasm": "mediapipe/wasm/vision_wasm_internal.wasm",
      "wasm/vision_wasm_nosimd_internal.js": "mediapipe/wasm/vision_wasm_nosimd_internal.js",
      "wasm/vision_wasm_nosimd_internal.wasm": "mediapipe/wasm/vision_wasm_nosimd_internal.wasm"}),
]


def vendor():
    """Self-host Three.js and MediaPipe so the app needs no CDN at runtime."""
    for url, members in VENDOR:
        if all(os.path.isfile(os.path.join(VENDOR_DIR, *d.split("/"))) for d in members.values()):
            continue
        print("downloading", url)
        req = urllib.request.Request(url, headers={"User-Agent": "trotline-setup"})
        blob = urllib.request.urlopen(req, timeout=120).read()
        with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tf:
            for src, dst in members.items():
                out = os.path.join(VENDOR_DIR, *dst.split("/"))
                os.makedirs(os.path.dirname(out), exist_ok=True)
                with open(out, "wb") as fh:
                    fh.write(tf.extractfile("package/" + src).read())


def main():
    lenient = "--lenient" in sys.argv
    for f in FILES:
        get(RAW + f, os.path.join(MODEL_DIR, *f.split("/")), 1)
    scene = os.path.join(MODEL_DIR, "scene.xml")
    if not os.path.isfile(scene):
        with open(scene, "w") as fh:
            fh.write(SCENE)
    vendor()
    try:
        get(HAND_URL, HAND_DEST, 1000)
    except Exception as exc:  # network-restricted CI sandboxes
        print("WARNING: hand_landmarker.task not downloaded:", exc)
        if not lenient:
            return 1
    print("assets ready")
    return 0


if __name__ == "__main__":
    sys.exit(main())
