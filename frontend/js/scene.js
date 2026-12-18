import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// MuJoCo is z-up, Three is y-up. Everything robot-related lives in a group rotated -90deg about X.
const PART_STYLE = {
  trunk: { color: 0xe7e5dc, rough: 0.55, metal: 0.05 },
  hip: { color: 0xf2b800, rough: 0.5, metal: 0.1 },
  thigh: { color: 0x2c3a47, rough: 0.6, metal: 0.2 },
  thigh_mirror: { color: 0x2c3a47, rough: 0.6, metal: 0.2 },
  calf: { color: 0x6b7a88, rough: 0.5, metal: 0.3 },
};
const SKY = 0xcddde6;
export const toThree = (x, y, z) => new THREE.Vector3(x, z, -y);

export class Stage {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 9, 28);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.05, 80);
    this.camera.position.set(-1.9, 1.15, 1.9);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.2, 0);
    this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minDistance = 0.8; this.controls.maxDistance = 9; this.controls.enablePan = false;
    this.mode = "follow";

    this.scene.add(new THREE.HemisphereLight(0xeaf3f8, 0x8a8f86, 1.0));
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
    this.sun.position.set(3, 6, 2); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 18 });
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this._ground(); this._trail(); this._marker();
    this.mj = new THREE.Group(); this.mj.rotation.x = -Math.PI / 2; this.scene.add(this.mj);
    this.bodies = []; this.tp = []; this.tq = []; this.ready = false; this.pos = new THREE.Vector3(); this.yaw = 0;

    new ResizeObserver(() => this.resize()).observe(el); this.resize();
  }

  _ground() {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#dfe3e1"; g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#d3d9d8"; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    g.strokeStyle = "#9fb0b8"; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(60, 60); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  _trail() {
    this.trailN = 0; this.trailMax = 1500; this.trailLast = null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.trailMax * 3), 3));
    geo.setDrawRange(0, 0);
    this.trail = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x0e6b68 }));
    this.trail.frustumCulled = false; this.scene.add(this.trail);
  }
  setTrail(on) { this.trail.visible = on; }
  clearTrail() { this.trailN = 0; this.trailLast = null; this.trail.geometry.setDrawRange(0, 0); }

  _marker() {
    this.marker = new THREE.Group(); this.marker.visible = false;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 12, 64), new THREE.MeshBasicMaterial({ color: 0xf2b800 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.02;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.9, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf2b800, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    col.position.y = 0.45;
    this.marker.add(ring, col); this.scene.add(this.marker);
  }
  setMarker(target, r) {
    if (!target) { this.marker.visible = false; return; }
    this.marker.visible = true; this.marker.position.set(target[0], 0, -target[1]); this.marker.scale.set(r, 1, r);
  }

  async loadRobot(onProgress) {
    const meta = await (await fetch("/api/model")).json();
    const geos = await Promise.all(meta.meshes.map(async (m, i) => {
      const buf = await (await fetch(`/api/model/mesh/${m.id}`)).arrayBuffer();
      const nv = new DataView(buf).getUint32(0, true), nf = new DataView(buf).getUint32(4, true);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(buf, 8, nv * 3), 3));
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, 8 + nv * 12, nf * 3), 1));
      g.computeBoundingSphere(); onProgress?.((i + 1) / meta.meshes.length);
      return g;
    }));
    meta.bodies.forEach(() => { const b = new THREE.Group(); this.mj.add(b); this.bodies.push(b); this.tp.push(new THREE.Vector3()); this.tq.push(new THREE.Quaternion()); });
    const mats = {};
    for (const geom of meta.geoms) {
      const name = meta.meshes[geom.mesh].name, st = PART_STYLE[name] || PART_STYLE.calf;
      mats[name] ||= new THREE.MeshStandardMaterial({ color: st.color, roughness: st.rough, metalness: st.metal, flatShading: true });
      const mesh = new THREE.Mesh(geos[geom.mesh], mats[name]);
      mesh.castShadow = true; mesh.position.fromArray(geom.pos); mesh.quaternion.set(geom.quat[1], geom.quat[2], geom.quat[3], geom.quat[0]);
      this.bodies[geom.body].add(mesh);
    }
    this.ready = true; return meta;
  }

  /** Feed a server state message; poses are eased in tick(). */
  update(s) {
    if (!this.ready) return;
    for (let i = 0; i < this.bodies.length; i++) {
      this.tp[i].set(s.p[3 * i], s.p[3 * i + 1], s.p[3 * i + 2]);
      this.tq[i].set(s.q[4 * i + 1], s.q[4 * i + 2], s.q[4 * i + 3], s.q[4 * i]);
    }
    if (!this._snapped) { this.bodies.forEach((b, i) => { b.position.copy(this.tp[i]); b.quaternion.copy(this.tq[i]); }); this._snapped = true; this.controls.target.copy(toThree(s.base[0], s.base[1], 0.2)); }
    this.yaw = s.base[3];
    const [x, y] = s.base, l = this.trailLast;
    if (!l || Math.hypot(x - l[0], y - l[1]) > 0.08) {
      if (!l && this.trailN) this.clearTrail();
      if (l && Math.hypot(x - l[0], y - l[1]) > 1.5) this.clearTrail();   // teleport (reset)
      if (this.trailN < this.trailMax) {
        this.trail.geometry.attributes.position.setXYZ(this.trailN++, x, 0.012, -y);
        this.trail.geometry.attributes.position.needsUpdate = true; this.trail.geometry.setDrawRange(0, this.trailN);
      }
      this.trailLast = [x, y];
    }
  }
  resetView() { this._snapped = false; this.clearTrail(); }

  setMode(mode) {
    this.mode = mode;
    this.controls.enabled = mode === "follow" || mode === "free";
  }

  resize() {
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  tick(dt) {
    if (this.ready) {
      const k = 1 - Math.exp(-dt * 26);
      this.bodies.forEach((b, i) => { b.position.lerp(this.tp[i], k); b.quaternion.slerp(this.tq[i], k); });
      const t = this.bodies[0].position;
      this.pos.copy(toThree(t.x, t.y, t.z));
      this.ground.position.set(Math.round(this.pos.x), 0, Math.round(this.pos.z));
      this.sun.position.set(this.pos.x + 3, 6, this.pos.z + 2); this.sun.target.position.copy(this.pos);
      const want = new THREE.Vector3(this.pos.x, 0.2, this.pos.z), kc = 1 - Math.exp(-dt * 6);
      if (this.mode === "follow") {
        const d = want.clone().sub(this.controls.target).multiplyScalar(kc);
        this.controls.target.add(d); this.camera.position.add(d);
      } else if (this.mode === "chase") {
        const back = new THREE.Vector3(-Math.cos(this.yaw) * 1.7, 0.75, Math.sin(this.yaw) * 1.7);
        this.camera.position.lerp(want.clone().add(back), kc); this.controls.target.lerp(want, kc);
      } else if (this.mode === "top") {
        this.camera.position.lerp(new THREE.Vector3(want.x, 4.2, want.z + 0.01), kc); this.controls.target.lerp(want, kc);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
