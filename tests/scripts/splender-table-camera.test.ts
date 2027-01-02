import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { JEWELRY_WHEEL_SCALE } from "../../shared/games/common/roulette.ts";
import { TABLE_ANCHORS } from "../../src/games/common/scene/table-model.ts";
import {
  SPLENDER_TABLE_LAYOUT,
  SplenderTableCamera,
  type SplenderView,
} from "../../src/games/splender-roulette/table-camera.ts";
import { loadShapes, meshesOf, trianglesOf } from "../helpers/glb.ts";

/** 完成イメージの視点(Issue #234 の要件の値)。 */
const TILT = (30 * Math.PI) / 180;
const DISTANCE = 8.8;
const FOV = 26.99;
const TARGET = new THREE.Vector3(0.1, -0.05, -0.12);
const DESIGN_ASPECT = 16 / 9;

const near = (actual: number, expected: number, error: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= error, `${label} が ${actual}(期待値 ${expected})`);

/** その視点に切り替え終わった時のカメラ。 */
function cameraAt(
  view: SplenderView | "result",
  aspect: number,
  { room = true, ball }: { room?: boolean; ball?: THREE.Vector3 } = {},
) {
  const controls = new SplenderTableCamera(room);
  controls.resize(aspect, 0);
  controls.setFocus(view, 0, 0, ball);
  controls.update(0);
  return controls.camera;
}

/** `position` から `target` を、`up` を上にして向いたカメラと、同じ向きか。 */
function assertFacing(
  camera: THREE.Camera,
  target: THREE.Vector3,
  up: readonly [number, number, number],
  label: string,
) {
  const expected = new THREE.PerspectiveCamera();
  expected.position.copy(camera.position);
  expected.up.set(...up);
  expected.lookAt(target);
  near(camera.quaternion.angleTo(expected.quaternion), 0, 1e-6, `${label}の向きの差`);
}

test("部屋のある卓全体の視点は、16:9で、真上から30度、距離8.8、縦の画角26.99度になる", () => {
  const camera = cameraAt("table", DESIGN_ASPECT);
  assert.ok(camera instanceof THREE.PerspectiveCamera);
  // 真上から手前(+z)へ30度傾けた位置。
  near(camera.position.x, TARGET.x, 1e-6, "視点の x");
  near(camera.position.y, TARGET.y + DISTANCE * Math.cos(TILT), 1e-6, "視点の y");
  near(camera.position.z, TARGET.z + DISTANCE * Math.sin(TILT), 1e-6, "視点の z");
  assertFacing(camera, TARGET, [0, 1, 0], "卓全体の視点");
  near(camera.fov, FOV, 0.005, "縦の画角");
});

/** 画面に出る卓の、全部の点(脚、ディーラーのトレイ、ホイールを含む)。 */
async function tablePoints() {
  const { dealerTray, wheel } = SPLENDER_TABLE_LAYOUT;
  const table = await loadShapes("../../public/splender-roulette/table.glb");
  const tray = await loadShapes("../../public/table/dealer-tray.glb");
  // 置き場所と大きさは、画面(table-scene.ts と roulette-model.ts)と同じ値。
  tray.position.set(
    dealerTray.x - TABLE_ANCHORS.dealerTray.x,
    0,
    dealerTray.z - TABLE_ANCHORS.dealerTray.z,
  );
  const wheelModel = await loadShapes("../../public/roulette/roulette-wheel-jewelry.glb");
  for (const name of ["WheelFixed", "WheelRotor"]) {
    const part = wheelModel.getObjectByName(name);
    assert.ok(part, `${name} がない`);
    part.scale.setScalar(JEWELRY_WHEEL_SCALE);
  }
  wheelModel.position.set(wheel.x, wheel.y, wheel.z);
  return [table, tray, wheelModel].flatMap((scene) => {
    scene.updateMatrixWorld(true);
    const points = meshesOf(scene).flatMap(trianglesOf).flat();
    assert.ok(points.length > 0, "卓の形がない");
    return points;
  });
}

/** 卓の全部の点が、画面に入る。 */
function assertTableFits(points: THREE.Vector3[], camera: THREE.Camera, label: string) {
  const box = new THREE.Box3().setFromPoints(points.map((p) => p.clone().project(camera)));
  assert.ok(
    box.min.x >= -1 && box.max.x <= 1 && box.min.y >= -1 && box.max.y <= 1 && box.max.z < 1,
    `${label} で卓が画面の外に出る`,
  );
}

test("部屋のある卓全体の視点は、1280×720・1920×1080・1024×768で、卓の全体が画面に入る", async () => {
  const points = await tablePoints();
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [1024, 768],
  ] as const)
    assertTableFits(points, cameraAt("table", width / height), `${width}×${height}`);
});

