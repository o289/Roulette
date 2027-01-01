export type CameraPose = {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  /** 縦の画角(度)。 */
  fov: number;
};

const DESIGN_ASPECT = 16 / 9;

/** 16:9 より縦に長い画面は、横に入る範囲を保つように画角を広げる。`designFov` は 16:9 の画面の縦の画角(度)。 */
export function fovFor(designFov: number, aspect: number) {
  if (aspect >= DESIGN_ASPECT) return designFov;
  const half = Math.tan((designFov * Math.PI) / 360) * (DESIGN_ASPECT / aspect);
  return (2 * Math.atan(half) * 180) / Math.PI;
}
