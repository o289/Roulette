import * as THREE from "three";

export function splenderPixelRatio(nativeRatio: number, movingToTable: boolean) {
  return Math.min(nativeRatio || 1, movingToTable ? 1.5 : 2);
}

export function updateInstancedVisibility(
  batch: THREE.InstancedMesh,
  matrices: readonly THREE.Matrix4[],
  visible: boolean[],
  frustum: THREE.Frustum,
  rootMatrix: THREE.Matrix4,
  shouldCull: boolean,
  bounds = new THREE.Sphere(),
) {
  const sourceBounds =
    batch.geometry.boundingSphere ??
    (batch.geometry.computeBoundingSphere(), batch.geometry.boundingSphere!);
  let changed = false;
  for (let index = 0; index < matrices.length; index++) {
    const inView =
      !shouldCull ||
      (bounds.copy(sourceBounds).applyMatrix4(matrices[index]).applyMatrix4(rootMatrix),
      frustum.intersectsSphere(bounds));
    if (visible[index] === inView) continue;
    visible[index] = inView;
    changed = true;
  }
  if (changed) {
    let count = 0;
    for (let index = 0; index < matrices.length; index++) {
      if (visible[index]) batch.setMatrixAt(count++, matrices[index]);
    }
    batch.count = count;
    batch.instanceMatrix.needsUpdate = true;
  }
  return changed;
}
