import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";
import { cameraPose } from "../../src/games/grand-seven/scene/table-camera.ts";

const ROOM = "../../public/grand-seven/room.glb";
const TABLE = "../../public/grand-seven/table.glb";
/** 床の高さ(卓の脚の下端)。 */
const FLOOR_Y = -0.735;
/** 高さの比較で許す、GLB の数値の丸めの幅。 */
const HEIGHT_ERROR = 0.001;

test("「moon-garden」は、grand-seven のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "moon-garden");
  assert.ok(entry);
  assert.equal(entry.game, "grand-seven");
  for (const file of entry.source)
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
});

type Primitive = {
  attributes: { COLOR_0?: number };
  material?: number;
  mode?: number;
  targets?: unknown[];
};
type Gltf = {
  meshes?: { primitives: Primitive[] }[];
  materials?: { alphaMode?: string; extensions?: Record<string, unknown> }[];
  nodes?: { extensions?: Record<string, unknown> }[];
  images?: unknown[];
  textures?: unknown[];
  animations?: unknown[];
  skins?: unknown[];
  extensions?: Record<string, unknown>;
  extensionsUsed?: string[];
};

/** GLB を、中身の一覧(JSON)と、残りの部分(形の数値)に分ける。 */
function readGlb(file: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  assert.equal(bytes.toString("latin1", 0, 4), "glTF");
  const length = bytes.readUInt32LE(12);
  return {
    json: JSON.parse(bytes.toString("utf8", 20, 20 + length)) as Gltf,
    rest: bytes.subarray(20 + length),
  };
}

/** 画面と同じ読み込み方で開く。形だけを見るので、ブラウザの外で読めない画像と材質は外す。 */
async function loadShapes(file: string) {
  const { json, rest } = readGlb(file);
  delete json.images;
  delete json.textures;
  delete json.materials;
  for (const mesh of json.meshes ?? [])
    for (const primitive of mesh.primitives) delete primitive.material;
  let text = JSON.stringify(json);
  text += " ".repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const chunk = Buffer.from(text);
  const header = Buffer.alloc(20);
  header.write("glTF", 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + chunk.length + rest.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.write("JSON", 16);
  const glb = new Uint8Array(Buffer.concat([header, chunk, rest]));
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer, "");
  scene.updateMatrixWorld(true);
  return scene;
}

function meshesOf(root: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  return meshes;
}

/** 画面に置かれる形の、すべての三角形(置いた後の座標)。同じ形を複数置く場合は、置く数だけ返す。 */
function trianglesOf(mesh: THREE.Mesh) {
  const position = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.getIndex();
  const count = (index ?? position).count;
  const placements: THREE.Matrix4[] = [];
  if (mesh instanceof THREE.InstancedMesh)
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      placements.push(matrix.premultiply(mesh.matrixWorld));
    }
  else placements.push(mesh.matrixWorld);
  return placements.flatMap((matrix) =>
    Array.from({ length: count / 3 }, (_, triangle) =>
      [0, 1, 2].map((corner) => {
        const i = triangle * 3 + corner;
        return new THREE.Vector3()
          .fromBufferAttribute(position, index ? index.getX(i) : i)
          .applyMatrix4(matrix);
      }),
    ),
  );
}

