import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import {
  BET_X,
  BET_Y,
  CARD_LENGTH,
  CARD_WIDTH,
  DEALER_SIDE,
  DEALER_STEP,
  DEALER_Y,
  NUMBER_STEP,
  SPECIAL_X,
  SPECIAL_Y,
  onFelt,
  seatPoint,
} from "../helpers/grand-seven-table.ts";

const camera = () => import("../../src/games/grand-seven/scene/table-camera.ts");
const SEATS = [0, 1, 2, 3, 4, 5] as const;
const SIZES = [
  [1280, 720],
  [1920, 1080],
] as const;

type Point = { x: number; z: number };
type Pose = {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
};

/** 席の置き場の外側の角(数字の列、上段の3枠、BETの2つ)。 */
function seatCorners(seat: number): Point[] {
  const edgeX = 3 * NUMBER_STEP + CARD_WIDTH / 2;
  const specialX = SPECIAL_X + CARD_WIDTH / 2;
  return [-1, 1].flatMap((s) => [
    seatPoint(seat, s * edgeX, CARD_LENGTH / 2),
    seatPoint(seat, s * edgeX, -CARD_LENGTH / 2),
    seatPoint(seat, s * specialX, SPECIAL_Y - CARD_LENGTH / 2),
    seatPoint(seat, s * BET_X, BET_Y),
  ]);
}

/** ディーラーの7枠と、BONUS・SECOND CHANCE の枠の外側の角。 */
const dealerCorners = [-DEALER_SIDE, -3 * DEALER_STEP, 3 * DEALER_STEP, DEALER_SIDE].flatMap((x) =>
  [-1, 1].flatMap((a) =>
    [-1, 1].map((b) => onFelt(x + (a * CARD_WIDTH) / 2, DEALER_Y + (b * CARD_LENGTH) / 2)),
  ),
);

function project(pose: Pose, aspect: number, points: readonly Point[]) {
  const view = new THREE.PerspectiveCamera(pose.fov, aspect, 0.05, 50);
  view.position.set(pose.position.x, pose.position.y, pose.position.z);
  view.lookAt(pose.target.x, pose.target.y, pose.target.z);
  view.updateMatrixWorld();
  return points.map(({ x, z }) => new THREE.Vector3(x, 0, z).project(view));
}

const onScreen = (p: THREE.Vector3) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1;

/** 数字の列の左端と右端の、画面の上の位置。 */
function rowEnds(pose: Pose, aspect: number, seat: number) {
  const edge = 3 * NUMBER_STEP + CARD_WIDTH / 2;
  return project(pose, aspect, [seatPoint(seat, -edge, 0), seatPoint(seat, edge, 0)]);
}

/** 数字の列の、画面に写る長さ。 */
function rowLength(pose: Pose, aspect: number, seat: number) {
  const [a, b] = rowEnds(pose, aspect, seat);
  return Math.hypot((a!.x - b!.x) * aspect, a!.y - b!.y);
}

test("全体の視点は、1280×720と1920×1080で、6席とディーラーの置き場が入る", async () => {
  const { cameraPose } = await camera();
  for (const [width, height] of SIZES) {
    const aspect = width / height;
    const points = [...SEATS.flatMap(seatCorners), ...dealerCorners];
    const projected = project(cameraPose("table", aspect), aspect, points);
    assert.ok(projected.every(onScreen), `${width}×${height} で画面の外に出る置き場がある`);
  }
});

test("自分の番の視点は、自分の席が入り、全体より大きく写る", async () => {
  const { cameraPose } = await camera();
  for (const [width, height] of SIZES) {
    const aspect = width / height;
    for (const seat of SEATS) {
      const own = cameraPose(seat, aspect);
      assert.ok(
        project(own, aspect, seatCorners(seat)).every(onScreen),
        `席${seat + 1}が画面に入らない`,
      );
      assert.ok(
        rowLength(own, aspect, seat) > rowLength(cameraPose("table", aspect), aspect, seat) * 1.5,
        `席${seat + 1}が全体より大きく写らない`,
      );
      const [left, right] = rowEnds(own, aspect, seat);
      assert.ok(left!.x < 0 && left!.x < right!.x, `席${seat + 1}の列の左端が画面の左に来ない`);
    }
  }
});

test("GRAND SEVEN の全体の視点は、1024×768でも横に入る範囲が16:9と同じ", async () => {
  const { cameraPose } = await camera();
  /** 視点からの距離が1の所で、画面の中央から横の端までに入る幅。 */
  const halfWidth = (width: number, height: number) => {
    const aspect = width / height;
    return Math.tan((cameraPose("table", aspect).fov * Math.PI) / 360) * aspect;
  };
  const wide = halfWidth(1280, 720);
  const tall = halfWidth(1024, 768);
  assert.ok(Math.abs(tall - wide) < 1e-9, `横に入る範囲が違う(16:9 は ${wide}、4:3 は ${tall})`);
});
