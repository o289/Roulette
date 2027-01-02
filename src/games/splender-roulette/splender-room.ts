import * as THREE from "three";
import { loadRoomModel } from "../common/scene/room-model.ts";
import { disposeObjectTree } from "../common/scene/table-assets.ts";
import { SPLENDER_AREAS, type SplenderArea } from "./splender-area.ts";

export async function loadSplenderRoom(area: SplenderArea = "day") {
  const { label, file, lamp, sky } = SPLENDER_AREAS[area];
  const model = await loadRoomModel(file);
  model.name = `SPLENDER ROULETTE ${label}`;

  const ambient = new THREE.HemisphereLight(new THREE.Color().setRGB(...sky), "#261a18", 0.86);
  const lampColor = new THREE.Color().setRGB(...lamp);
  const tableLight = new THREE.SpotLight(lampColor, 33, 9, Math.PI * 0.31, 0.58, 2);
  tableLight.position.set(0, 2.88, 0.25);
  tableLight.target.position.set(0, -0.12, 0.03);
  tableLight.castShadow = true;
  tableLight.shadow.mapSize.set(1024, 1024);
  tableLight.shadow.camera.near = 0.55;
  tableLight.shadow.camera.far = 7;
  tableLight.shadow.bias = -0.00025;
  tableLight.shadow.normalBias = 0.012;

  const root = new THREE.Group();
  root.add(model, ambient, tableLight, tableLight.target);
  return {
    root,
    dispose() {
      tableLight.shadow.dispose();
      disposeObjectTree(model);
    },
  };
}
