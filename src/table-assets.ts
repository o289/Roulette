import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CHIP_OWNERS, type ChipOwner, type ChipRecord } from './chip-model.ts';
import { TABLE_ANCHORS, TRAY_SLOT_INSET, TRAY_SURFACE_Y, traySlotAnchors } from './table-model.ts';
import type { StackSpec, createChipVisualFactory } from './chip-scene.ts';
import { disposeMeshes } from './roulette-model.ts';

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

export function disposeObjectTree(root: THREE.Object3D) {
  disposeMeshes(root);
}

export function trayChipStacks(kind: 'dealer' | 'player', selection?: ReadonlyMap<ChipOwner, readonly ChipRecord[]>): StackSpec[] {
  return traySlotAnchors(kind).map((slot) => ({
    x: slot.x,
    z: slot.z,
    chips: selection?.get(slot.owner) ?? Array.from(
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

export function trayTargets() {
  const targets: THREE.Mesh[] = [];
  for (const kind of ['dealer', 'player'] as const) {
    const tray = TABLE_ANCHORS[kind === 'dealer' ? 'dealerTray' : 'playerTray'];
    for (const slot of traySlotAnchors(kind)) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry((tray.width - TRAY_SLOT_INSET * 2) / Object.keys(CHIP_OWNERS).length, tray.depth), new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }));
      plane.rotation.x = -Math.PI / 2; plane.position.set(slot.x, TRAY_SURFACE_Y, slot.z); plane.userData.owner = slot.owner; plane.userData.kind = kind; targets.push(plane);
    }
  }
  return targets;
}
