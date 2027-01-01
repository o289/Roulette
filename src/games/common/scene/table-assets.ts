import { CHIP_DENOMINATIONS } from "../../../../shared/games/common/state/chip-model.ts";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { TRAY_SURFACE_Y, traySlotAnchors } from "./table-model.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import type { createChipVisualFactory } from "./chip-scene.ts";
import { disposeMeshes } from "../wheel/roulette-model.ts";

export async function loadCasinoTable(): Promise<THREE.Group> {
  const gltf = await new GLTFLoader().loadAsync("/table/casino-table.glb");
  gltf.scene.traverse((object) => {
    if (object.name.startsWith("Player_Tray_")) object.visible = false;
    if ((object as THREE.Mesh).isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return gltf.scene;
}

export async function loadDealerTray() {
  const { scene } = await new GLTFLoader().loadAsync("/table/dealer-tray.glb");
  scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) object.receiveShadow = true;
  });
  return scene;
}

export function disposeObjectTree(root: THREE.Object3D) {
  disposeMeshes(root);
}

function dealerChipStacks(): StackSpec[] {
  return traySlotAnchors("dealer").map((slot) => ({
    x: slot.x,
    z: slot.z,
    chips: Array.from({ length: 3 }, (_, i) => ({
      id: `dealer-${slot.owner}-${i}`,
      owner: slot.owner,
      denomination: CHIP_DENOMINATIONS[slot.index],
      location: `dealer-slot-${slot.index}`,
    })),
  }));
}
export function createTrayChipLayout(factory: ReturnType<typeof createChipVisualFactory>) {
  const group = factory.createLayout(dealerChipStacks());
  group.position.y = TRAY_SURFACE_Y;
  return group;
}
