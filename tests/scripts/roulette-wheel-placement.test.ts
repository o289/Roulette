import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { BOARD_METERS } from "../../shared/games/common/board/board-model.ts";
import { JEWELRY_WHEEL_SCALE } from "../../shared/games/common/roulette.ts";
import wheelGeometry from "../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import { TABLE_ANCHORS } from "../../src/games/common/scene/table-model.ts";
import { SPLENDER_TABLE_LAYOUT } from "../../src/games/splender-roulette/table-camera.ts";
import { loadShapes, meshesOf, trianglesOf } from "../helpers/glb.ts";

/** ウィールの置き場所の高さ(画面の integrated-scene.ts と同じ値)。 */
const WHEEL_Y = 0.074;

const near = (actual: number, expected: number, error: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= error, `${label} が ${actual}(期待値 ${expected})`);

const pointsOf = (root: THREE.Object3D) => meshesOf(root).flatMap(trianglesOf).flat();

/** 画面と同じ置き場所の ROULETTE のウィールを囲む箱。 */
async function rouletteWheelBox() {
  const wheel = await loadShapes("../../public/roulette/roulette-wheel.glb");
  wheel.position.set(TABLE_ANCHORS.wheel.x, WHEEL_Y, TABLE_ANCHORS.wheel.z);
  wheel.updateMatrixWorld(true);
  return new THREE.Box3().setFromPoints(pointsOf(wheel));
}

/** `center` から水平の全方向に見て、いちばん近い面までの距離。どの方向にも面があること。 */
function nearestAround(meshes: THREE.Mesh[], center: THREE.Vector3) {
  assert.ok(meshes.length > 0, "調べる形がない");
  for (const mesh of meshes)
    mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const ray = new THREE.Raycaster();
  let nearest = Infinity;
  for (let degree = 0; degree < 360; degree++) {
    const angle = THREE.MathUtils.degToRad(degree);
    ray.set(center, new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
    const hit = ray.intersectObjects(meshes, false)[0];
    assert.ok(hit, `${degree}度の方向に面がない`);
    nearest = Math.min(nearest, hit.distance);
  }
  return nearest;
}

test("ROULETTE のウィールが、賭ける盤と台の肘掛けに重ならず、台の外端まで約14cmある", async () => {
  const { wheel, board } = TABLE_ANCHORS;
  // ウィールの半径は、寸法の値と同じ。
  assert.equal(wheel.radius, wheelGeometry.outerRadius, "台の配置のウィールの半径");
  const table = await loadShapes("../../public/table/casino-table.glb");
  const tableBox = new THREE.Box3().setFromPoints(pointsOf(table));
  const wheelBox = await rouletteWheelBox();
  near(tableBox.max.x - tableBox.min.x, 3.0, 0.01, "台の幅");
  near(tableBox.max.x + tableBox.min.x, 0, 0.002, "台の左右の中心");
  near(wheelBox.min.x - tableBox.min.x, 0.14, 0.008, "台の外端からウィールまで");

  // 肘掛け(縁の飾りを含む)の内側の縁まで。飾りの高さで測る。
  const armrest = meshesOf(table).filter((mesh) => mesh.name.startsWith("Armrest_"));
  const inner = nearestAround(armrest, new THREE.Vector3(wheel.x, 0.042, wheel.z));
  near(inner - wheelGeometry.outerRadius, 0.035, 0.005, "肘掛けの内側の縁とウィールの間");

  const boardLeft = board.x - Math.max(board.width, BOARD_METERS.width) / 2;
  assert.ok(wheelBox.max.x < boardLeft, `ウィールの右端 ${wheelBox.max.x} が賭ける盤に重なる`);
});

test("ROULETTE のウィールが、部屋の物に重ならない", async () => {
  const room = await loadShapes("../../public/roulette/room.glb");
  const wheelBox = await rouletteWheelBox();
  const meshes = meshesOf(room);
  assert.ok(meshes.length > 0, "部屋の形がない");
  for (const mesh of meshes)
    assert.ok(
      trianglesOf(mesh).every(
        ([a, b, c]) => !wheelBox.intersectsTriangle(new THREE.Triangle(a, b, c)),
      ),
      `${mesh.name} がウィールに重なる`,
    );
});

test("SPLENDER の台にウィールが収まる", async () => {
  const { wheel, board } = SPLENDER_TABLE_LAYOUT;
  const radius = wheelGeometry.outerRadius * JEWELRY_WHEEL_SCALE;
  const table = await loadShapes("../../public/splender-roulette/table.glb");
  // 縁(手すり)の内側の壁がある高さで測る。
  const inner = nearestAround(meshesOf(table), new THREE.Vector3(wheel.x, 0.03, wheel.z));
  assert.ok(inner > radius, `台の内側の縁まで ${inner}(ウィールの半径 ${radius})`);
  const boardLeft = board.x - BOARD_METERS.width / 2;
  assert.ok(wheel.x + radius < boardLeft, "ウィールが賭ける盤に重なる");
});

/** 台の左右の外端から部品までの距離(幅2.82の台の値)。台を広げても変えない。 */
const EDGE_GAPS = [
  { name: "Armrest_Leather_Rounded_Capsule", count: 1, gap: 0.025 },
  { name: "Armrest_Outer_Brass_Piping", count: 1, gap: 0.045 },
  { name: "Armrest_Inner_Brass_Piping", count: 1, gap: 0.095 },
  { name: "Lower_Brass_Reveal", count: 1, gap: 0.013 },
  { name: "Side_Apron_", count: 2, gap: 0.25 },
  { name: "End_Apron_", count: 2, gap: 0.185 },
  { name: "Tapered_Walnut_Leg", count: 4, gap: 0.207 },
];

test("ROULETTE の台の肘掛け、縁、幕板、脚は、左右の外端からの距離が今と同じ", async () => {
  const table = await loadShapes("../../public/table/casino-table.glb");
  const tableBox = new THREE.Box3().setFromPoints(pointsOf(table));
  for (const { name, count, gap } of EDGE_GAPS) {
    const parts = meshesOf(table).filter((mesh) => mesh.name.startsWith(name));
    assert.equal(parts.length, count, `${name} の数`);
    const sides = new Set<string>();
    for (const part of parts) {
      const box = new THREE.Box3().setFromPoints(trianglesOf(part).flat());
      const center = (box.min.x + box.max.x) / 2;
      // 片側だけの部品はその側を、左右に渡る部品は両側を測る。
      if (center < 0.5) {
        near(box.min.x - tableBox.min.x, gap, 0.003, `左の外端から ${part.name} まで`);
        sides.add("左");
      }
      if (center > -0.5) {
        near(tableBox.max.x - box.max.x, gap, 0.003, `右の外端から ${part.name} まで`);
        sides.add("右");
      }
    }
    assert.equal(sides.size, 2, `${name} が左右の片側にしかない`);
  }
});
