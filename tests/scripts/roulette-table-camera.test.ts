import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { loadShapes, meshesOf, trianglesOf } from "../helpers/glb.ts";

const camera = () => import("../../src/games/roulette/scene/table-camera.ts");

/** 完成イメージの視点(Issue #233 の要件の値)。 */
const TILT = (30 * Math.PI) / 180;
const DISTANCE = 5.75;
const FOV = 26.99;
const TARGET = new THREE.Vector3(0, -0.05, 0.02);
const DESIGN_ASPECT = 16 / 9;

const near = (actual: number, expected: number, error: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= error, `${label} が ${actual}(期待値 ${expected})`);

test("卓全体の視点は、16:9で、真上から30度、距離5.75、縦の画角26.99度になる", async () => {
  const { tableViewPose } = await camera();
  const { position, target, fov } = tableViewPose(DESIGN_ASPECT);
  near(target.x, TARGET.x, 1e-6, "注視点の x");
  near(target.y, TARGET.y, 1e-6, "注視点の y");
  near(target.z, TARGET.z, 1e-6, "注視点の z");
  // 真上から手前(+z)へ30度傾けた位置。
  near(position.x, TARGET.x, 1e-6, "視点の x");
  near(position.y, TARGET.y + DISTANCE * Math.cos(TILT), 1e-6, "視点の y");
  near(position.z, TARGET.z + DISTANCE * Math.sin(TILT), 1e-6, "視点の z");
  near(fov, FOV, 0.005, "縦の画角");
});

/** 画面に出る卓の、全部の点(脚、ディーラーのトレイ、ホイールを含む)。 */
async function tablePoints() {
  const parts = [
    // プレイヤー側のトレイと、卓に付いたディーラーのトレイは、画面では隠す。
    { file: "../../public/table/casino-table.glb", hidden: /^(Player_Tray_|Dealer_Tray)/ },
    { file: "../../public/table/dealer-tray.glb" },
    // ホイールの置き場所は、画面(integrated-scene.ts)と同じ値。
    { file: "../../public/roulette/roulette-wheel.glb", at: [-0.89, 0.074, 0] as const },
  ];
  const points = await Promise.all(
    parts.map(async ({ file, hidden, at }) => {
      const scene = await loadShapes(file);
      if (hidden)
        scene.traverse((object) => {
          if (hidden.test(object.name)) object.visible = false;
        });
      if (at) scene.position.set(...at);
      scene.updateMatrixWorld(true);
      const shown = (object: THREE.Object3D | null): boolean =>
        !object || (object.visible && shown(object.parent));
      return meshesOf(scene).filter(shown).flatMap(trianglesOf).flat();
    }),
  );
  assert.ok(
    points.every((list) => list.length > 0),
    "卓の形がない",
  );
  return points.flat();
}

test("卓全体の視点は、1280×720・1920×1080・1024×768で、卓の全体が画面に入る", async () => {
  const { tableViewPose } = await camera();
  const points = await tablePoints();
  /** 画面の上の、卓が写る範囲(端が -1 と 1)。 */
  const frame = (width: number, height: number) => {
    const aspect = width / height;
    const pose = tableViewPose(aspect);
    // 近くと遠くの描画の限界は、卓の画面(integrated-scene.ts)と同じ値。
    const view = new THREE.PerspectiveCamera(pose.fov, aspect, 0.01, 30);
    view.position.set(pose.position.x, pose.position.y, pose.position.z);
    view.lookAt(pose.target.x, pose.target.y, pose.target.z);
    view.updateMatrixWorld();
    const box = new THREE.Box3().setFromPoints(points.map((p) => p.clone().project(view)));
    assert.ok(
      box.min.x >= -1 && box.max.x <= 1 && box.min.y >= -1 && box.max.y <= 1 && box.max.z < 1,
      `${width}×${height} で卓が画面の外に出る`,
    );
    return box;
  };
  const wide = frame(1280, 720);
  frame(1920, 1080);
  const tall = frame(1024, 768);
  // 16:9より縦長の画面は画角を広げるので、横は16:9と同じ大きさで写る。
  near(tall.min.x, wide.min.x, 1e-3, "1024×768 の卓の左端");
  near(tall.max.x, wide.max.x, 1e-3, "1024×768 の卓の右端");
});
