import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import {
  splenderPixelRatio,
  updateInstancedVisibility,
} from "../../src/game/splender-roulette/room-visibility.ts";

test("室内InstancedMeshは可視instanceだけを描画し、卓全体では全件を復元する", () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const batch = new THREE.InstancedMesh(geometry, material, 3);
  const matrices = [-100, 0, 100].map((x) => new THREE.Matrix4().makeTranslation(x, 0, 0));
  matrices.forEach((matrix, index) => batch.setMatrixAt(index, matrix));
  const visible = [true, true, true];
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 20);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  const root = new THREE.Matrix4();

  assert.equal(updateInstancedVisibility(batch, matrices, visible, frustum, root, true), true);
  assert.equal(batch.count, 1);
  assert.deepEqual(visible, [false, true, false]);
  assert.equal(updateInstancedVisibility(batch, matrices, visible, frustum, root, true), false);

  assert.equal(updateInstancedVisibility(batch, matrices, visible, frustum, root, false), true);
  assert.equal(batch.count, 3);
  assert.deepEqual(visible, [true, true, true]);
  const restored = new THREE.Matrix4();
  batch.getMatrixAt(2, restored);
  assert.equal(restored.elements[12], 100);
  geometry.dispose();
  material.dispose();
  batch.dispose();
});

test("卓全体へ移動中だけDPRを1.5に制限し、native DPRと停止後の上限を守る", () => {
  assert.equal(splenderPixelRatio(2, true), 1.5);
  assert.equal(splenderPixelRatio(2, false), 2);
  assert.equal(splenderPixelRatio(1, true), 1);
  assert.equal(splenderPixelRatio(1.25, false), 1.25);
});
