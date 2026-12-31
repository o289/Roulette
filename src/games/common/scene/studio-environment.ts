import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** 映り込み用の環境を作る。作るために使った部屋は、ここで解放する。 */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new RoomEnvironment();
  const environment = pmrem.fromScene(studio, 0.04);
  // RoomEnvironment.dispose() は、中の InstancedMesh が持つ buffer を解放しない。
  studio.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  studio.dispose();
  pmrem.dispose();
  return environment;
}