test("部屋のある卓全体の視点は、正方形に近い画面では画角を広げて、卓の全体を収める", async () => {
  const points = await tablePoints();
  for (const [width, height] of [
    [1024, 768],
    [1280, 1024],
    [1024, 1024],
  ] as const) {
    const camera = cameraAt("table", width / height);
    assert.ok(camera instanceof THREE.PerspectiveCamera);
    assert.ok(camera.fov > FOV, `${width}×${height} の縦の画角が ${camera.fov}`);
    assertTableFits(points, camera, `${width}×${height}`);
  }
});

test("SPLENDER のウィールの視点で、ウィール全体が画面に入る", async () => {
  const { wheel } = SPLENDER_TABLE_LAYOUT;
  const model = await loadShapes("../../public/roulette/roulette-wheel-jewelry.glb");
  for (const name of ["WheelFixed", "WheelRotor"])
    model.getObjectByName(name)!.scale.setScalar(JEWELRY_WHEEL_SCALE);
  model.position.set(wheel.x, wheel.y, wheel.z);
  model.updateMatrixWorld(true);
  const points = meshesOf(model).flatMap(trianglesOf).flat();
  assert.ok(points.length > 0, "ウィールの形がない");
  for (const room of [true, false])
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
      [1024, 768],
      [1024, 1024],
      [768, 1024],
    ] as const)
      assertTableFits(
        points,
        cameraAt("wheel", width / height, { room }),
        `ウィールの視点(${width}×${height}、部屋${room ? "あり" : "なし"})`,
      );
});

type Frame = {
  center: readonly [number, number, number];
  offset: readonly [number, number, number];
  up?: readonly [number, number, number];
  width: number;
  height: number;
};
const TOP = [0, 0, -1] as const;
/** ボールの位置の例(結果の視点は、ボールを向く)。 */
const BALL = new THREE.Vector3(-1.4, 0.104, 0.18);
/** 今の視点の値。この Issue(#234)で変えないもの。wheel の幅と高さだけは、#251 のウィールの大きさに合わせる。 */
const UNCHANGED: Record<Exclude<SplenderView, "table"> | "result", Frame> = {
  wheel: {
    center: [-1.67, 0.074, 0.1],
    offset: [0, 2, 0],
    up: TOP,
    width: 1.19944,
    height: 1.19944,
  },
  board: { center: [0, 0, 0.06], offset: [0, 2.25, 0], up: TOP, width: 1.69, height: 1.55 },
  market: { center: [1.785, 0, 0.313], offset: [0, 1.9, 0], up: TOP, width: 1.5, height: 0.98 },
  gems: { center: [1.7, 0.012, -0.51], offset: [0, 0.83, 0.53], width: 1.55, height: 0.34 },
  nobles: { center: [1.661, 0, -0.149], offset: [0, 1.3, 0], up: TOP, width: 1.48, height: 0.27 },
  splender: { center: [1.68, 0, 0.01], offset: [0, 1.9, 0], up: TOP, width: 1.75, height: 1.42 },
  result: {
    center: [BALL.x, BALL.y, BALL.z],
    offset: [0.38, 0.66, 0.92],
    width: 0.73,
    height: 0.68,
  },
};
/** 部屋のない卓の卓全体の視点。 */
const BARE_TABLE: Frame = {
  center: [0, -0.11, 0.03],
  offset: [0, 3.9, 3.05],
  width: 5.36,
  height: 2.08,
};

function assertPose(
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera,
  frame: Frame,
  aspect: number,
  label: string,
) {
  const center = new THREE.Vector3(...frame.center);
  const offset = new THREE.Vector3(...frame.offset);
  const position = center.clone().add(offset);
  for (const axis of ["x", "y", "z"] as const)
    near(camera.position[axis], position[axis], 1e-6, `${label}の ${axis}`);
  assertFacing(camera, center, frame.up ?? [0, 1, 0], label);
  const halfHeight = Math.max(frame.width / aspect, frame.height) / 2;
  if (camera instanceof THREE.PerspectiveCamera)
    near(
      camera.fov,
      THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight / offset.length())),
      1e-6,
      `${label}の画角`,
    );
  else {
    near(camera.top, halfHeight, 1e-6, `${label}の映る高さ`);
    near(camera.right, halfHeight * aspect, 1e-6, `${label}の映る幅`);
  }
}

test("部屋のある卓のほかの7つの視点と、部屋のない卓の卓全体の視点は、今の値のまま", () => {
  assert.equal(Object.keys(UNCHANGED).length, 7);
  for (const aspect of [DESIGN_ASPECT, 4 / 3]) {
    for (const [view, frame] of Object.entries(UNCHANGED)) {
      const camera = cameraAt(view as keyof typeof UNCHANGED, aspect, { ball: BALL });
      assert.ok(camera instanceof THREE.PerspectiveCamera);
      assertPose(camera, frame, aspect, `${view} の視点(縦横比${aspect.toFixed(2)})`);
    }
    const bare = cameraAt("table", aspect, { room: false });
    assert.ok(bare instanceof THREE.OrthographicCamera);
    assertPose(bare, BARE_TABLE, aspect, `部屋のない卓全体の視点(縦横比${aspect.toFixed(2)})`);
  }
});
