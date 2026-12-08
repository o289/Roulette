import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CHIP_OWNERS, chipPose, type ChipOwner, type ChipRecord } from "./chip-model.ts";

const OWNER_KEYS = Object.keys(CHIP_OWNERS) as ChipOwner[];
const CHIP_ASSET_URL = "/chips/casino-chip.glb";
let sharedChipAsset: Promise<THREE.Group | null> | null = null;

function loadChipAsset() {
  if (!sharedChipAsset) {
    sharedChipAsset = new Promise((resolve) =>
      new GLTFLoader().load(
        CHIP_ASSET_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        () => resolve(null),
      ),
    );
  }
  return sharedChipAsset;
}

export class ChipDemoScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private chipFactory = createChipVisualFactory();
  private sampleGroups: THREE.Group[] = [];
  private sharedStackGroup = this.chipFactory.createStack([], 0, 0.04);
  private frame = 0;
  private disposed = false;
  private observer = new ResizeObserver(() => this.resize());

  constructor(private host: HTMLElement) {
    this.scene.background = new THREE.Color("#070a08");
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
    this.camera.position.set(0.005, 0.235, 0.255);
    this.camera.lookAt(0, 0.012, -0.018);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.chipFactory.setRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.addLighting();
    this.addFelt();
    this.addSampleStacks();
    this.scene.add(this.sharedStackGroup);
    this.resize();
    this.observer.observe(host);
    this.frame = requestAnimationFrame(this.animate);
  }

  private addLighting() {
    this.scene.add(new THREE.HemisphereLight(0xf2ead9, 0x17251a, 1.45));
    const key = new THREE.SpotLight(0xffd08c, 3.2, 1.2, Math.PI / 3, 0.68, 1.5);
    key.position.set(-0.48, 1.1, 0.18);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0001;
    this.scene.add(key, key.target);
    const fill = new THREE.SpotLight(0xe5b36c, 1.1, 1.1, Math.PI / 2, 0.8, 1.8);
    fill.position.set(0.65, 0.8, -0.44);
    fill.target.position.set(0, 0, 0);
    this.scene.add(fill, fill.target);
    const edge = new THREE.PointLight(0xb76b31, 0.6, 0.8);
    edge.position.set(-0.4, 0.2, -0.4);
    this.scene.add(edge);
    const broad = new THREE.DirectionalLight(0xfff5e3, 1.6);
    broad.position.set(-0.3, 0.65, 0.25);
    broad.target.position.set(0, 0, 0);
    this.scene.add(broad, broad.target);
  }

  private addFelt() {
    const feltCanvas = makeFeltCanvas();
    const texture = new THREE.CanvasTexture(feltCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(3, 2);
    texture.anisotropy = 8;
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(0.54, 0.45),
      new THREE.MeshStandardMaterial({
        map: texture,
        color: 0xffffff,
        roughness: 0.99,
        metalness: 0,
      }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = 0;
    table.receiveShadow = true;
    this.scene.add(table);
    const railMaterial = new THREE.MeshStandardMaterial({
      color: 0x593119,
      roughness: 0.31,
      metalness: 0.12,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.025, 0.47), railMaterial);
    base.position.y = -0.014;
    base.castShadow = true;
    base.receiveShadow = true;
    this.scene.add(base);
    const gold = new THREE.MeshStandardMaterial({
      color: 0xb98537,
      metalness: 0.8,
      roughness: 0.3,
    });
    for (const z of [-0.232, 0.232]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.003, 0.003), gold);
      strip.position.set(0, 0.001, z);
      this.scene.add(strip);
    }
  }

  private addSampleStacks() {
    const sampleCounts = [3, 4, 3, 5, 4, 3];
    OWNER_KEYS.forEach((owner, ownerIndex) => {
      const count = sampleCounts[ownerIndex];
      const chips = Array.from({ length: count }, (_, i) => ({
        id: `sample-${owner}-${i}`,
        owner,
        location: `sample-${owner}`,
      }));
      const column = ownerIndex % 3,
        row = Math.floor(ownerIndex / 3);
      this.addStack(chips, (column - 1) * 0.071, -0.045 - row * 0.057);
    });
  }

  setSharedStack(chips: readonly ChipRecord[]) {
    this.chipFactory.replaceStack(this.sharedStackGroup, chips, 0, 0.04);
  }

  private addStack(chips: readonly ChipRecord[], x: number, z: number) {
    const group = this.chipFactory.createStack(chips, x, z);
    this.sampleGroups.push(group);
    this.scene.add(group);
  }

  captureImage() {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "roulette-chips.jpg";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      "image/jpeg",
      0.94,
    );
  }

  private animate = () => {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  };

  private resize() {
    const width = this.host.clientWidth || 1,
      height = this.host.clientHeight || 1;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.chipFactory.dispose();
  }
}

