import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadCardImage } from "./card-artwork.ts";
import { cardTexture } from "./card-visual.ts";
import { drawNobleFront, nobleBackUrl } from "./noble-artwork.ts";
import type { NobleFace } from "../../../shared/games/splender-roulette/noble-face.ts";

export async function loadNobleVisuals() {
  const [{ scene: template }, backside] = await Promise.all([
    new GLTFLoader().loadAsync("/splender-roulette/nobles/tile.glb"),
    loadCardImage(nobleBackUrl()),
  ]);
  const nativeMaterials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  template.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material])
      nativeMaterials.add(material);
  });
  const backTexture = cardTexture(backside);
  const backMaterial = new THREE.MeshBasicMaterial({ map: backTexture, toneMapped: false });

  return {
    async createTile(tile: NobleFace) {
      const texture = cardTexture(await drawNobleFront(tile));
      const frontMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
      const object = template.clone();
      object.userData.nobleId = tile.id;
      function paintedMaterial(material: THREE.Material) {
        if (material.name === "NobleFront") return frontMaterial;
        if (material.name === "NobleBack") return backMaterial;
        return material;
      }
      object.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        node.material = Array.isArray(node.material)
          ? node.material.map(paintedMaterial)
          : paintedMaterial(node.material);
      });
      return {
        object,
        dispose() {
          texture.dispose();
          frontMaterial.dispose();
        },
      };
    },
    dispose() {
      backTexture.dispose();
      backMaterial.dispose();
      geometries.forEach((geometry) => geometry.dispose());
      nativeMaterials.forEach((material) => material.dispose());
    },
  };
}

export type NobleVisuals = Awaited<ReturnType<typeof loadNobleVisuals>>;
