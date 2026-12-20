import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  CASINO_FLOOR_WAYPOINTS,
  casinoFloorGame,
  type CasinoFloorGameId,
} from "../../../shared/casino-games.ts";

export type FloorLocation =
  | { readonly type: "hall"; readonly waypoint: 0 | 1 | 2 }
  | { readonly type: "game"; readonly gameId: CasinoFloorGameId; readonly fromWaypoint: 0 | 1 | 2 };
export type FloorNavigationAction = {
  readonly id: string;
  readonly label: string;
  readonly direction: readonly [number, number];
  readonly position: readonly [number, number];
};
export type FloorSignBounds = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

type Pose = { position: THREE.Vector3; lookAt: THREE.Vector3 };
type ActionMesh = {
  id: string;
  root: THREE.Group;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
};

const ASSET_BASE = import.meta.env.BASE_URL;
const GOLD = new THREE.Color(0xb78c43);
const GOLD_HOVER = new THREE.Color(0xf1cd7a);

function poseFor(view: FloorLocation): Pose {
  if (view.type === "hall") {
    const waypoint = CASINO_FLOOR_WAYPOINTS[view.waypoint];
    return {
      position: new THREE.Vector3(...waypoint.position),
      lookAt: new THREE.Vector3(...waypoint.lookAt),
    };
  }
  const sign = casinoFloorGame(view.gameId).placement.sign;
  const center = new THREE.Vector3(...sign.center);
  const normal = new THREE.Vector3(...sign.normal);
  return { position: center.clone().addScaledVector(normal, 3.2), lookAt: center };
}

function disposeModel(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      materials.add(material);
  });
  materials.forEach((material) => {
    for (const value of Object.values(material))
      if (value instanceof THREE.Texture) textures.add(value);
    material.dispose();
  });
  geometries.forEach((geometry) => geometry.dispose());
  textures.forEach((texture) => {
    const data = texture.source.data;
    texture.dispose();
    if (typeof ImageBitmap !== "undefined" && data instanceof ImageBitmap) data.close();
  });
}