test("部屋のGLBは、すべての形が頂点の色と照明を使わない材質で、画像・光源・半透明の材質・動きを持たない", () => {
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

test("部屋のGLBは、三角形が44,416以下で、描画のまとまりが22以下である", async () => {
  const { json } = readGlb(ROOM);
  // 三角形の形でないもの(線や点)は、数え漏れになるので認めない。
  assert.ok(
    (json.meshes ?? []).every((mesh) => mesh.primitives.every(({ mode }) => (mode ?? 4) === 4)),
    "三角形でない形がある",
  );
  // 同じ形を2か所に置くと描画は2回になるので、置いた後の形を数える。
  const meshes = meshesOf(await loadShapes(ROOM));
  const triangles = meshes.reduce((total, mesh) => total + trianglesOf(mesh).length, 0);
  assert.ok(triangles > 0, "三角形がない");
  assert.ok(triangles <= 44_416, `三角形が ${triangles}`);
  assert.ok(meshes.length <= 22, `描画のまとまりが ${meshes.length}`);
});

test("部屋の床は、縦横比3:4と21:9で、卓全体と6つの席の視点の四隅まで届く", async () => {
  // 床の面の表裏は、本番と同じ読み込み結果(材質の設定)で判定する。
  const bytes = readFileSync(new URL(ROOM, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const floor = scene.getObjectByName("Floor");
  assert.ok(floor, "Floor がない");
  const meshes = meshesOf(floor);
  assert.ok(meshes.length > 0, "Floor に形がない");
  // 床が高い位置にあると、狭くても届いて見えるので、高さも確かめる。
  for (const point of meshes.flatMap(trianglesOf).flat())
    assert.ok(Math.abs(point.y - FLOOR_Y) <= HEIGHT_ERROR, `床の高さが y=${point.y}`);

  const ray = new THREE.Raycaster();
  // 画面の縁を細かく調べる(四隅を含む)。四隅の間が欠けた床も、端が見える。
  const steps = Array.from({ length: 41 }, (_, i) => -1 + i / 20);
  const edges = steps.flatMap((t) => [
    [t, -1],
    [t, 1],
    [-1, t],
    [1, t],
  ]);
  for (const aspect of [3 / 4, 21 / 9])
    for (const focus of ["table", 0, 1, 2, 3, 4, 5] as const) {
      const pose = cameraPose(focus, aspect);
      // 近くと遠くの描画の限界は、卓の画面(table-scene.ts)と同じ値。
      const camera = new THREE.PerspectiveCamera(pose.fov, aspect, 0.05, 40);
      camera.position.copy(pose.position);
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
      camera.updateMatrixWorld();
      for (const [x, y] of edges) {
        ray.setFromCamera(new THREE.Vector2(x, y), camera);
        const [hit] = ray.intersectObjects(meshes, false);
        const depth = hit?.point.clone().applyMatrix4(camera.matrixWorldInverse).z;
        assert.ok(
          depth !== undefined && -depth >= camera.near && -depth <= camera.far,
          `${focus === "table" ? "卓全体" : `席${focus + 1}`}・縦横比${aspect.toFixed(2)}の画面の (${x}, ${y}) に床がない`,
        );
      }
    }
});

type Point = readonly [x: number, z: number];

/** 点の集まりを囲む、いちばん外側の凸の形(反時計回り)。 */
function convexHull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (hull.length > 1) {
        const [a, b] = [hull.at(-2)!, hull.at(-1)!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** 2つの凸の形の内側が重なるか(どちらかの辺の向きで離せれば、重ならない。接するだけは含めない)。 */
function overlaps(a: readonly Point[], b: readonly Point[]) {
  return [a, b].every((shape) =>
    shape.every((start, i) => {
      const end = shape[(i + 1) % shape.length]!;
      const [x, z] = [start[1] - end[1], end[0] - start[0]];
      const length = Math.hypot(x, z);
      if (length < 1e-9) return true;
      const range = (points: readonly Point[]) => {
        const values = points.map((p) => (p[0] * x + p[1] * z) / length);
        return [Math.min(...values), Math.max(...values)] as const;
      };
      const [aMin, aMax] = range(a);
      const [bMin, bMax] = range(b);
      return aMin < bMax - 1e-6 && bMin < aMax - 1e-6;
    }),
  );
}

test("部屋の床より高い物は、卓を上から見た範囲の外にある", async () => {
  // 卓の範囲は、今の卓のモデル(脚を含む)の全部の点を、上から見て囲んだ形。
  const table = meshesOf(await loadShapes(TABLE))
    .flatMap(trianglesOf)
    .flat();
  const footprint = convexHull(table.map((p) => [p.x, p.z]));
  assert.ok(footprint.length >= 3);

  const raised = meshesOf(await loadShapes(ROOM))
    .flatMap((mesh) => trianglesOf(mesh).map((corners) => ({ name: mesh.name, corners })))
    .filter(({ corners }) => corners.some((p) => p.y > FLOOR_Y + HEIGHT_ERROR));
  // 床しかない部屋で、成功しないようにする。
  assert.ok(raised.length > 0, "床より高い物がない");
  // 頂点が卓の外でも、面が卓の上をまたぐことがあるので、三角形どうしで調べる。
  const inside = raised.filter(({ corners }) =>
    overlaps(
      corners.map((p) => [p.x, p.z]),
      footprint,
    ),
  );
  assert.deepEqual([...new Set(inside.map(({ name }) => name))], [], "卓に重なる物がある");
});
