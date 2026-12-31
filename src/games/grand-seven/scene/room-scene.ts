import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * GRAND SEVEN の卓の周りの部屋(月夜の水盤の庭。`scripts/grand-seven-model/room.py` で作る)。
 * 明かりと影は頂点の色に焼き込んであるので、卓と同じ色調の変換をかけずに描く。
 */
export async function loadGrandSevenRoom(): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().loadAsync("/grand-seven/room.glb");
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of [object.material].flat()) material.toneMapped = false;
  });
  return scene;
}
