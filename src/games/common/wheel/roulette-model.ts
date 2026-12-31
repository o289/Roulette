import {
  DEFAULT_ROULETTE_VARIANT,
  JEWELRY_WHEEL_SCALE,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const assetBase = `${import.meta.env.BASE_URL}roulette/`;

export async function loadRouletteModel(variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT) {
  const wheelFile =
    variant === "jewelry"
      ? "roulette-wheel-jewelry.glb"
      : variant === "american"
        ? "roulette-wheel-american.glb"
        : "roulette-wheel.glb";
  const loader = new GLTFLoader();
  const [wheel, ball, hdr] = await Promise.allSettled([
    loader.loadAsync(`${assetBase}${wheelFile}`),
    loader.loadAsync(`${assetBase}roulette-ball.glb`),
    new HDRLoader().loadAsync(`${assetBase}salon.hdr`),
  ]);
  if (wheel.status === "fulfilled" && ball.status === "fulfilled" && hdr.status === "fulfilled") {
    const fixed = wheel.value.scene.getObjectByName("WheelFixed");
    const rotor = wheel.value.scene.getObjectByName("WheelRotor");
    const sphere = ball.value.scene.getObjectByName("RouletteBall");
    if (fixed && rotor && sphere) {
      if (variant === "jewelry") {
        fixed.scale.setScalar(JEWELRY_WHEEL_SCALE);
        rotor.scale.setScalar(JEWELRY_WHEEL_SCALE);
      }
      fixed.traverse(setWheelShadows);
      rotor.traverse(setWheelShadows);
      sphere.traverse(setWheelShadows);
      batchDraws(fixed);
      batchDraws(rotor);
      hdr.value.mapping = THREE.EquirectangularReflectionMapping;
      return { fixed, rotor, sphere, environment: hdr.value };
    }
  }
  if (wheel.status === "fulfilled") disposeMeshes(wheel.value.scene);
  if (ball.status === "fulfilled") disposeMeshes(ball.value.scene);
  if (hdr.status === "fulfilled") hdr.value.dispose();
  const failure = [wheel, ball, hdr].find((item) => item.status === "rejected");
  throw new Error("ルーレットの3Dモデルを読み込めませんでした。", { cause: failure?.reason });
}

function setWheelShadows(object: THREE.Object3D) {
  if (!(object instanceof THREE.Mesh)) return;
  object.receiveShadow = true;
  // 大きな構造部品とボールが動く接触影を作る。
  object.castShadow = /crown|track|bowl|turret|cone|Ivorine|arm/i.test(object.name);
}

function batchDraws(root: THREE.Object3D) {
  // 各バッチは元のピボット配下に置き、個別のマテリアルと影を保つ。
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  const batches = new Map<string, THREE.Mesh[]>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    const attributes = Object.keys(object.geometry.attributes).sort().join(",");
    const key = [
      object.material.uuid,
      object.castShadow,
      object.geometry.index !== null,
      attributes,
    ].join("/");
    const batch = batches.get(key);
    if (batch) batch.push(object);
    else batches.set(key, [object]);
  });

  const replaced = new Set<THREE.BufferGeometry>();
  for (const meshes of batches.values()) {
    if (meshes.length < 2) continue;
    const copies = meshes.map((mesh) =>
      mesh.geometry
        .clone()
        .applyMatrix4(new THREE.Matrix4().multiplyMatrices(toRoot, mesh.matrixWorld)),
    );
    const geometry = mergeGeometries(copies);
    for (const copy of copies) copy.dispose();
    if (!geometry) continue;

    const batch = new THREE.Mesh(geometry, meshes[0].material);
    batch.name = meshes[0].material instanceof THREE.Material ? meshes[0].material.name : "";
    batch.castShadow = meshes[0].castShadow;
    batch.receiveShadow = true;
    root.add(batch);
    for (const mesh of meshes) {
      replaced.add(mesh.geometry);
      mesh.removeFromParent();
    }
  }
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) replaced.delete(object.geometry);
  });
  for (const geometry of replaced) geometry.dispose();
}

export function disposeMeshes(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}
