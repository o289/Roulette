import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { entrancePose, type EntrancePhase } from "./entrance-motion.ts";

export type Placard = "create" | "join";
export type PlacardBounds = { left: number; top: number; width: number; height: number };
export type PlacardLayout = Record<Placard, PlacardBounds>;

const ASSET_BASE = import.meta.env.BASE_URL;
const PLACARD_NAMES = { create: "CreateRoom", join: "JoinRoom" } as const;
const FIELD_OF_VIEW = 47;

function releaseModels(models: THREE.Object3D[]) {
  const geometry = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  models.forEach((model) =>
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      geometry.add(object.geometry);
      const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
      meshMaterials.forEach((material) => materials.add(material));
    }),
  );
  materials.forEach((material) => {
    Object.values(material).forEach((value) => {
      if (value instanceof THREE.Texture) textures.add(value);
    });
    material.dispose();
  });
  textures.forEach((texture) => {
    texture.dispose();
    if (typeof ImageBitmap !== "undefined" && texture.source.data instanceof ImageBitmap)
      texture.source.data.close();
  });
  geometry.forEach((item) => item.dispose());
}

export class EntranceScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.055, 35);
  private readonly renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  private readonly pointerRay = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly models: THREE.Object3D[] = [];
  private doors: THREE.Object3D[] = [];
  private anchors: Record<Placard, [THREE.Object3D, THREE.Object3D]> | undefined;
  private environment: THREE.WebGLRenderTarget | undefined;
  private frame = 0;
  private disposed = false;
  private motionScale = 1;
  private phase: EntrancePhase = "door";

  constructor(
    private readonly viewport: HTMLDivElement,
    private readonly onPhase: (phase: EntrancePhase) => void,
    private readonly onLayout: (layout: PlacardLayout) => void,
  ) {
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.scene.background = new THREE.Color(0x15110f);
    this.scene.add(new THREE.HemisphereLight(0xffdfae, 0x2f2020, 1.5));
    const light = new THREE.DirectionalLight(0xffe0b9, 4.1);
    light.position.set(0, 4.4, 3);
    this.scene.add(light);
    this.applyPose(-1);
    this.viewport.appendChild(this.renderer.domElement);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(this.viewport);
  }

  async load() {
    const loader = new GLTFLoader();
    const resources = await Promise.allSettled([
      loader.loadAsync(ASSET_BASE + "entry/entrance.glb"),
      loader.loadAsync(ASSET_BASE + "entry/reception.glb"),
    ]);
    const models = resources.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.scene] : [],
    );
    if (this.disposed || models.length !== 2) {
      releaseModels(models);
      if (!this.disposed) throw new Error("Entrance models unavailable");
      return;
    }
    this.models.push(...models);
    const [entry, reception] = models;
    this.doors = ["DoorLeft", "DoorRight"].map((name) => this.requireObject(entry, name));
    const anchors = (name: string): [THREE.Object3D, THREE.Object3D] => [
      this.requireObject(reception, name + "TopLeft"),
      this.requireObject(reception, name + "BottomRight"),
    ];
    this.anchors = { create: anchors(PLACARD_NAMES.create), join: anchors(PLACARD_NAMES.join) };
    this.scene.add(entry, reception);

    try {
      const hdr = await new HDRLoader().loadAsync(ASSET_BASE + "roulette/salon.hdr");
      try {
        if (this.disposed) return;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        try {
          this.environment = pmrem.fromEquirectangular(hdr);
          this.scene.environment = this.environment.texture;
          this.scene.environmentIntensity = 0.65;
        } finally {
          pmrem.dispose();
        }
      } finally {
        hdr.dispose();
      }
    } catch {
      // モデル化した器具と直接光源で、反射マップがない場合もロビーを照らす。
    }
    if (this.disposed) return;
    this.renderer.compile(this.scene, this.camera);
    this.applyPose(-1);
    this.resize();
  }

  isDoorAt(clientX: number, clientY: number) {
    if (this.phase !== "door" || !this.doors.length) return false;
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    if (!width || !height) return false;
    const x = ((clientX - left) / width) * 2 - 1;
    const y = 1 - ((clientY - top) / height) * 2;
    this.pointerRay.setFromCamera(new THREE.Vector2(x, y), this.camera);
    return this.pointerRay.intersectObjects(this.doors, true).length !== 0;
  }

  enter() {
    if (this.disposed || this.phase !== "door" || !this.anchors) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const started = performance.now();
    let previous = started;
    let slowFrames = 0;
    const update = (now: number) => {
      if (this.disposed) return;
      this.applyPose(now - started, reduced);
      slowFrames = now - previous > 28 ? slowFrames + 1 : 0;
      previous = now;
      if (this.phase === "reception") {
        this.motionScale = 1;
        this.resize();
        return;
      }
      if (slowFrames >= 2 && this.motionScale === 1) {
        this.motionScale = 0.6;
        this.resize();
      } else {
        this.draw();
      }
      this.frame = requestAnimationFrame(update);
    };
    update(started);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    releaseModels(this.models);
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private requireObject(root: THREE.Object3D, name: string) {
    const object = root.getObjectByName(name);
    if (!object) throw new Error("Missing entrance asset node: " + name);
    return object;
  }

  private applyPose(elapsed: number, reduced = false) {
    const pose = entrancePose(elapsed, reduced);
    this.camera.position.set(0, pose.height, pose.depth);
    this.camera.lookAt(0, pose.lookHeight, pose.depth - 6);
    this.doors.forEach((door, index) => {
      door.rotation.y = (index === 0 ? 1 : -1) * pose.doorAngle;
    });
    const [entry, reception] = this.models;
    if (entry) entry.visible = pose.depth > -1.55;
    if (reception) reception.visible = pose.phase !== "door";
    if (this.phase !== pose.phase) {
      this.phase = pose.phase;
      this.onPhase(pose.phase);
    }
  }

  private resize = () => {
    if (this.disposed) return;
    const width = this.viewport.clientWidth || 1;
    const height = this.viewport.clientHeight || 1;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5) * this.motionScale;
    this.renderer.setDrawingBufferSize(width, height, pixelRatio);
    this.camera.aspect = width / height;
    this.camera.fov = THREE.MathUtils.radToDeg(
      2 *
        Math.atan(
          Math.tan(THREE.MathUtils.degToRad(FIELD_OF_VIEW / 2)) *
            Math.max(1, 1.32 / this.camera.aspect),
        ),
    );
    this.camera.updateProjectionMatrix();
    this.draw();
    if (this.phase === "reception" && this.anchors) this.reportPlacards();
  };

  private draw() {
    this.renderer.render(this.scene, this.camera);
  }

  private reportPlacards() {
    const anchors = this.anchors;
    if (!anchors) return;
    const width = this.viewport.clientWidth;
    const height = this.viewport.clientHeight;
    const project = (object: THREE.Object3D) => {
      const point = object.getWorldPosition(new THREE.Vector3()).project(this.camera);
      return { x: ((point.x + 1) * width) / 2, y: ((1 - point.y) * height) / 2 };
    };
    const bounds = ([upper, lower]: [THREE.Object3D, THREE.Object3D]) => {
      const start = project(upper);
      const end = project(lower);
      return { left: start.x, top: start.y, width: end.x - start.x, height: end.y - start.y };
    };
    this.onLayout({ create: bounds(anchors.create), join: bounds(anchors.join) });
  }
}
