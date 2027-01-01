import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { JEWELRY_WHEEL_SCALE } from "../../shared/games/common/roulette.ts";
import wheelGeometry from "../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import { TABLE_ANCHORS, TABLE_SIZE } from "../../src/games/common/scene/table-model.ts";
import { convexHull, overlaps } from "../helpers/footprint.ts";
import { loadShapes, meshesOf, readGlb, trianglesOf } from "../helpers/glb.ts";

const ROOM = "../../public/roulette/room.glb";
const TABLE = "../../public/table/casino-table.glb";
/** 16:9より縦長の端と、横長の端(床の端が見えてはいけない縦横比)。 */
const ASPECTS = [4 / 3, 21 / 9];

const camera = () => import("../../src/games/roulette/scene/table-camera.ts");

test("ROULETTEの部屋のGLBは、すべての形が頂点の色と照明を使わない材質で、画像・光源・半透明の材質・動きを持たない", () => {
  const { json } = readGlb(ROOM);
  const primitives = (json.meshes ?? []).flatMap((mesh) => mesh.primitives);
  assert.ok(primitives.length > 0, "形がない");
  for (const { attributes, material, targets } of primitives) {
    assert.equal(typeof attributes.COLOR_0, "number", "頂点の色がない形がある");
    assert.ok(
      material !== undefined && json.materials?.[material]?.extensions?.KHR_materials_unlit,
      "照明を使う材質の形がある",
    );
    assert.equal(targets, undefined, "形が変わる動き(モーフ)がある");
  }
  assert.equal(json.materials?.length, 1, "材質が1つではない");
  assert.deepEqual(json.images ?? [], [], "画像がある");
  assert.deepEqual(json.textures ?? [], [], "テクスチャがある");
  assert.ok(!json.extensionsUsed?.includes("KHR_lights_punctual"), "光源がある");
  assert.equal(json.extensions?.KHR_lights_punctual, undefined, "光源がある");
  assert.ok(
    (json.nodes ?? []).every((node) => !node.extensions?.KHR_lights_punctual),
    "光源を置いた部品がある",
  );
  assert.ok(
    (json.materials ?? []).every(({ alphaMode }) => alphaMode !== "BLEND"),
    "半透明の材質がある",
  );
  assert.deepEqual(json.animations ?? [], [], "動きがある");
  assert.deepEqual(json.skins ?? [], [], "骨で動かす形がある");
});

test("ROULETTEの部屋のGLBは、三角形が30,000以下、容量が1MB以下、描画のまとまりが10以下である", async () => {
  const { json } = readGlb(ROOM);
  const bytes = statSync(new URL(ROOM, import.meta.url)).size;
  assert.ok(bytes <= 1_000_000, `容量が ${bytes} バイト`);
  // 三角形の形でないもの(線や点)は、数え漏れになるので認めない。
  assert.ok(
    (json.meshes ?? []).every((mesh) => mesh.primitives.every(({ mode }) => (mode ?? 4) === 4)),
    "三角形でない形がある",
  );
  // 同じ形を2か所に置くと描画は2回になるので、置いた後の形を数える。
  const meshes = meshesOf(await loadShapes(ROOM));
  const triangles = meshes.reduce((total, mesh) => total + trianglesOf(mesh).length, 0);
  assert.ok(triangles > 0, "三角形がない");
  assert.ok(triangles <= 30_000, `三角形が ${triangles}`);
  assert.ok(meshes.length <= 10, `描画のまとまりが ${meshes.length}`);
});

/** 卓の脚の下端の高さ。 */
async function tableBottom() {
  return new THREE.Box3().setFromObject(await loadShapes(TABLE)).min.y;
}

