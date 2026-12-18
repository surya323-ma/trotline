// Webcam + MediaPipe HandLandmarker (self-hosted). Detection runs in the browser; no video leaves the device.
const CONN = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

export class HandTracker {
  constructor(video, canvas) { this.video = video; this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.lm = null; this.stream = null; this.model = null; this.lastTs = -1; this.lastVideoTime = -1; }
  get running() { return !!this.stream; }

  async load() {
    if (this.model) return;
    const { FilesetResolver, HandLandmarker } = await import("../vendor/mediapipe/vision_bundle.mjs");
    const fileset = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
    const make = (delegate) => HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "./models/hand_landmarker.task", delegate },
      runningMode: "VIDEO", numHands: 1, minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.5,
    });
    try { this.model = await make("GPU"); this.backend = "gpu"; }
    catch { this.model = await make("CPU"); this.backend = "cpu"; }
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera API unavailable (needs HTTPS or localhost)");
    await this.load();
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.canvas.width = this.video.videoWidth || 640; this.canvas.height = this.video.videoHeight || 480;
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.lm = null; this.video.srcObject = null;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Detect on the newest frame; returns landmarks or null. Call once per animation frame. */
  detect(nowMs) {
    if (!this.stream || this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return this.lm;
    this.lastVideoTime = this.video.currentTime;
    const ts = Math.max(nowMs, this.lastTs + 1); this.lastTs = ts;
    const r = this.model.detectForVideo(this.video, ts);
    this.lm = r.landmarks?.length ? r.landmarks[0] : null;
    return this.lm;
  }

  draw(res, skeleton, label) {
    const { ctx, canvas: c } = this, w = c.width, h = c.height;
    ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1);          // mirror so it behaves like a mirror
    if (this.video.readyState >= 2) ctx.drawImage(this.video, 0, 0, w, h);
    ctx.restore();
    if (!this.lm) return;
    const P = (p) => [(1 - p.x) * w, p.y * h];
    if (skeleton) {
      ctx.lineWidth = 3; ctx.strokeStyle = "#F2B800"; ctx.beginPath();
      for (const [a, b] of CONN) { const [ax, ay] = P(this.lm[a]), [bx, by] = P(this.lm[b]); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); }
      ctx.stroke(); ctx.fillStyle = "#fff";
      for (const p of this.lm) { const [x, y] = P(p); ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 6.3); ctx.fill(); }
    }
    if (label) {
      ctx.font = "600 22px 'IBM Plex Sans', sans-serif"; const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(21,32,43,.78)"; ctx.fillRect(8, 8, tw + 20, 36);
      ctx.fillStyle = "#F2B800"; ctx.fillText(label, 18, 34);
    }
  }
}
