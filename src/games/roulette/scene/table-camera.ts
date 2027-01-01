import { fovFor, type CameraPose } from "../../common/scene/camera-pose.ts";

/** 卓全体の視点(部屋の完成イメージの視点)。傾きは真上からの角度(度)、画角は 16:9 の画面の値。 */
const TABLE_VIEW = { tilt: 30, distance: 5.75, fov: 26.99, target: { x: 0, y: -0.05, z: 0.02 } };
/** 結果の視点は、少し高い近距離から、確定したポケットとボールを画面の中央に映す。 */
const RESULT_VIEW = { offset: { x: 0.38, y: 0.62, z: 0.92 }, fov: 38 };

export function tableViewPose(aspect: number): CameraPose {
  const { tilt, distance, fov, target } = TABLE_VIEW;
  const angle = (tilt * Math.PI) / 180;
  return {
    position: {
      x: target.x,
      y: target.y + distance * Math.cos(angle),
      z: target.z + distance * Math.sin(angle),
    },
    target,
    fov: fovFor(fov, aspect),
  };
}

export function resultViewPose(ball: CameraPose["target"]): CameraPose {
  const { offset, fov } = RESULT_VIEW;
  return {
    position: { x: ball.x + offset.x, y: ball.y + offset.y, z: ball.z + offset.z },
    target: { x: ball.x, y: ball.y, z: ball.z },
    fov,
  };
}
