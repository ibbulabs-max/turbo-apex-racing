import * as THREE from "three";

export interface RaceHudState {
  speedKmh: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalCars: number;
  nitro: number; // 0..100
  lapTimeSec: number;
  finished: boolean;
}

export interface RaceInputState {
  throttle: number; // -1..1
  steer: number; // -1..1
  nitro: boolean;
  drift: boolean;
}

interface RivalCar {
  mesh: THREE.Group;
  angle: number;
  speed: number;
  laneOffset: number;
  lap: number;
}

const TRACK_RX = 78;
const TRACK_RZ = 52;
const TOTAL_LAPS = 3;

function trackPoint(angle: number, radialOffset = 0): THREE.Vector3 {
  const rx = TRACK_RX + radialOffset;
  const rz = TRACK_RZ + radialOffset;
  return new THREE.Vector3(Math.cos(angle) * rx, 0, Math.sin(angle) * rz);
}

export class TurboApexEngine {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private playerCar: THREE.Group;
  private rivals: RivalCar[] = [];
  private sparks: THREE.Points;
  private sparkPositions: Float32Array;

  private pos = new THREE.Vector3(TRACK_RX, 0, 0);
  private heading = -Math.PI / 2;
  private speed = 0;
  private nitro = 100;
  private lap = 1;
  private lastAngle = 0;
  private raceElapsed = 0;
  private finished = false;
  private rafId = 0;
  private lastTime = performance.now();
  public paused = false;

  public input: RaceInputState = { throttle: 0, steer: 0, nitro: false, drift: false };
  private onHud: (hud: RaceHudState) => void;
  private onEvent: (msg: string) => void;

  constructor(
    container: HTMLElement,
    onHud: (hud: RaceHudState) => void,
    onEvent: (msg: string) => void,
  ) {
    this.container = container;
    this.onHud = onHud;
    this.onEvent = onEvent;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#0f172a");
    this.scene.fog = new THREE.FogExp2("#0f172a", 0.0048);

    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      400,
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);

    const hemi = new THREE.HemisphereLight("#e0f2fe", "#0f172a", 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight("#ffffff", 1.5);
    sun.position.set(60, 90, 40);
    sun.castShadow = true;
    this.scene.add(sun);

    this.buildTrack();
    this.playerCar = this.buildCar("#007AFF", "#ffffff");
    this.scene.add(this.playerCar);

    // 3 AI Rivals
    const rivalColors = ["#ef4444", "#f59e0b", "#10b981"];
    rivalColors.forEach((col, i) => {
      const mesh = this.buildCar(col, "#e2e8f0");
      this.scene.add(mesh);
      this.rivals.push({
        mesh,
        angle: 0.08 + i * 0.07,
        speed: 0.36 + i * 0.025,
        laneOffset: (i - 1) * 4.5,
        lap: 1,
      });
    });

    // Drift spark particle system
    const sparkCount = 48;
    this.sparkPositions = new Float32Array(sparkCount * 3);
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparks = new THREE.Points(
      sparkGeo,
      new THREE.PointsMaterial({ color: "#facc15", size: 0.45, transparent: true, opacity: 0.9 }),
    );
    this.scene.add(this.sparks);

    window.addEventListener("resize", this.handleResize);
    this.loop();
  }