export type StackSpec = { chips: readonly ChipRecord[]; x: number; z: number };
type Primitive = {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
  name: string;
};
export function createChipVisualFactory() {
  const groups = new Map<THREE.Group, readonly StackSpec[]>();
  let environment: THREE.Texture | null = null;
  let environmentTarget: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let primitives: Primitive[] | null = null;
  const goldClones = new Map<THREE.Material, THREE.Material>();
  let disposed = false;
  const clear = (group: THREE.Group) => {
    group.children.forEach((child) => {
      const mesh = child as THREE.InstancedMesh & { dispose?: () => void };
      mesh.dispose?.();
    });
    group.clear();
  };
  const layout = (group: THREE.Group, specs: readonly StackSpec[]) => {
    groups.set(group, specs);
    clear(group);
    if (!primitives) return;
    primitives.forEach((primitive) => {
      const total = specs.reduce((sum, stack) => sum + stack.chips.length, 0);
      if (!total) return;
      const mesh = new THREE.InstancedMesh(primitive.geometry, primitive.material, total);
      mesh.userData.sharedChipAsset = true;
      mesh.castShadow = mesh.receiveShadow = true;
      const matrix = new THREE.Matrix4();
      let index = 0;
      specs.forEach((stack) =>
        stack.chips.forEach((chip, chipIndex) => {
          const pose = chipPose(chip, chipIndex, stack.x, stack.z);
          matrix
            .compose(
              new THREE.Vector3(pose.x, pose.y, pose.z),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(0, pose.yaw, 0)),
              new THREE.Vector3(1, 1, 1),
            )
            .multiply(primitive.matrix);
          mesh.setMatrixAt(index, matrix);
          if (primitive.name.startsWith("Chip_Clay"))
            mesh.setColorAt(index, new THREE.Color(CHIP_OWNERS[chip.owner].color));
          else if (primitive.name.startsWith("Chip_Face"))
            mesh.setColorAt(index, new THREE.Color(CHIP_OWNERS[chip.owner].face));
          index++;
        }),
      );
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      group.add(mesh);
    });
  };
  const setRenderer = (renderer: THREE.WebGLRenderer) => {
    environmentTarget?.dispose();
    pmrem?.dispose();
    pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    environmentTarget = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    pmrem = null;
    environment = environmentTarget.texture;
    primitives?.forEach((primitive) => applyEnvironment(primitive));
  };
  const applyEnvironment = (primitive: Primitive) => {
    if (!environment || !primitive.name.includes("Champagne_Gold")) return;
    const material = primitive.material as THREE.MeshStandardMaterial;
    material.envMap = environment;
    material.envMapIntensity = 0.85;
    material.needsUpdate = true;
  };
  const ready = loadChipAsset().then((root) => {
    if (disposed) return false;
    if (!root) {
      console.warn("[chips] asset unavailable:", CHIP_ASSET_URL);
      return false;
    }
    root.updateMatrixWorld(true);
    primitives = [];
    root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const material = mat.name.includes("Champagne_Gold")
        ? (goldClones.get(mat) ?? mat.clone())
        : mat;
      if (mat.name.includes("Champagne_Gold")) goldClones.set(mat, material);
      primitives!.push({
        geometry: mesh.geometry,
        material,
        matrix: mesh.matrixWorld.clone(),
        name: mat.name,
      });
      applyEnvironment(primitives![primitives!.length - 1]);
    });
    groups.forEach((specs, group) => layout(group, specs));
    return true;
  });
  const createLayout = (specs: readonly StackSpec[]) => {
    const group = new THREE.Group();
    layout(group, specs);
    return group;
  };
  return {
    ready,
    setRenderer,
    createLayout,
    replaceLayout: layout,
    createStack: (chips: readonly ChipRecord[], x: number, z: number) =>
      createLayout([{ chips, x, z }]),
    replaceStack: (group: THREE.Group, chips: readonly ChipRecord[], x: number, z: number) =>
      layout(group, [{ chips, x, z }]),
    dispose: () => {
      disposed = true;
      groups.forEach((_specs, group) => clear(group));
      groups.clear();
      environmentTarget?.dispose();
      pmrem?.dispose();
      goldClones.forEach((material) => material.dispose());
      goldClones.clear();
      primitives = null;
      environment = null;
    },
  };
}

function makeFeltCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!,
    image = ctx.createImageData(256, 256);
  let seed = 219831;
  for (let i = 0; i < 256 * 256; i++) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const shade = 37 + ((seed >>> 24) % 25),
      offset = i * 4;
    image.data[offset] = 5;
    image.data[offset + 1] = shade;
    image.data[offset + 2] = 20;
    image.data[offset + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  for (let i = 0; i < 700; i++) {
    const x = (i * 67) % 256,
      y = (i * 139) % 256;
    ctx.strokeStyle = i % 2 ? "rgba(133,172,132,.045)" : "rgba(0,4,2,.1)";
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 3, y + 8 + (i % 5));
    ctx.stroke();
  }
  return canvas;
}
