import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { JEWELRY_WHEEL_SCALE } from "../../shared/games/common/roulette.ts";
import wheelGeometry from "../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import { TABLE_SIZE } from "../../src/games/common/scene/table-model.ts";
import {
  SPLENDER_TABLE_LAYOUT,
  SPLENDER_VIEWS,
  SplenderTableCamera,
  type SplenderView,
} from "../../src/games/splender-roulette/table-camera.ts";
import { convexHull, overlaps } from "../helpers/footprint.ts";
import { loadShapes, meshesOf, readGlb, trianglesOf } from "../helpers/glb.ts";

/** 昼の市場通り、夕暮れの隊商宿、夜のランタン市。 */
const ROOMS = ["day", "dusk", "night"].map(
  (name) => [name, `../../public/splender-roulette/room/${name}.glb`] as const,
);
const TABLE = "../../public/splender-roulette/table.glb";
/** 16:9より縦長の端と、横長の端(床の端が見えてはいけない縦横比)。 */
const ASPECTS = [4 / 3, 21 / 9];

test("SPLENDERの3つの部屋のGLBは、すべての形が頂点の色と照明を使わない材質で、画像・光源・半透明の材質・動きを持たない", () => {
  for (const [name, file] of ROOMS) {
    const { json } = readGlb(file);
    const primitives = (json.meshes ?? []).flatMap((mesh) => mesh.primitives);
    assert.ok(primitives.length > 0, `${name}: 形がない`);
    for (const { attributes, material, targets } of primitives) {
      assert.equal(typeof attributes.COLOR_0, "number", `${name}: 頂点の色がない形がある`);
      assert.ok(
        material !== undefined && json.materials?.[material]?.extensions?.KHR_materials_unlit,
        `${name}: 照明を使う材質の形がある`,
      );
      assert.equal(targets, undefined, `${name}: 形が変わる動き(モーフ)がある`);
    }
    assert.equal(json.materials?.length, 1, `${name}: 材質が1つではない`);
    assert.deepEqual(json.images ?? [], [], `${name}: 画像がある`);
    assert.deepEqual(json.textures ?? [], [], `${name}: テクスチャがある`);
    assert.ok(!json.extensionsUsed?.includes("KHR_lights_punctual"), `${name}: 光源がある`);
    assert.equal(json.extensions?.KHR_lights_punctual, undefined, `${name}: 光源がある`);
    assert.ok(
      (json.nodes ?? []).every((node) => !node.extensions?.KHR_lights_punctual),
      `${name}: 光源を置いた部品がある`,
    );
    assert.ok(
      (json.materials ?? []).every(({ alphaMode }) => alphaMode !== "BLEND"),
      `${name}: 半透明の材質がある`,
    );
    assert.deepEqual(json.animations ?? [], [], `${name}: 動きがある`);
    assert.deepEqual(json.skins ?? [], [], `${name}: 骨で動かす形がある`);
  }
});

test("SPLENDERの3つの部屋のGLBは、三角形が30,000以下、容量が1MB以下、描画のまとまりが10以下である", async () => {
  for (const [name, file] of ROOMS) {
    const { json } = readGlb(file);
    const bytes = statSync(new URL(file, import.meta.url)).size;
    assert.ok(bytes <= 1_000_000, `${name}: 容量が ${bytes} バイト`);
    // 三角形の形でないもの(線や点)は、数え漏れになるので認めない。
    assert.ok(
      (json.meshes ?? []).every((mesh) => mesh.primitives.every(({ mode }) => (mode ?? 4) === 4)),
      `${name}: 三角形でない形がある`,
    );
    // 同じ形を2か所に置くと描画は2回になるので、置いた後の形を数える。
    const meshes = meshesOf(await loadShapes(file));
    const triangles = meshes.reduce((total, mesh) => total + trianglesOf(mesh).length, 0);
    assert.ok(triangles > 0, `${name}: 三角形がない`);
    assert.ok(triangles <= 30_000, `${name}: 三角形が ${triangles}`);
    assert.ok(meshes.length <= 10, `${name}: 描画のまとまりが ${meshes.length}`);
  }
});

/** 卓の脚の下端の高さ。 */
async function tableBottom() {
  return new THREE.Box3().setFromObject(await loadShapes(TABLE)).min.y;
}

/** 卓を上から見た範囲(脚を含む全部の点を囲んだ形)。 */
async function tableFootprint() {
  const points = meshesOf(await loadShapes(TABLE))
    .flatMap(trianglesOf)
    .flat();
  const footprint = convexHull(points.map((p) => [p.x, p.z]));
  assert.ok(footprint.length >= 3);
  return footprint;
}

/** 部屋の床の形。床の面の表裏は、本番と同じ読み込み結果(材質の設定)で判定する。 */
async function loadFloor(file: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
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
  return meshes.flatMap(splitByArea);
}

/** 光線の当たりを速く調べるために、同じ三角形を1m四方ごとの形に分ける(材質はそのまま)。 */
function splitByArea(mesh: THREE.Mesh) {
  const areas = new Map<string, THREE.Vector3[]>();
  for (const corners of trianglesOf(mesh)) {
    const key = `${Math.floor(corners[0]!.x)},${Math.floor(corners[0]!.z)}`;
    const points = areas.get(key);
    if (points) points.push(...corners);
    else areas.set(key, [...corners]);
  }
  // 点は置いた後の座標なので、分けた形は動かさない。
  return [...areas.values()].map(
    (points) => new THREE.Mesh(new THREE.BufferGeometry().setFromPoints(points), mesh.material),
  );
}

