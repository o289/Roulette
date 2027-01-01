import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * 卓の周りの部屋のモデルを読み込む。
 * 明かりと影は頂点の色に焼き込んであるので、卓と同じ色調の変換をかけずに描く。
 */
export async function loadRoomModel(url: string): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().loadAsync(url);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of [object.material].flat()) material.toneMapped = false;
  });
  return scene;
}