/** 部屋の床の形。床の面の表裏は、本番と同じ読み込み結果(材質の設定)で判定する。 */
async function loadFloor() {
  const bytes = readFileSync(new URL(ROOM, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const floor = scene.getObjectByName("Floor");
  assert.ok(floor, "Floor がない");
  const meshes = meshesOf(floor);
  assert.ok(meshes.length > 0, "Floor に形がない");
  // 床が高い位置にあると、狭くても届いて見えるので、卓の脚の下端より上にないことも確かめる。
  const bottom = await tableBottom();
  for (const point of meshes.flatMap(trianglesOf).flat())
    assert.ok(point.y <= bottom + 0.001, `床が卓の脚の下端より高い(y=${point.y})`);
  return meshes;
}

const line = (count: number) => Array.from({ length: count }, (_, i) => -1 + (2 * i) / (count - 1));
/** 画面の縁を細かく(四隅を含む)、内側は空白がないかを粗く調べる点。 */
const SCREEN_POINTS: readonly (readonly [number, number])[] = [
  ...line(41).flatMap(
    (t) =>
      [
        [t, -1],
        [t, 1],
        [-1, t],
        [1, t],
      ] as const,
  ),
  ...line(11).flatMap((x) => line(11).map((y) => [x, y] as const)),
];

type Pose = {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov: number;
};

/** その視点の画面で、床が見えない点があれば、理由を付けて失敗する。 */
function assertFloorFills(floor: THREE.Mesh[], pose: Pose, aspect: number, label: string) {
  // 近くと遠くの描画の限界は、卓の画面(integrated-scene.ts)と同じ値。
  const view = new THREE.PerspectiveCamera(pose.fov, aspect, 0.01, 30);
  view.position.set(pose.position.x, pose.position.y, pose.position.z);
  view.lookAt(pose.target.x, pose.target.y, pose.target.z);
  view.updateMatrixWorld();
  const ray = new THREE.Raycaster();
  for (const [x, y] of SCREEN_POINTS) {
    ray.setFromCamera(new THREE.Vector2(x, y), view);
    const [hit] = ray.intersectObjects(floor, false);
    const depth = hit && -hit.point.clone().applyMatrix4(view.matrixWorldInverse).z;
    assert.ok(
      depth !== undefined && depth >= view.near && depth <= view.far,
      `${label}・縦横比${aspect.toFixed(2)}の画面の (${x.toFixed(2)}, ${y.toFixed(2)}) に床がない`,
    );
  }
}

test("ROULETTEの部屋の床は、縦横比4:3と21:9の卓全体の視点で、画面の端まで届く", async () => {
  const floor = await loadFloor();
  const { tableViewPose } = await camera();
  for (const aspect of ASPECTS)
    assertFloorFills(floor, tableViewPose(aspect), aspect, "卓全体の視点");
});

/** 当たりが出る時の、ボールの位置(ポケットの内側から外側まで、10度ごと)。 */
function ballPositions() {
  const { innerRadius, outerRadius, floorHeight } = wheelGeometry.pockets;
  // ホイールの高さは、画面(integrated-scene.ts)と同じ値。
  const height = 0.074 + floorHeight + wheelGeometry.ballRadius;
  return [innerRadius, outerRadius * JEWELRY_WHEEL_SCALE].flatMap((radius) =>
    Array.from({ length: 36 }, (_, i) => {
      const angle = (i * Math.PI) / 18;
      return new THREE.Vector3(
        TABLE_ANCHORS.wheel.x + radius * Math.cos(angle),
        height,
        TABLE_ANCHORS.wheel.z + radius * Math.sin(angle),
      );
    }),
  );
}

test("ROULETTEの部屋の床は、縦横比4:3と21:9の結果の視点で、ボールがホイールのどの位置でも、画面の端まで届く", async () => {
  const floor = await loadFloor();
  const { resultViewPose } = await camera();
  for (const ball of ballPositions()) {
    const pose = resultViewPose(ball);
    // 結果の視点の値は変えない(視点を寄せて、床を狭くできないようにする)。
    assert.deepEqual(
      [pose.target.x, pose.target.y, pose.target.z].map((n) => n.toFixed(6)),
      [ball.x, ball.y, ball.z].map((n) => n.toFixed(6)),
    );
    assert.deepEqual(
      [pose.position.x - ball.x, pose.position.y - ball.y, pose.position.z - ball.z].map((n) =>
        n.toFixed(6),
      ),
      ["0.380000", "0.620000", "0.920000"],
    );
    assert.equal(pose.fov, 38);
    for (const aspect of ASPECTS)
      assertFloorFills(floor, pose, aspect, `結果の視点(ボール x=${ball.x.toFixed(2)})`);
  }
});

test("ROULETTEの部屋で、卓の脚の下端より5cm以上高い物は、卓を上から見た範囲の外にある", async () => {
  // 卓の範囲は、今の卓のモデル(脚を含む)の全部の点を、上から見て囲んだ形。
  const table = meshesOf(await loadShapes(TABLE))
    .flatMap(trianglesOf)
    .flat();
  const footprint = convexHull(table.map((p) => [p.x, p.z]));
  assert.ok(footprint.length >= 3);
  const limit = (await tableBottom()) + 0.05;

  const raised = meshesOf(await loadShapes(ROOM))
    .flatMap((mesh) => trianglesOf(mesh).map((corners) => ({ name: mesh.name, corners })))
    .filter(({ corners }) => corners.some((p) => p.y >= limit));
  // 床と舞台しかない部屋で、成功しないようにする。
  assert.ok(raised.length > 0, "高い物がない");
  // 頂点が卓の外でも、面が卓の上をまたぐことがあるので、三角形どうしで調べる。
  const inside = raised.filter(({ corners }) =>
    overlaps(
      corners.map((p) => [p.x, p.z]),
      footprint,
    ),
  );
  assert.deepEqual([...new Set(inside.map(({ name }) => name))], [], "卓に重なる物がある");
});

test("ROULETTEの部屋は、卓全体と結果の視点から、卓の上とボールへの見通しをさえぎらない", async () => {
  const table = meshesOf(await loadShapes(TABLE))
    .flatMap(trianglesOf)
    .flat();
  const footprint = convexHull(table.map((p) => [p.x, p.z]));
  // 卓の上の点(上から見た卓の範囲の角と、その内側の5cm四方の点)。
  const xs = footprint.map(([x]) => x!);
  const zs = footprint.map(([, z]) => z!);
  const steps = (values: number[]) => {
    const min = Math.min(...values);
    return Array.from(
      { length: Math.floor((Math.max(...values) - min) / 0.05) + 1 },
      (_, i) => min + i * 0.05,
    );
  };
  const inside = (x: number, z: number) =>
    overlaps(
      [
        [x - 0.001, z - 0.001],
        [x + 0.001, z - 0.001],
        [x, z + 0.001],
      ],
      footprint,
    );
  const tablePoints = [
    ...footprint.map(([x, z]) => [x!, z!] as const),
    ...steps(xs).flatMap((x) =>
      steps(zs)
        .filter((z) => inside(x, z))
        .map((z) => [x, z] as const),
    ),
  ].map(([x, z]) => new THREE.Vector3(x, TABLE_SIZE.feltY, z));

  const room = meshesOf(await loadShapes(ROOM));
  // 面の裏表に関係なく、さえぎる物を見つける。
  for (const mesh of room)
    for (const material of [mesh.material].flat()) material.side = THREE.DoubleSide;
  const ray = new THREE.Raycaster();
  const assertSeen = (from: Pose["position"], to: THREE.Vector3, label: string) => {
    const origin = new THREE.Vector3(from.x, from.y, from.z);
    const direction = to.clone().sub(origin);
    ray.far = direction.length();
    ray.set(origin, direction.normalize());
    const [hit] = ray.intersectObjects(room, false);
    assert.ok(!hit, `${label} を ${hit?.object.name} がさえぎる`);
  };
  const { tableViewPose, resultViewPose } = await camera();
  for (const aspect of ASPECTS) {
    const { position } = tableViewPose(aspect);
    for (const point of [...tablePoints, ...ballPositions()])
      assertSeen(position, point, "卓全体の視点から見た卓");
  }
  for (const ball of ballPositions())
    assertSeen(resultViewPose(ball).position, ball, "結果の視点から見たボール");
});
