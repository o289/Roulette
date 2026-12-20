import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { disposeObjectTree } from "../scene/table-assets.ts";
import { SPLENDER_TABLE_LAYOUT } from "./table-camera.ts";
import { updateInstancedVisibility } from "./room-visibility.ts";

const ASSET_ROOT = "/splender-roulette";
const FLOOR = -SPLENDER_TABLE_LAYOUT.outline.height;
const WALL_X = 5.4;
const WALL_Z = 6.75;
const parts = [
  "wall-bay",
  "column",
  "balcony",
  "window",
  "door",
  "ceiling",
  "chandelier",
  "sconce",
  "frame",
  "plant",
  "cabinet",
  "floor",
] as const;
const surfaces = ["walnut", "panel", "stone", "carpet", "ornament"] as const;
const paintings = {
  count: "nobles/portraits/count.webp",
  duchess: "nobles/portraits/duchess.webp",
  princess: "nobles/portraits/princess.webp",
  monarch: "nobles/portraits/king.webp",
  palace: "cards/level-3/palace.webp",
  harbor: "cards/level-2/harbor.webp",
} as const;

type Part = (typeof parts)[number];
type LoadSpec = { key: string; path: string; model: boolean };
type Placement = { x: number; y: number; z: number; turn: number; wide: number };
type Art = keyof typeof paintings;
type LightPosition = { x: number; y: number; z: number };