  private buildTrack() {
    // Infield grass
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(340, 340),
      new THREE.MeshStandardMaterial({ color: "#064e3b", roughness: 0.95 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Elliptical track ribbon
    const segments = 96;
    const roadWidth = 17;
    const vertices: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const inner = trackPoint(a, -roadWidth / 2);
      const outer = trackPoint(a, roadWidth / 2);
      vertices.push(inner.x, 0.02, inner.z, outer.x, 0.02, outer.z);
      if (i < segments) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();
    const road = new THREE.Mesh(
      roadGeo,
      new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.75, side: THREE.DoubleSide }),
    );
    road.receiveShadow = true;
    this.scene.add(road);

    // Start/Finish arch
    const arch = new THREE.Mesh(
      new THREE.BoxGeometry(roadWidth + 2, 0.9, 1.4),
      new THREE.MeshStandardMaterial({ color: "#007AFF", emissive: "#007AFF", emissiveIntensity: 0.5 }),
    );
    arch.position.set(TRACK_RX, 5.2, 0);
    arch.rotation.y = Math.PI / 2;
    this.scene.add(arch);

    // Curb pylons around circuit
    const pylonGeo = new THREE.BoxGeometry(1.1, 1.1, 2.2);
    const matA = new THREE.MeshStandardMaterial({ color: "#ef4444" });
    const matB = new THREE.MeshStandardMaterial({ color: "#ffffff" });
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const out = trackPoint(a, roadWidth / 2 + 1.2);
      const p = new THREE.Mesh(pylonGeo, i % 2 === 0 ? matA : matB);
      p.position.set(out.x, 0.55, out.z);
      p.lookAt(trackPoint(a + 0.05, roadWidth / 2 + 1.2));
      this.scene.add(p);
    }
  }

  private buildCar(primaryColor: string, accentColor: string): THREE.Group {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.65, 4.4),
      new THREE.MeshStandardMaterial({ color: primaryColor, roughness: 0.25, metalness: 0.6 }),
    );
    body.position.y = 0.55;
    body.castShadow = true;

    const cockpit = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.55, 1.9),
      new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.1, metalness: 0.9 }),
    );
    cockpit.position.set(0, 1.05, 0.1);

    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.15, 0.55),
      new THREE.MeshStandardMaterial({ color: accentColor }),
    );
    wing.position.set(0, 1.15, 1.95);

    const tail = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.14, 0.1),
      new THREE.MeshBasicMaterial({ color: "#ff2d55" }),
    );
    tail.position.set(0, 0.62, 2.22);

    grp.add(body, cockpit, wing, tail);
    return grp;
  }

  public restartRace() {
    this.pos.set(TRACK_RX, 0, 0);
    this.heading = 0;
    this.speed = 0;
    this.nitro = 100;
    this.lap = 1;
    this.lastAngle = 0;
    this.raceElapsed = 0;
    this.finished = false;
    this.rivals.forEach((r, i) => {
      r.angle = 0.08 + i * 0.07;
      r.lap = 1;
    });
  }

  private handleResize = () => {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private loop = () => {
    this.rafId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (!this.paused && !this.finished) {
      this.raceElapsed += dt;
      const usingNitro = this.input.nitro && this.nitro > 4;
      if (usingNitro) {
        this.nitro = Math.max(0, this.nitro - 28 * dt);
      } else {
        this.nitro = Math.min(100, this.nitro + 10 * dt);
      }

      const maxSpd = usingNitro ? 62 : 46;
      const accel = usingNitro ? 52 : 34;

      if (this.input.throttle !== 0) {
        this.speed += this.input.throttle * accel * dt;
      } else {
        this.speed *= Math.pow(0.25, dt);
      }
      this.speed = THREE.MathUtils.clamp(this.speed, -16, maxSpd);

      const steerRate = this.input.drift ? 2.85 : 2.1;
      if (Math.abs(this.speed) > 0.5) {
        this.heading += this.input.steer * steerRate * dt * (this.speed >= 0 ? 1 : -1);
      }

      this.pos.x -= Math.sin(this.heading) * this.speed * dt;
      this.pos.z -= Math.cos(this.heading) * this.speed * dt;

      // Soft track boundary keep-in
      const ang = Math.atan2(this.pos.z / TRACK_RZ, this.pos.x / TRACK_RX);
      const center = trackPoint(ang);
      const radialDist = Math.hypot(this.pos.x - center.x, this.pos.z - center.z);
      if (radialDist > 12.5) {
        const pull = (radialDist - 12.5) * 0.4;
        const dirToCenter = center.clone().sub(this.pos).normalize();
        this.pos.addScaledVector(dirToCenter, pull);
        this.speed *= 0.95;
      }

      // Lap crossing check
      const normAng = ang < 0 ? ang + Math.PI * 2 : ang;
      if (this.lastAngle > 5.0 && normAng < 1.2) {
        this.lap += 1;
        if (this.lap > TOTAL_LAPS) {
          this.finished = true;
          this.onEvent(`Race Complete in ${this.raceElapsed.toFixed(1)}s!`);
        } else {
          this.onEvent(`Lap ${this.lap} / ${TOTAL_LAPS}`);
        }
      }
      this.lastAngle = normAng;

      this.playerCar.position.copy(this.pos);
      this.playerCar.rotation.y = this.heading;

      // Drift sparks VFX
      const showSparks = (this.input.drift || Math.abs(this.input.steer) > 0.6) && Math.abs(this.speed) > 18;
      this.sparks.visible = showSparks;
      if (showSparks) {
        for (let i = 0; i < this.sparkPositions.length; i += 3) {
          this.sparkPositions[i] = this.pos.x + (Math.random() - 0.5) * 1.8;
          this.sparkPositions[i + 1] = 0.25 + Math.random() * 0.6;
          this.sparkPositions[i + 2] = this.pos.z + (Math.random() - 0.5) * 1.8;
        }
        this.sparks.geometry.attributes.position!.needsUpdate = true;
      }

      // Move AI Rivals cleanly along track
      for (const r of this.rivals) {
        r.angle -= r.speed * dt;
        if (r.angle < 0) {
          r.angle += Math.PI * 2;
          r.lap += 1;
        }
        const pt = trackPoint(r.angle, r.laneOffset);
        const ahead = trackPoint(r.angle - 0.05, r.laneOffset);
        r.mesh.position.copy(pt);
        r.mesh.lookAt(ahead);
      }

      const playerProg = (this.lap - 1) + (Math.PI * 2 - normAng) / (Math.PI * 2);
      let rank = 1;
      for (const r of this.rivals) {
        const rProg = (r.lap - 1) + (Math.PI * 2 - r.angle) / (Math.PI * 2);
        if (rProg > playerProg) rank += 1;
      }

      const camOffset = new THREE.Vector3(Math.sin(this.heading) * 9.5, 4.1, Math.cos(this.heading) * 9.5);
      this.camera.position.lerp(this.pos.clone().add(camOffset), 1 - Math.pow(0.001, dt));
      this.camera.lookAt(this.pos.x, this.pos.y + 1.1, this.pos.z);

      this.onHud({
        speedKmh: Math.round(Math.abs(this.speed) * 4.2),
        lap: Math.min(TOTAL_LAPS, this.lap),
        totalLaps: TOTAL_LAPS,
        position: rank,
        totalCars: this.rivals.length + 1,
        nitro: Math.round(this.nitro),
        lapTimeSec: this.raceElapsed,
        finished: this.finished,
      });
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
