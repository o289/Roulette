import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { disposeObjectTree } from "../common/scene/table-assets.ts";
import { SPLENDER_TABLE_LAYOUT } from "./table-camera.ts";

export async function loadSplenderRoom() {
  const { scene: lounge } = await new GLTFLoader().loadAsync("/splender-roulette/room/lounge.glb");
  lounge.name = "SPLENDER ROULETTE lounge";
  lounge.position.y = -SPLENDER_TABLE_LAYOUT.outline.height;
  lounge.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.toneMapped = false;
  });

  const ambient = new THREE.HemisphereLight("#e9dec7", "#261a18", 0.86);
  const tableLight = new THREE.SpotLight("#ffe6c0", 33, 9, Math.PI * 0.31, 0.58, 2);
  tableLight.position.set(0, lounge.position.y + 3.68, 0.25);
  tableLight.target.position.set(0, -0.12, 0.03);
  tableLight.castShadow = true;
  tableLight.shadow.mapSize.set(1024, 1024);
  tableLight.shadow.camera.near = 0.55;
  tableLight.shadow.camera.far = 7;
  tableLight.shadow.bias = -0.00025;
  tableLight.shadow.normalBias = 0.012;

  const root = new THREE.Group();
  root.add(lounge, ambient, tableLight, tableLight.target);
  return {
    root,
    dispose() {
      tableLight.shadow.dispose();
      disposeObjectTree(lounge);
    },
  };
}
