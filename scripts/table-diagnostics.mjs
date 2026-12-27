import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import * as THREE from "three";
import {
  TABLE_ANCHORS,
  TABLE_SIZE,
  TRAY_SURFACE_Y,
  traySlotAnchors,
} from "../src/games/common/scene/table-model.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  validateChipStack,
} from "../shared/games/common/state/chip-model.ts";
import {
  BOARD_METERS,
  getBoardBet,
  resolveBoardBet,
} from "../shared/games/common/board/board-model.ts";
import {
  boardAnchorToLocal,
  boardTexturePointFromLocal,
} from "../shared/games/common/board/board-world.ts";
import { runPhysicsDiagnostics } from "../shared/games/common/wheel/wheel-physics.ts";

const exists = async (path) => {
  await access(path);
  return true;
};
const readGlb = async (path) => {
  const bytes = await readFile(path);
  assert.ok(bytes.length >= 20, `${path}: GLB is truncated`);
  assert.equal(bytes.toString("ascii", 0, 4), "glTF", `${path}: GLB magic`);
  assert.equal(bytes.readUInt32LE(4), 2, `${path}: GLB version`);
  assert.equal(bytes.readUInt32LE(8), bytes.length, `${path}: declared GLB length`);
  const jsonLength = bytes.readUInt32LE(12),
    jsonType = bytes.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, `${path}: JSON chunk`);
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + jsonLength).trim());
  assert.ok(json.asset?.version === "2.0", `${path}: glTF asset version`);
  assert.ok(Array.isArray(json.meshes) && json.meshes.length, `${path}: mesh geometry`);
  return { bytes, json };
};
const nodeWorldMatrices = (gltf) => {
  const result = new Map();
  const identity = new THREE.Matrix4();
  const localMatrix = (node) =>
    node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
          new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
        );
  const visit = (index, parent) => {
    const node = gltf.nodes[index],
      world = parent.clone().multiply(localMatrix(node));
    result.set(index, world);
    for (const child of node.children ?? []) visit(child, world);
  };
  const roots =
    gltf.scenes?.[gltf.scene ?? 0]?.nodes ??
    gltf.nodes
      .map((_, i) => i)
      .filter((i) => !gltf.nodes.some((n) => (n.children ?? []).includes(i)));
  for (const root of roots) visit(root, identity);
  return result;
};
const meshBounds = (gltf, matrices, nodeFilter) => {
  const out = {
    min: new THREE.Vector3(Infinity, Infinity, Infinity),
    max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
    nodes: [],
  };
  gltf.nodes.forEach((node, index) => {
    if (!nodeFilter(node.name ?? "")) return;
    out.nodes.push(node.name ?? "");
    const mesh = gltf.meshes?.[node.mesh];
    if (!mesh) return;
    for (const primitive of mesh.primitives ?? []) {
      const position = gltf.accessors?.[primitive.attributes?.POSITION];
      if (!position?.min || !position?.max) continue;
      for (const x of [position.min[0], position.max[0]])
        for (const y of [position.min[1], position.max[1]])
          for (const z of [position.min[2], position.max[2]]) {
            const point = new THREE.Vector3(x, y, z).applyMatrix4(matrices.get(index));
            out.min.min(point);
            out.max.max(point);
          }
    }
  });
  return out;
};

// テーブル描画が使うものと同じ基準点データでレイアウトを検査する。
assert.deepEqual(TABLE_SIZE, { width: 2.82, depth: 1.48, height: 0.8, feltY: 0 });
assert.deepEqual(TABLE_ANCHORS.wheel, { x: -0.85, z: 0, radius: 0.415 });
assert.deepEqual(TABLE_ANCHORS.board, { x: 0.4, z: 0, width: 1.55, depth: 0.678 });
assert.deepEqual(TABLE_ANCHORS.dealerTray, { x: 0.4, z: -0.465, width: 1.36, depth: 0.135 });
assert.deepEqual(TABLE_ANCHORS.playerTray, { x: 0.4, z: 0.465, width: 1.36, depth: 0.135 });
for (const tray of [TABLE_ANCHORS.dealerTray, TABLE_ANCHORS.playerTray]) {
  assert.ok(tray.x - tray.width / 2 > -TABLE_SIZE.width / 2);
  assert.ok(tray.x + tray.width / 2 < TABLE_SIZE.width / 2);
  assert.ok(Math.abs(tray.z) + tray.depth / 2 < TABLE_SIZE.depth / 2);
}
assert.ok(
  TABLE_ANCHORS.wheel.x + TABLE_ANCHORS.wheel.radius <
    TABLE_ANCHORS.board.x - TABLE_ANCHORS.board.width / 2,
);
for (const kind of ["dealer", "player"]) {
  const slots = traySlotAnchors(kind);
  assert.equal(slots.length, 6, `${kind} chip slots`);
  assert.ok(slots.every((slot, index) => slot.index === index));
  assert.ok(slots.every((slot, i) => i === 0 || slot.x > slots[i - 1].x));
}
assert.equal(CHIP_DIAMETER_M, 0.039);
assert.equal(CHIP_THICKNESS_M, 0.0033);
const stack = validateChipStack(
  Array.from({ length: 3 }, (_, i) => ({ id: `table-${i}`, owner: "red", location: "tray-slot" })),
);
assert.equal(stack.height, 3 * CHIP_THICKNESS_M);