function arrowGeometry(direction: THREE.Vector2) {
  const dir = direction.clone().normalize();
  const side = new THREE.Vector2(-dir.y, dir.x);
  const point = (distance: number, width: number) =>
    new THREE.Vector2(dir.x * distance + side.x * width, dir.y * distance + side.y * width);
  const vertices = [
    point(0.61, 0),
    point(0.2, 0.32),
    point(0.2, 0.14),
    point(-0.48, 0.14),
    point(-0.48, -0.14),
    point(0.2, -0.14),
    point(0.2, -0.32),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      vertices.flatMap((vertex) => [vertex.x, 0, vertex.y]),
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
  geometry.computeVertexNormals();
  return geometry;
}

function labelTexture(label: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 160;
  const context = canvas.getContext("2d")!;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgba(8,7,5,.84)";
  context.beginPath();
  context.roundRect(18, 22, canvas.width - 36, canvas.height - 44, 24);
  context.fill();
  context.strokeStyle = "#d0a34e";
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = "#f4d487";
  context.font = "600 46px Georgia, serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(label, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 70);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class CasinoFloorScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 1, 0.08, 48);
  private readonly renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly resizeObserver: ResizeObserver;
  private readonly actionMeshes: ActionMesh[] = [];
  private readonly movementFrames = new Set<number>();
  private movementResolve?: () => void;
  private readonly onPointerMove = (event: PointerEvent) => this.handlePointerMove(event);
  private readonly onPointerDown = (event: PointerEvent) => this.handlePointerDown(event);
  private loadedRoot: THREE.Object3D | undefined;
  private currentView: FloorLocation = { type: "hall", waypoint: 0 };
  private locked = true;
  private moving = false;
  private disposed = false;
  private hoveredId?: string;
  private width = 1;
  private height = 1;

  constructor(
    private readonly host: HTMLElement,
    private readonly onAction: (actionId: string) => void,
    private readonly onMoveChange: (moving: boolean) => void,
    private readonly onViewportChange: () => void,
  ) {
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.domElement.setAttribute("aria-label", "カジノ共用フロアの3D視点");
    this.renderer.domElement.addEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x201b13);
    this.scene.add(new THREE.HemisphereLight(0xffe4bb, 0x342719, 0.9));
    const key = new THREE.DirectionalLight(0xffe0b0, 1.15);
    key.position.set(-4, 7, 7);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(6, 5, -7);
    this.scene.add(fill);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
    this.resize();
  }

  async load() {
    const { scene: root } = await new GLTFLoader().loadAsync(
      ASSET_BASE + "casino/shared-floor.glb",
    );
    if (this.disposed) {
      disposeModel(root);
      return;
    }
    this.loadedRoot = root;
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = false;
      object.receiveShadow = false;
      object.frustumCulled = true;
    });
    this.scene.add(root);
    this.draw();
  }

  setLocation(location: FloorLocation) {
    this.currentView = location;
  }
  getLocation() {
    return this.currentView;
  }
  get isMoving() {
    return this.moving;
  }

  setNavigationActions(actions: readonly FloorNavigationAction[]) {
    this.clearActions();
    for (const action of actions) {
      const root = new THREE.Group();
      root.position.set(action.position[0], 0.035, action.position[1]);
      const material = new THREE.MeshStandardMaterial({
        color: GOLD,
        metalness: 0.65,
        roughness: 0.28,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(arrowGeometry(new THREE.Vector2(...action.direction)), material);
      mesh.userData.actionId = action.id;
      root.add(mesh);
      const texture = labelTexture(action.label);
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(1.7, 0.32),
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      label.userData.actionId = action.id;
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, 0.009, 0.43);
      root.add(label);
      this.scene.add(root);
      this.actionMeshes.push({ id: action.id, root, mesh, material });
    }
    this.draw();
  }

  setLocked(locked: boolean) {
    this.locked = locked;
    this.actionMeshes.forEach(({ root }) => {
      root.visible = !locked;
    });
    if (locked) this.setHovered(undefined);
    this.draw();
  }

  setHovered(id?: string) {
    if (this.hoveredId === id) return;
    this.hoveredId = id;
    this.renderer.domElement.style.cursor = id ? "pointer" : "default";
    for (const action of this.actionMeshes)
      action.material.color.copy(action.id === id ? GOLD_HOVER : GOLD);
    this.draw();
  }

  async moveTo(location: FloorLocation, duration = 900, fromInterior = false) {
    if (this.disposed) return;
    this.currentView = location;
    const target = poseFor(location);
    const destinationPosition = target.position.clone();
    const destinationTarget = target.lookAt.clone();
    if (!this.moving && this.camera.position.lengthSq() < 0.01) {
      this.camera.position.copy(destinationPosition);
      this.camera.lookAt(destinationTarget);
    }
    if (fromInterior) {
      const forward = destinationTarget.clone().sub(destinationPosition).normalize();
      this.camera.position.copy(destinationPosition).addScaledVector(forward, 1.25);
      this.camera.lookAt(destinationTarget.clone().addScaledVector(forward, 0.8));
    }
    const startPosition = this.camera.position.clone();
    const startTarget = new THREE.Vector3();
    this.camera.getWorldDirection(startTarget).add(this.camera.position);
    this.moving = true;
    this.locked = true;
    this.onMoveChange(true);
    this.setLocked(true);
    const start = performance.now();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const durationMs = reducedMotion ? 1 : duration;
    await new Promise<void>((resolve) => {
      this.movementResolve = resolve;
      const tick = (now: number) => {
        if (this.disposed) {
          this.movementResolve = undefined;
          resolve();
          return;
        }
        const t = Math.min(1, (now - start) / durationMs);
        const eased = t * t * (3 - 2 * t);
        this.camera.position.lerpVectors(startPosition, destinationPosition, eased);
        const lookAt = startTarget.clone().lerp(destinationTarget, eased);
        this.camera.lookAt(lookAt);
        this.draw();
        if (t < 1) {
          const frame = requestAnimationFrame((next) => {
            this.movementFrames.delete(frame);
            tick(next);
          });
          this.movementFrames.add(frame);
        } else {
          this.movementResolve = undefined;
          resolve();
        }
      };
      tick(start);
    });
    if (this.disposed) return;
    this.moving = false;
    this.onMoveChange(false);
    this.setLocked(false);
  }

  projectSign(gameId: CasinoFloorGameId): FloorSignBounds | undefined {
    if (
      this.currentView.type !== "game" ||
      this.currentView.gameId !== gameId ||
      this.moving ||
      this.width <= 1 ||
      this.height <= 1
    )
      return undefined;
    const { center, width, height } = casinoFloorGame(gameId).placement.sign;
    const [x, y, z] = center;
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    const corners = [
      new THREE.Vector3(x, y + halfHeight, z - halfWidth),
      new THREE.Vector3(x, y + halfHeight, z + halfWidth),
      new THREE.Vector3(x, y - halfHeight, z - halfWidth),
      new THREE.Vector3(x, y - halfHeight, z + halfWidth),
    ];
    const projected = corners.map((corner) => corner.project(this.camera));
    if (projected.every((point) => point.z > 1)) return undefined;
    const xs = projected.map((point) => (point.x * 0.5 + 0.5) * this.width);
    const ys = projected.map((point) => (-point.y * 0.5 + 0.5) * this.height);
    const left = Math.max(0, Math.min(...xs));
    const top = Math.max(0, Math.min(...ys));
    const right = Math.min(this.width, Math.max(...xs));
    const bottom = Math.min(this.height, Math.max(...ys));
    if (right - left < 80 || bottom - top < 70) return undefined;
    return { left, top, width: right - left, height: bottom - top };
  }

  draw() {
    if (this.disposed || !this.width || !this.height) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.movementFrames.forEach((frame) => cancelAnimationFrame(frame));
    this.movementFrames.clear();
    this.movementResolve?.();
    this.movementResolve = undefined;
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.clearActions();
    if (this.loadedRoot) {
      this.scene.remove(this.loadedRoot);
      disposeModel(this.loadedRoot);
      this.loadedRoot = undefined;
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private clearActions() {
    for (const action of this.actionMeshes) {
      this.scene.remove(action.root);
      action.mesh.geometry.dispose();
      action.material.dispose();
      const label = action.root.children.find((child) => child !== action.mesh);
      if (label instanceof THREE.Mesh) {
        label.geometry.dispose();
        const material = label.material as THREE.MeshBasicMaterial;
        material.map?.dispose();
        material.dispose();
      }
    }
    this.actionMeshes.length = 0;
    this.hoveredId = undefined;
  }

  private resize() {
    if (this.disposed) return;
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.fov = THREE.MathUtils.radToDeg(
      2 *
        Math.atan(
          Math.tan(THREE.MathUtils.degToRad(58 / 2)) * Math.max(1, 1.25 / this.camera.aspect),
        ),
    );
    this.camera.updateProjectionMatrix();
    this.draw();
    this.onViewportChange();
  }

  private raycastAction(event: PointerEvent) {
    if (this.locked || this.moving || this.actionMeshes.length === 0) return undefined;
    const bounds = this.renderer.domElement.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return undefined;
    this.pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visibleMeshes = this.actionMeshes
      .filter((action) => action.root.visible)
      .flatMap(({ root }) =>
        root.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh),
      );
    return this.raycaster.intersectObjects(visibleMeshes, false)[0]?.object.userData.actionId as
      | string
      | undefined;
  }

  private handlePointerMove(event: PointerEvent) {
    this.setHovered(this.raycastAction(event));
  }

  private handlePointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const action = this.raycastAction(event);
    if (action) this.onAction(action);
  }
}
