import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  CHIP_DENOMINATION_TEXT_COLORS,
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  CHIP_THICKNESS_M,
  chipColor,
  chipPose,
  type ChipDenomination,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import { createRetryingAsset } from "./chip-asset.ts";
import { createStudioEnvironment } from "./studio-environment.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";

const OWNER_KEYS = Object.keys(CHIP_OWNERS) as ChipOwner[];
const CHIP_ASSET_URL = "/chips/casino-chip.glb";
const loadChipAsset = createRetryingAsset(async () => {
  const gltf = await new GLTFLoader().loadAsync(CHIP_ASSET_URL);
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) for (const material of [mesh.material].flat()) keepChipColor(material);
  });
  return gltf.scene;
});

/** 描かれる色のうち、照明に左右されない地の色の割合。 */
const CHIP_FLAT_RATIO = 0.75;
const CHIP_GOLD_FLAT_RATIO = 0.97;
/** 側面の地の色の明るさ(面を1とする)。 */
const CHIP_SIDE_SHADE = 0.65;
/**
 * 卓の暖色の照明とトーンマッピングで色が濁ると、額面を見分けにくい。
 * 地の色を主にして、照明の陰影を少しだけ残す。
 */
function keepChipColor(material: THREE.Material) {
  material.toneMapped = false;
  // 金色は反射が強く、照明の分が白く飛びやすいので、地の色の割合を上げる。
  const ratio = material.name.includes("Champagne_Gold") ? CHIP_GOLD_FLAT_RATIO : CHIP_FLAT_RATIO;
  material.onBeforeCompile = (shader) => {
    // モデルの y 軸がチップの厚みの向き。側面は少し暗くして、積んだ時に1枚ずつ見えるようにする。
    shader.vertexShader = `varying float vChipFace;\n${shader.vertexShader}`.replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
vChipFace = abs(objectNormal.y);`,
    );
    shader.fragmentShader = `varying float vChipFace;\n${shader.fragmentShader}`.replace(
      "#include <opaque_fragment>",
      `vec3 chipColor = diffuseColor.rgb * mix(${CHIP_SIDE_SHADE.toFixed(2)}, 1.0, smoothstep(0.2, 1.0, vChipFace));
outgoingLight = mix(min(outgoingLight, vec3(1.0)), chipColor, ${ratio.toFixed(2)});
#include <opaque_fragment>`,
    );
  };
  // 割合が違う材質が、同じシェーダーを使い回さないようにする。
  material.customProgramCacheKey = () => `chip-${ratio}`;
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
    const sampleCounts = [3, 4, 3, 5, 4, 3, 5];
    CHIP_DENOMINATIONS.forEach((denomination, valueIndex) => {
      // 持ち主を混ぜて積み、色が金額だけで決まることを確認できるようにする。
      const chips = Array.from({ length: sampleCounts[valueIndex] }, (_, i) => ({
        id: `sample-${denomination}-${i}`,
        owner: OWNER_KEYS[(valueIndex + i) % OWNER_KEYS.length],
        denomination,
        location: `sample-${denomination}`,
      }));
      // 奥に4山、手前に3山を並べる。
      const row = valueIndex < 4 ? 1 : 0,
        column = row ? valueIndex : valueIndex - 4;
      this.addStack(chips, (column - (row ? 1.5 : 1)) * 0.054, -0.045 - row * 0.057);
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

type DrawPose = ReturnType<typeof chipPose> & { upright?: boolean };
type Primitive = {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
  name: string;
};
export type ChipLayoutFactory = Pick<
  ReturnType<typeof createChipVisualFactory>,
  "createStack" | "createLayout" | "replaceLayout" | "releaseLayout"
>;
export function createChipVisualFactory() {
  const groups = new Map<THREE.Group, readonly StackSpec[]>();
  const stackPoses = new WeakMap<StackSpec, DrawPose[]>();
  let environment: THREE.Texture | null = null;
  let environmentTarget: THREE.WebGLRenderTarget | null = null;
  let primitives: Primitive[] | null = null;
  const goldClones = new Map<THREE.Material, THREE.Material>();
  const denominationMaterials = new Map<ChipDenomination, THREE.MeshBasicMaterial>();
  // 中央の象牙色の円(直径20.2mm)に収まる大きさの、金額の板。
  const denominationGeometry = new THREE.PlaneGeometry(0.019, 0.019).rotateX(-Math.PI / 2);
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
    const transform = new THREE.Object3D();
    const stacks = specs.map((spec) => {
      const { chips, x, z, uprightY } = spec;
      let poses = stackPoses.get(spec);
      if (!poses) {
        poses = chips.map((chip, index) =>
          uprightY === undefined
            ? chipPose(chip, index, x, z)
            : {
                // 縦置きは円盤の面を奥行き方向に向け、z 方向に一枚ずつ並べる。
                x,
                y: uprightY,
                z: z + (index - (chips.length - 1) / 2) * CHIP_THICKNESS_M,
                yaw: 0,
                upright: true,
              },
        );
        stackPoses.set(spec, poses);
      }
      return { chips, poses, upright: uprightY !== undefined, baseY: spec.baseY ?? 0 };
    });
    const castsShadow = stacks.some((stack) => !stack.upright);
    for (const primitive of primitives) {
      const slices = stacks.map(({ chips, poses, upright, baseY }) => {
        const last = chips.length - 1;
        // トレイには縦向きコインの側面と、両端にあるコインの表面を表示する。
        const hideInteriorFaces =
          upright &&
          (primitive.name.startsWith("Chip_Face") || primitive.name.startsWith("Champagne_Gold"));
        return { chips, poses, baseY, last, hideInteriorFaces };
      });
      const total = slices.reduce(
        (sum, stack) =>
          sum + (stack.hideInteriorFaces ? Math.min(2, stack.chips.length) : stack.chips.length),
        0,
      );
      if (!total) continue;
      const mesh = new THREE.InstancedMesh(primitive.geometry, primitive.material, total);
      mesh.userData.sharedChipAsset = true;
      mesh.castShadow = castsShadow;
      mesh.receiveShadow = true;
      const matrix = new THREE.Matrix4();
      let index = 0;
      for (const { chips, poses, baseY, last, hideInteriorFaces } of slices) {
        for (let i = 0; i < chips.length; i++) {
          if (hideInteriorFaces && i > 0 && i < last) continue;
          const pose = poses[i];
          transform.position.set(pose.x, pose.y + baseY, pose.z);
          transform.rotation.set(pose.upright ? Math.PI / 2 : 0, pose.yaw, 0);
          transform.updateMatrix();
          matrix.multiplyMatrices(transform.matrix, primitive.matrix);
          mesh.setMatrixAt(index, matrix);
          // 本体と面は同じ色。GLB側は白なので、この色がそのまま地の色になる。
          if (primitive.name.startsWith("Chip_Clay") || primitive.name.startsWith("Chip_Face"))
            mesh.setColorAt(index, new THREE.Color(chipColor(chips[i].denomination)));
          index++;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      group.add(mesh);
    }

    const labels = new Map<ChipDenomination, DrawPose[]>();
    for (const { chips, poses, baseY } of stacks) {
      const top = chips.at(-1);
      if (top?.denomination === undefined) continue;
      const denominationPoses = labels.get(top.denomination) ?? [];
      const pose = poses[chips.length - 1];
      denominationPoses.push({ ...pose, y: pose.y + baseY });
      labels.set(top.denomination, denominationPoses);
    }
    for (const [value, poses] of labels) {
      let material = denominationMaterials.get(value);
      if (!material) {
        material = makeDenominationMaterial(value);
        denominationMaterials.set(value, material);
      }
      const mesh = new THREE.InstancedMesh(denominationGeometry, material, poses.length);
      mesh.userData.sharedChipAsset = true;
      mesh.userData.denomination = value;
      poses.forEach((pose, index) => {
        transform.position.set(
          pose.x,
          pose.y + (pose.upright ? 0 : 0.00164),
          pose.z + (pose.upright ? 0.00164 : 0),
        );
        transform.rotation.set(pose.upright ? Math.PI / 2 : 0, pose.yaw, 0);
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      group.add(mesh);
    }
  };
  const setRenderer = (renderer: THREE.WebGLRenderer) => {
    environmentTarget?.dispose();
    environmentTarget = createStudioEnvironment(renderer);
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
      let material = mat;
      if (mat.name.includes("Champagne_Gold")) {
        const existing = goldClones.get(mat);
        material = existing ?? mat.clone();
        // clone はシェーダーの設定を引き継がないので、掛け直す。
        if (!existing) keepChipColor(material);
        goldClones.set(mat, material);
      }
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
    getCoinPrimitive() {
      return primitives?.find((primitive) => primitive.name.startsWith("Chip_Clay"));
    },
    setRenderer,
    createLayout,
    replaceLayout: layout,
    releaseLayout: (group: THREE.Group) => {
      if (groups.delete(group)) clear(group);
      group.removeFromParent();
    },
    createStack: (chips: readonly ChipRecord[], x: number, z: number) =>
      createLayout([{ chips, x, z }]),
    replaceStack: (group: THREE.Group, chips: readonly ChipRecord[], x: number, z: number) =>
      layout(group, [{ chips, x, z }]),
    dispose: () => {
      disposed = true;
      groups.forEach((_specs, group) => clear(group));
      groups.clear();
      environmentTarget?.dispose();
      goldClones.forEach((material) => material.dispose());
      goldClones.clear();
      denominationGeometry.dispose();
      denominationMaterials.forEach((material) => {
        material.map?.dispose();
        material.dispose();
      });
      denominationMaterials.clear();
      primitives = null;
      environment = null;
    },
  };
}

// 象牙色の円はモデル側にあるので、ここでは金額の文字だけを描く。
function makeDenominationMaterial(value: ChipDenomination) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = CHIP_DENOMINATION_TEXT_COLORS[value];
  // 桁の多い1,000は、円に収まるように小さくする。
  ctx.font = `bold ${value < 1000 ? 80 : 60}px Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(value.toLocaleString("en-US"), 96, 100, 176);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    // 遠くで文字の線が薄くなっても消えないよう、切り捨ては低くする。
    alphaTest: 0.05,
    toneMapped: false,
  });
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
