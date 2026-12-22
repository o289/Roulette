import * as THREE from "three";

/** 卓の基本の照明(環境光、影を落とす主光、補助光)。本番の卓と、テーブルの個別デモが使う。 */
export function addTableLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xf0e5ce, 0x16100b, 1.05));
  const key = new THREE.DirectionalLight(0xffdfaa, 2.4);
  key.position.set(-2.6, 3.5, 1.8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  const fill = new THREE.DirectionalLight(0x9fae9e, 0.75);
  fill.position.set(2.5, 2.2, -2);
  scene.add(key, fill);
  return { key, fill };
}