/** 当たりが出る時の、ボールの位置(ポケットの内側から外側まで、10度ごと)。 */
function ballPositions() {
  const { innerRadius, outerRadius, floorHeight } = wheelGeometry.pockets;
  const { wheel } = SPLENDER_TABLE_LAYOUT;
  const height = wheel.y + floorHeight + wheelGeometry.ballRadius;
  return [innerRadius, outerRadius * JEWELRY_WHEEL_SCALE].flatMap((radius) =>
    Array.from({ length: 36 }, (_, i) => {
      const angle = (i * Math.PI) / 18;
      return new THREE.Vector3(
        wheel.x + radius * Math.cos(angle),
        height,
        wheel.z + radius * Math.sin(angle),
      );
    }),
  );
}

/** 本番の部屋の卓で、その視点に切り替え終わった時のカメラ。 */
function cameraAt(view: SplenderView | "result", aspect: number, ball?: THREE.Vector3) {
  const controls = new SplenderTableCamera(true);
  controls.resize(aspect, 0);
  controls.setFocus(view, 0, 0, ball);
  controls.update(0);
  return controls.camera;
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

/** その視点の画面で、床が見えない点があれば、理由を付けて失敗する。 */
function assertFloorFills(
  floor: THREE.Mesh[],
  view: THREE.OrthographicCamera | THREE.PerspectiveCamera,
  label: string,
) {
  const ray = new THREE.Raycaster();
  for (const [x, y] of SCREEN_POINTS) {
    ray.setFromCamera(new THREE.Vector2(x, y), view);
    const [hit] = ray.intersectObjects(floor, false);
    const depth = hit && -hit.point.clone().applyMatrix4(view.matrixWorldInverse).z;
    assert.ok(
      depth !== undefined && depth >= view.near && depth <= view.far,
      `${label}の画面の (${x.toFixed(2)}, ${y.toFixed(2)}) に床がない`,
    );
  }
}

test("SPLENDERの3つの部屋の床は、縦横比4:3と21:9の8つの視点で、画面の端まで届く(結果の視点は、ボールがホイールのどの位置でも)", async () => {
  const views = Object.keys(SPLENDER_VIEWS) as SplenderView[];
  assert.equal(views.length + 1, 8, "視点の数が8つではない");
  for (const [name, file] of ROOMS) {
    const floor = await loadFloor(file);
    for (const aspect of ASPECTS) {
      const at = `${name}・縦横比${aspect.toFixed(2)}`;
      for (const view of views)
        assertFloorFills(floor, cameraAt(view, aspect), `${at}・${SPLENDER_VIEWS[view]}の視点`);
      for (const ball of ballPositions())
        assertFloorFills(
          floor,
          cameraAt("result", aspect, ball),
          `${at}・結果の視点(ボール x=${ball.x.toFixed(2)})`,
        );
    }
  }
});

test("SPLENDERの3つの部屋で、卓の脚の下端より5cm以上高い物は、卓を上から見た範囲の外にある", async () => {
  const footprint = await tableFootprint();
  const limit = (await tableBottom()) + 0.05;
  for (const [name, file] of ROOMS) {
    const raised = meshesOf(await loadShapes(file))
      .flatMap((mesh) => trianglesOf(mesh).map((corners) => ({ name: mesh.name, corners })))
      .filter(({ corners }) => corners.some((p) => p.y >= limit));
    // 床と土台しかない部屋で、成功しないようにする。
    assert.ok(raised.length > 0, `${name}: 高い物がない`);
    // 頂点が卓の外でも、面が卓の上をまたぐことがあるので、三角形どうしで調べる。
    const inside = raised.filter(({ corners }) =>
      overlaps(
        corners.map((p) => [p.x, p.z]),
        footprint,
      ),
    );
    assert.deepEqual(
      [...new Set(inside.map((item) => item.name))],
      [],
      `${name}: 卓に重なる物がある`,
    );
  }
});

test("SPLENDERの3つの部屋は、卓全体・宝石・結果の視点から、卓の上とボールへの見通しをさえぎらない", async () => {
  const footprint = await tableFootprint();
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

  for (const [name, file] of ROOMS) {
    const room = meshesOf(await loadShapes(file));
    // 面の裏表に関係なく、さえぎる物を見つける。
    for (const mesh of room)
      for (const material of [mesh.material].flat()) material.side = THREE.DoubleSide;
    const ray = new THREE.Raycaster();
    const assertSeen = (from: THREE.Vector3, to: THREE.Vector3, label: string) => {
      const direction = to.clone().sub(from);
      ray.far = direction.length();
      ray.set(from, direction.normalize());
      const [hit] = ray.intersectObjects(room, false);
      assert.ok(!hit, `${name}: ${label} を ${hit?.object.name} がさえぎる`);
    };
    for (const aspect of ASPECTS) {
      for (const view of ["table", "gems"] as const) {
        const { position } = cameraAt(view, aspect);
        for (const point of [...tablePoints, ...ballPositions()])
          assertSeen(position, point, `${SPLENDER_VIEWS[view]}の視点から見た卓`);
      }
      for (const ball of ballPositions())
        assertSeen(cameraAt("result", aspect, ball).position, ball, "結果の視点から見たボール");
    }
  }
});
