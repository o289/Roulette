import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { disposeObjectTree } from "../common/scene/table-assets.ts";
import { applyFeltBoardPrint } from "../common/board/board-print.ts";
import { SPLENDER_TABLE_LAYOUT } from "./table-camera.ts";

const SIZE = 512;

function surfaceTexture(material: "wood" | "marble" | "felt") {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const paint = canvas.getContext("2d")!;
  const image = paint.createImageData(SIZE, SIZE);
  const data = image.data;
  let seed = 39461;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = seed / 4294967296 - 0.5;
      const waves = x / 95 - y / 61 + 0.32 * Math.sin(y / 14) + 0.27 * Math.sin((x + y) / 22);
      const veins =
        Math.max(0, 1 - Math.abs(Math.sin(waves)) * 20) * (12 + 14 * Math.cos(y / 70) ** 2);
      const fiber =
        Math.sin(y / 2.1 + Math.sin(x / 44) * 2.4) ** 2 * 11 +
        Math.cos(y / 16 + 1.8 * Math.cos(x / 110)) * 9 +
        grain * 8;
      const i = (y * SIZE + x) * 4;
      if (material === "wood") {
        data[i] = 60 + fiber * 1.45;
        data[i + 1] = 25 + fiber * 0.85;
        data[i + 2] = 15 + fiber * 0.5;
      } else if (material === "marble") {
        const shade = 11 + 4 * Math.sin((x - y) / 42) + 4 * grain + veins;
        data[i] = shade + 3;
        data[i + 1] = shade + 1;
        data[i + 2] = shade;
      } else {
        const threads = grain * 11 + ((x + y) % 3 === 0 ? 4 : 0);
        data[i] = 12 + threads;
        data[i + 1] = 53 + threads;
        data[i + 2] = 35 + threads;
      }
      data[i + 3] = 255;
    }
  }
  paint.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

export async function loadSplenderTableModel() {
  const model = (await new GLTFLoader().loadAsync("/splender-roulette/table.glb")).scene;
  const maps = {
    SplenderWalnut: surfaceTexture("wood"),
    SplenderMarble: surfaceTexture("marble"),
    SplenderFelt: surfaceTexture("felt"),
  };
  let ink: THREE.CanvasTexture | undefined;
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      const map = maps[material.name as keyof typeof maps];
      if (map && material instanceof THREE.MeshStandardMaterial) {
        material.color.set("#ffffff");
        material.map = map;
        if (material.name === "SplenderFelt")
          ink ??= applyFeltBoardPrint(material, SPLENDER_TABLE_LAYOUT.board, 0.026, "jewelry");
        if (material.name === "SplenderMarble") {
          material.roughness = 0.48;
          material.metalness = 0.04;
        }
        material.needsUpdate = true;
      }
    }
  });
  return {
    model,
    dispose: () => {
      ink?.dispose();
      disposeObjectTree(model);
    },
  };
}