export async function loadSplenderRoom() {
  const loader = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const loads: LoadSpec[] = [
    ...parts.map((key) => ({ key, path: `room/${key}.glb`, model: true })),
    ...surfaces.map((key) => ({ key, path: `room/${key}.webp`, model: false })),
    ...Object.entries(paintings).map(([key, path]) => ({ key, path, model: false })),
  ];
  const received = await Promise.allSettled(
    loads.map(async ({ key, path, model }) => ({
      key,
      value: model
        ? (await loader.loadAsync(`${ASSET_ROOT}/${path}`)).scene
        : await textures.loadAsync(`${ASSET_ROOT}/${path}`),
    })),
  );
  const result = new Map(
    received.flatMap((load) =>
      load.status === "fulfilled" ? [[load.value.key, load.value.value]] : [],
    ),
  );
  function disposeSources() {
    result.forEach((item) => {
      if (item instanceof THREE.Group) disposeObjectTree(item);
      else item.dispose();
    });
  }
  if (result.size !== loads.length) {
    disposeSources();
    throw new Error("専用室のアセットを読み込めませんでした");
  }

  const root = new THREE.Group();
  root.name = "SPLENDER ROULETTE room";
  const placements = new Map<Part, Placement[]>();
  const fixtureLights: LightPosition[] = [];
  const artPlanes: { art: Art; position: Placement }[] = [];
  const groups: THREE.InstancedMesh[] = [];
  const matricesByBatch = new Map<THREE.InstancedMesh, THREE.Matrix4[]>();
  const visibleByBatch = new Map<THREE.InstancedMesh, boolean[]>();

  function place(part: Part, x: number, y: number, z: number, turn = 0, wide = 1) {
    const position = { x, y: y + FLOOR, z, turn, wide };
    const instances = placements.get(part) ?? [];
    instances.push(position);
    placements.set(part, instances);
    return position;
  }

  function paint(art: Art, x: number, y: number, z: number, turn = 0, wide = 1) {
    artPlanes.push({ art, position: place("frame", x, y, z, turn, wide) });
  }

  function light(x: number, y: number, z: number) {
    fixtureLights.push({ x, y: y + FLOOR, z });
  }

  place("floor", 0, 0, 0);
  for (const sign of [-1, 1]) {
    const x = sign * WALL_X;
    const turn = (-sign * Math.PI) / 2;
    for (const z of [-5.4, -2.7, 0, 2.7, 5.4]) {
      place("wall-bay", x, 0, z, turn);
      place("balcony", x, 3.14, z, turn);
      place("window", x - sign * 0.18, 3.73, z, turn);
      place("column", x - sign * 0.23, 0, z + 1.35, turn);
      place("column", x - sign * 0.18, 3.56, z + 1.35, turn);
      place("sconce", x - sign * 0.39, 2.25, z + 0.91, turn);
      if (z === -5.4 || z === 0 || z === 2.7) light(x - sign * 0.85, 2.45, z + 0.91);
    }
    paint(sign < 0 ? "count" : "duchess", x - sign * 0.2, 1.95, -2.7, turn);
    paint(sign < 0 ? "palace" : "harbor", x - sign * 0.2, 1.94, 2.7, turn, 1.38);
    place("cabinet", x - sign * 0.8, 0, -1.88, turn);
    place("plant", x - sign * 0.79, 0, -5.75);
    place("plant", x - sign * 0.82, 0, 5.62, turn);
  }
  for (const x of [-4.05, -1.35, 1.35, 4.05]) {
    for (const side of [-1, 1]) {
      const z = side * WALL_Z;
      const turn = side < 0 ? 0 : Math.PI;
      place("wall-bay", x, 0, z, turn);
      place("balcony", x, 3.14, z, turn);
      place("window", x, 3.73, z - side * 0.18, turn);
    }
    place("column", x - 1.35, 0, -WALL_Z + 0.23);
    place("column", x - 1.35, 3.56, -WALL_Z + 0.17);
  }
  place("door", 0, 0, -WALL_Z + 0.15);
  place("door", 0, 0, WALL_Z - 0.15, Math.PI);
  paint("monarch", -2.41, 1.97, -WALL_Z + 0.23);
  paint("princess", 2.41, 1.97, -WALL_Z + 0.23);
  for (const x of [-3.46, -1.34, 1.34, 3.46]) {
    place("sconce", x, 2.35, -WALL_Z + 0.37);
    light(x, 2.46, -WALL_Z + 0.83);
  }
  for (const z of [-5.4, -2.7, 0, 2.7, 5.4]) place("ceiling", 0, 7.07, z);
  for (const z of [-4.6, -1.48, 1.72]) {
    place("chandelier", 0, 6.91, z);
    light(0, 4.46, z);
  }

  const surfaceNames: Record<string, (typeof surfaces)[number]> = {
    RoomWalnut: "walnut",
    RoomPanel: "panel",
    RoomStone: "stone",
    RoomCarpet: "carpet",
    RoomOrnament: "ornament",
  };
  for (const key of [...surfaces, ...Object.keys(paintings)]) {
    const image = result.get(key) as THREE.Texture;
    image.colorSpace = THREE.SRGBColorSpace;
    image.anisotropy = 8;
    if (key === "carpet" || key === "ornament") {
      image.wrapS = image.wrapT = THREE.RepeatWrapping;
      if (key === "carpet") image.repeat.set(5, 7);
      else image.repeat.set(2, 1);
    }
  }
  const resize = new THREE.Object3D();
  for (const [part, instances] of placements) {
    const model = result.get(part) as THREE.Group;
    model.updateMatrixWorld(true);
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue;
        const key = surfaceNames[material.name];
        if (key) {
          material.map = result.get(key) as THREE.Texture;
          if (key === "carpet") material.color.setRGB(0.65, 0.72, 0.7);
          else material.color.setRGB(1, 1, 1);
        }
        if (material.name === "RoomWindowGlass") {
          material.depthWrite = false;
          material.transparent = true;
          material.opacity = 0.68;
        }
        if (material.name.startsWith("RoomLeaf")) material.side = THREE.DoubleSide;
        material.needsUpdate = true;
      }
      const batch = new THREE.InstancedMesh(object.geometry, object.material, instances.length);
      batch.name = part + " " + object.name;
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const matrices: THREE.Matrix4[] = [];
      instances.forEach(({ x, y, z, turn, wide }, index) => {
        resize.position.set(x, y, z);
        resize.rotation.y = turn;
        resize.scale.set(wide, 1, 1);
        resize.updateMatrix();
        const matrix = resize.matrix.clone().multiply(object.matrixWorld);
        batch.setMatrixAt(index, matrix);
        matrices.push(matrix);
      });
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      batch.castShadow = part === "column" || part === "plant" || part === "cabinet";
      batch.receiveShadow = part !== "chandelier" && part !== "sconce";
      root.add(batch);
      groups.push(batch);
      matricesByBatch.set(batch, matrices);
      visibleByBatch.set(
        batch,
        matrices.map(() => true),
      );
    });
  }
  const paintingGeometry = new THREE.PlaneGeometry(0.845, 1.13);
  const paintingMaterials = artPlanes.map(({ art, position }) => {
    const material = new THREE.MeshStandardMaterial({
      map: result.get(art) as THREE.Texture,
      roughness: 0.82,
      emissiveMap: result.get(art) as THREE.Texture,
      emissive: "#ffffff",
      emissiveIntensity: 0.33,
    });
    const picture = new THREE.Mesh(paintingGeometry, material);
    picture.position.set(
      position.x + 0.103 * Math.sin(position.turn),
      position.y,
      position.z + 0.103 * Math.cos(position.turn),
    );
    picture.rotation.y = position.turn;
    picture.scale.x = position.wide;
    picture.receiveShadow = true;
    root.add(picture);
    return material;
  });
  root.add(new THREE.HemisphereLight("#e4ddc4", "#1a1513", 0.8));
  for (const { x, y, z } of fixtureLights) {
    const glow = new THREE.PointLight("#ffd08c", x === 0 ? 29 : 10, x === 0 ? 9 : 4, 2);
    glow.position.set(x, y, z);
    root.add(glow);
  }
  const lamp = new THREE.SpotLight("#ffd6a1", 115, 15, Math.PI / 3, 0.7, 2);
  lamp.position.set(0, 5.16, 1.6);
  lamp.target.position.set(0, -0.74, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.camera.near = 0.6;
  lamp.shadow.camera.far = 12;
  lamp.shadow.bias = -0.00025;
  lamp.shadow.normalBias = 0.018;
  root.add(lamp, lamp.target);

  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Sphere();
  let culling = false;
  function setCamera(camera: THREE.Camera, shouldCull: boolean) {
    if (!shouldCull && !culling) return false;
    camera.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    let changed = culling !== shouldCull;
    culling = shouldCull;
    for (const batch of groups) {
      const matrices = matricesByBatch.get(batch)!;
      if (
        updateInstancedVisibility(
          batch,
          matrices,
          visibleByBatch.get(batch)!,
          frustum,
          root.matrixWorld,
          shouldCull,
          bounds,
        )
      )
        changed = true;
    }
    return changed;
  }

  return {
    root,
    setCamera,
    dispose: () => {
      lamp.shadow.dispose();
      groups.forEach((mesh) => mesh.dispose());
      paintingGeometry.dispose();
      paintingMaterials.forEach((material) => material.dispose());
      disposeSources();
    },
  };
}
