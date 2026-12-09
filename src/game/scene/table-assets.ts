import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TRAY_SURFACE_Y, traySlotAnchors } from './table-model.ts';
import type { StackSpec, createChipVisualFactory } from './chip-scene.ts';
import { disposeMeshes } from '../wheel/roulette-model.ts';

export async function loadCasinoTable(): Promise<THREE.Group> {
  const gltf = await new GLTFLoader().loadAsync('/table/casino-table.glb');
  gltf.scene.traverse((object) => { if ((object as THREE.Mesh).isMesh) { object.castShadow = true; object.receiveShadow = true; } });
  return gltf.scene;
}

export async function loadDealerTray() {
  const { scene } = await new GLTFLoader().loadAsync('/table/dealer-tray.glb');
  scene.traverse((object) => { if ((object as THREE.Mesh).isMesh) object.receiveShadow = true; });
  return scene;
}

export async function loadPlayerTrayDividers() {
  const { scene } = await new GLTFLoader().loadAsync('/table/player-tray-dividers.glb');
  scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  return scene;
}

export function disposeObjectTree(root: THREE.Object3D) {
  disposeMeshes(root);
}

function trayChipStacks(kind: 'dealer' | 'player'): StackSpec[] {
  return traySlotAnchors(kind).map((slot) => ({
    x: slot.x,
    z: slot.z,
    chips: Array.from(
      { length: kind === 'dealer' ? 3 : 2 },
      (_, i) => ({ id: `${kind}-${slot.owner}-${i}`, owner: slot.owner, location: `${kind}-slot-${slot.index}` }),
    ),
  }));
}
export function createTrayChipLayout(factory: ReturnType<typeof createChipVisualFactory>) {
  const group = factory.createLayout([...trayChipStacks('dealer'), ...trayChipStacks('player')]);
  group.position.y = TRAY_SURFACE_Y;
  return group;
}