// Three.jsのカメラで共通BET基準点を投影し、ボード面へレイを飛ばす。
const boardRoot = new THREE.Group();
boardRoot.position.set(TABLE_ANCHORS.board.x, 0.001, TABLE_ANCHORS.board.z);
const boardPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height),
  new THREE.MeshBasicMaterial(),
);
boardPlane.rotation.x = -Math.PI / 2;
boardPlane.position.y = 0.0005;
boardRoot.add(boardPlane);
const camera = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.01, 10);
camera.up.set(0, 0, -1);
camera.position.set(TABLE_ANCHORS.board.x, 2, TABLE_ANCHORS.board.z);
camera.lookAt(TABLE_ANCHORS.board.x, 0.001, TABLE_ANCHORS.board.z);
camera.updateMatrixWorld(true);
boardRoot.updateMatrixWorld(true);
const raycaster = new THREE.Raycaster();
for (const id of ["straight:17", "split:5-8", "corner:4-5-7-8", "straight:0"]) {
  const bet = getBoardBet(id);
  assert.ok(bet, `board anchor ${id}`);
  const anchor = boardAnchorToLocal(bet.anchor);
  const localOnPlane = new THREE.Vector3(anchor.x, -anchor.z, 0);
  const world = boardPlane.localToWorld(localOnPlane).project(camera);
  raycaster.setFromCamera(new THREE.Vector2(world.x, world.y), camera);
  const hit = raycaster.intersectObject(boardPlane, false)[0];
  assert.ok(hit, `raycast ${id}`);
  const localHit = boardPlane.worldToLocal(hit.point.clone());
  const point = boardTexturePointFromLocal(localHit);
  assert.equal(resolveBoardBet(point).bet?.id, id, `projected table board placement ${id}`);
}
boardPlane.geometry.dispose();
boardPlane.material.dispose();

const requiredAssets = [
  "public/table/casino-table.glb",
  "public/roulette/roulette-wheel.glb",
  "public/roulette/roulette-ball.glb",
  "public/chips/casino-chip.glb",
];
for (const path of requiredAssets) assert.ok(await exists(path), `missing runtime asset ${path}`);
const table = await readGlb("public/table/casino-table.glb");
const wheel = await readGlb("public/roulette/roulette-wheel.glb");
const ball = await readGlb("public/roulette/roulette-ball.glb");
const chip = await readGlb("public/chips/casino-chip.glb");
assert.ok(table.json.nodes?.length, "table GLB nodes");
const tableNodeNames = table.json.nodes.map((node) => node.name ?? "");
for (const part of [
  "Table_Shell_Walnut",
  "Felt_Playing_Surface",
  "Armrest_Leather_Rounded_Capsule",
  "Dealer_Tray_Inset_Felt",
  "Player_Tray_Inset_Felt",
])
  assert.ok(
    tableNodeNames.some((name) => name.startsWith(part)),
    `table GLB is missing ${part}`,
  );
assert.ok(
  tableNodeNames.filter((name) => name.startsWith("Tapered_Walnut_Leg")).length >= 4,
  "table GLB must contain four legs",
);
const tableMatrices = nodeWorldMatrices(table.json);
const feltBounds = meshBounds(table.json, tableMatrices, (name) => name === "Felt_Playing_Surface");
assert.ok(
  Math.abs(feltBounds.max.y) <= 0.002,
  `GLB felt datum must be Y=0 (actual ${feltBounds.max.y})`,
);
assert.ok(
  feltBounds.min.x <= -1.29 &&
    feltBounds.max.x >= 1.29 &&
    feltBounds.min.z <= -0.62 &&
    feltBounds.max.z >= 0.62,
  "GLB felt must span the agreed X/Z playing surface",
);
for (const kind of ["Dealer", "Player"]) {
  const liner = meshBounds(table.json, tableMatrices, (name) => name === `${kind}_Tray_Inset_Felt`);
  assert.ok(
    liner.nodes.length > 0 && Math.abs(liner.max.y - TRAY_SURFACE_Y) <= 0.001,
    `${kind} tray liner contact top must be Y=${TRAY_SURFACE_Y}m (actual ${liner.max.y})`,
  );
}
const footBounds = meshBounds(table.json, tableMatrices, (name) =>
  name.startsWith("Tapered_Walnut_Leg"),
);
assert.ok(
  footBounds.nodes.length >= 4 && footBounds.max.y < -0.2 && footBounds.min.y > -0.82,
  "GLB legs must extend downward in Y beneath the playing surface",
);
assert.ok(wheel.json.nodes?.length, "wheel GLB nodes");
assert.ok(ball.json.nodes?.length, "ball GLB nodes");
assert.ok(chip.json.nodes?.length, "chip GLB nodes");

// 決定論的な小規模計測を30/60/144Hzで行い、調整済みの結果取得を確認する。
for (const fps of [30, 60, 144]) {
  const result = await runPhysicsDiagnostics(2, fps);
  assert.ok(
    result.valid,
    `wheel calibration at ${fps} fps: ${result.outcomes.filter((item) => item.result === null).length} missed results`,
  );
}
console.log(
  "PASS integrated layout bounds and tray slots; board anchors round-trip through the Three.js raycast; 3.3 mm chip stack pitch; transformed table GLB geometry and runtime GLB structure; 2 calibrated seeds at 30/60/144 fps",
);
