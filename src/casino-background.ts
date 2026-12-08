import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type CasinoEnvironmentAreas = {
  root: THREE.Group;
  vip: THREE.Group;
  middle: THREE.Group;
  far: THREE.Group;
};

/** Loads only static background geometry; it has no game or physics dependencies. */
export async function loadCasinoEnvironment(): Promise<CasinoEnvironmentAreas> {
  const gltf = await new GLTFLoader().loadAsync('/casino/vip-casino.glb');
  const root = new THREE.Group(); root.name = 'VIP casino environment';
  const vip = new THREE.Group(); vip.name = 'VIP | near';
  const middle = new THREE.Group(); middle.name = 'ARCH | middle';
  const far = new THREE.Group(); far.name = 'CASINO | far';
  root.add(vip, middle, far);
  for (const object of [...gltf.scene.children]) {
    const name = object.name.toUpperCase();
    const area = name.startsWith('VIP') ? vip : name.startsWith('ARCH') ? middle : far;
    area.add(object);
  }
  root.userData.staticBackground = true;
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
    }
  });
  return { root, vip, middle, far };
}
