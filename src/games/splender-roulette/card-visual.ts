import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  CARD_LEVELS,
  type CardFace,
  type CardLevel,
} from "../../../shared/games/splender-roulette/card-face.ts";
import { cardBackUrl, drawCardFront, loadCardImage } from "./card-artwork.ts";

export const CARD_WIDTH = 0.063;
export const CARD_LENGTH = 0.088;
export const CARD_THICKNESS = 0.00059;

export function cardTexture(image: HTMLImageElement | HTMLCanvasElement) {
  const texture = new THREE.Texture(image);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Card faces are optional. A face-down card only needs the level and its common back. */
export async function loadCardVisuals() {
  const [{ scene: template }, ...backs] = await Promise.all([
    new GLTFLoader().loadAsync("/splender-roulette/cards/card.glb"),
    ...CARD_LEVELS.map((level) => loadCardImage(cardBackUrl(level))),
  ]);
  const backside = new Map(
    CARD_LEVELS.map((level, index) => {
      const map = cardTexture(backs[index]);
      return [level, new THREE.MeshBasicMaterial({ map, toneMapped: false })];
    }),
  );
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();
  const sourceMeshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  template.updateMatrixWorld(true);
  template.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material])
      materials.add(material);
    if (node.material instanceof THREE.Material) sourceMeshes.push(node);
  });

  function cardWithMaterials(
    level: CardLevel,
    map: THREE.Texture | null,
  ): { object: THREE.Group; dispose: () => void } {
    const object = template.clone();
    const front = map && new THREE.MeshBasicMaterial({ map, toneMapped: false });
    const back = backside.get(level)!;
    function paintedMaterial(source: THREE.Material) {
      if (source.name === "CardFront" && front) return front;
      if (source.name === "CardBack") return back;
      return source;
    }
    object.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.material = Array.isArray(node.material)
        ? node.material.map(paintedMaterial)
        : paintedMaterial(node.material);
    });
    return {
      object,
      dispose: () => {
        front?.dispose();
        map?.dispose();
      },
    };
  }

  return {
    async face(card: CardFace) {
      return cardWithMaterials(card.level, cardTexture(await drawCardFront(card)));
    },
    back(level: CardLevel) {
      return cardWithMaterials(level, null);
    },
    deck(level: CardLevel, count: number) {
      const deck = new THREE.Group();
      const batches: THREE.InstancedMesh[] = [];
      const flip = new THREE.Matrix4().makeRotationX(Math.PI);
      const cardPitch = CARD_THICKNESS + 0.000035;
      for (const source of sourceMeshes) {
        const isEdge = source.material.name === "CardEdge";
        const isBack = source.material.name === "CardBack";
        const part = new THREE.InstancedMesh(
          source.geometry,
          isBack ? backside.get(level)! : source.material,
          isEdge ? count : 1,
        );
        for (let i = 0; i < part.count; i++) {
          // Only the two outside faces are visible; the edges of every sheet still render.
          const layer = isEdge ? i + 1 : isBack ? count : 1;
          const world = flip
            .clone()
            .setPosition(0, layer * cardPitch, 0)
            .multiply(source.matrixWorld);
          part.setMatrixAt(i, world);
        }
        part.computeBoundingSphere();
        deck.add(part);
        batches.push(part);
      }
      return { object: deck, dispose: () => batches.forEach((part) => part.dispose()) };
    },
    dispose() {
      for (const back of backside.values()) {
        back.map?.dispose();
        back.dispose();
      }
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}

export type CardVisuals = Awaited<ReturnType<typeof loadCardVisuals>>;
