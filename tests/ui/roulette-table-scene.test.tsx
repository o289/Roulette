// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import * as THREE from "three";
import wheelGeometry from "../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import { IntegratedTableScene } from "../../src/games/roulette/scene/integrated-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓の3D画面が部屋と視点をどう扱うかを確かめる。

const ROOM = "/roulette/room.glb";
const TABLE = "/table/casino-table.glb";
// まだないファイルでも、このファイルの他のテストが動くように、実行する時に読み込む。
const TABLE_CAMERA = "../../src/games/roulette/scene/table-camera.ts";

/** モデルの読み込みの代わり。URLごとに結果を決め、読み込んだURLを残す。 */
const models = vi.hoisted(() => ({
  requested: [] as string[],
  results: new Map<string, () => Promise<unknown>>(),
}));

vi.mock("three/addons/loaders/GLTFLoader.js", async () => {
  const { Group } = await import("three");
  return {
    GLTFLoader: class {
      loadAsync = (url: string) => {
        models.requested.push(url);
        return models.results.get(url)?.() ?? Promise.resolve({ scene: new Group() });
      };
    },
  };
});
vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  return {
    ...three,
    WebGLRenderer: class {
      domElement = document.createElement("canvas");
      info = { render: { calls: 0, triangles: 0 } };
      shadowMap = {};
      setPixelRatio() {}
      getPixelRatio() {
        return 1;
      }
      setSize() {}
      render() {}
      dispose() {}
      forceContextLoss() {}
    },
    PMREMGenerator: class {
      fromEquirectangular = () => ({ texture: null, dispose() {} });
      dispose() {}
    },
  };
});
// ホイールの素材(モデルと背景の光)の読み込み。
vi.mock("../../src/games/common/wheel/roulette-model.ts", async (original) => {
  const { DataTexture, Group } = await import("three");
  return {
    ...(await original<typeof import("../../src/games/common/wheel/roulette-model.ts")>()),
    loadRouletteModel: async () => ({
      fixed: new Group(),
      rotor: new Group(),
      sphere: new Group(),
      environment: new DataTexture(),
    }),
  };
});
// フェルトへの盤の印刷と、チップの描画。
vi.mock("../../src/games/common/board/board-print.ts", async () => {
  const { Texture } = await import("three");
  return { applyBoardPrint: () => new Texture() };
});
vi.mock("../../src/games/common/scene/chip-scene.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createChipVisualFactory: () => ({
      ready: Promise.resolve(true),
      setRenderer: nothing,
      createStack: () => new Group(),
      createLayout: () => new Group(),
      replaceLayout: nothing,
      releaseLayout: nothing,
      getCoinPrimitive: () => undefined,
      dispose: nothing,
    }),
  };
});

/** 予約された次の描画。 */
const frames: FrameRequestCallback[] = [];
/** 画面の大きさ。 */
const screen = { width: 1280, height: 720 };

beforeEach(() => {
  models.requested.length = 0;
  models.results.clear();
  frames.length = 0;
  Object.assign(screen, { width: 1280, height: 720 });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // 盤の上の光などを描く 2D の絵の代わり。
  const context: object = new Proxy(
    {},
    { get: (_, name) => (name === "measureText" ? () => ({ width: 0 }) : () => context) },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 形と材質が2つずつある部屋と、まだ解放していないものの名前。 */
function fakeRoom() {
  const scene = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const held = new Set<string>();
  for (const name of ["Floor", "Stage"]) {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    for (const [label, resource] of [
      [`${name}の形`, geometry],
      [`${name}の材質`, material],
    ] as const) {
      held.add(label);
      (resource as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () =>
        held.delete(label),
      );
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    meshes.push(mesh);
    scene.add(mesh);
  }
  return { gltf: { scene }, meshes, held: () => [...held] };
}
const ALL = ["Floorの形", "Floorの材質", "Stageの形", "Stageの材質"];

/** 開いた画面。ホイールは、物理演算を使わない方(部屋の画面と同じ)にする。 */
function open() {
  const host = document.createElement("div");
  Object.defineProperties(host, {
    clientWidth: { get: () => screen.width },
    clientHeight: { get: () => screen.height },
  });
  return new IntegratedTableScene(host, () => {}, undefined, true);
}

/** 視点の切り替えが終わるまで描画を進め、最後に描いた scene とカメラを返す。 */
function switchView(scene: IntegratedTableScene, focus: "table" | "board" | "wheel" | "result") {
  const render = vi.spyOn(scene.renderer, "render");
  let completed = false;
  scene.setCameraFocus(focus, () => (completed = true));
  const later = performance.now() + 10_000;
  for (const frame of frames.splice(0)) frame(later);
  assert.ok(completed, `${focus} の視点への切り替えが終わらない`);
  const call = render.mock.calls.at(-1);
  assert.ok(call, "描いていない");
  render.mockRestore();
  return { drawn: call[0], camera: call[1] };
}

const rootOf = (object: THREE.Object3D): THREE.Object3D =>
  object.parent ? rootOf(object.parent) : object;

const near = (actual: readonly number[], expected: readonly number[], label: string) =>
  assert.ok(
    actual.every((value, i) => Math.abs(value - expected[i]!) < 1e-6),
    `${label} が ${actual.join(", ")}(期待値 ${expected.join(", ")})`,
  );

/** カメラが `target` を向いているか。 */
function assertLooksAt(camera: THREE.Camera, target: THREE.Vector3, label: string) {
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  near(
    forward.toArray(),
    target.clone().sub(camera.position).normalize().toArray(),
    `${label}の向き`,
  );
}

test("ROULETTEの部屋を読み込めなくても、卓の準備は成功し、視点を切り替えられる", async () => {
  const table = new THREE.Group();
  models.results.set(TABLE, async () => ({ scene: table }));
  models.results.set(ROOM, () => Promise.reject(new Error("部屋を読み込めない")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const scene = open();
  await scene.ready;
  await vi.waitFor(() => assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない"));
  assert.equal(table.parent, scene.scene, "卓が scene にない");
  const { camera } = switchView(scene, "board");
  near(camera.position.toArray(), [0.4, 2.25, 0.06], "BET盤の視点の位置");
  scene.dispose();
});

test("ROULETTEの読み込んだ部屋は、卓の3D画面の scene に、卓と一緒に入る", async () => {
  const room = fakeRoom();
  const table = new THREE.Group();
  models.results.set(TABLE, async () => ({ scene: table }));
  models.results.set(ROOM, async () => room.gltf);
  const scene = open();
  await scene.ready;
  assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない");
  await vi.waitFor(() => {
    for (const mesh of room.meshes)
      assert.equal(rootOf(mesh), rootOf(table), `${mesh.name} が卓の scene に入っていない`);
  });
  assert.equal(rootOf(table), scene.scene);
  scene.dispose();
});

test("ROULETTEの画面を閉じると、読み込みの途中でも、部屋の形と材質を解放する", async () => {
  // 読み込みが終わってから閉じる。
  const loaded = fakeRoom();
  models.results.set(ROOM, async () => loaded.gltf);
  const first = open();
  await first.ready;
  assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない");
  await vi.waitFor(() => assert.equal(rootOf(loaded.meshes[0]!), first.scene));
  assert.deepEqual(loaded.held(), ALL, "開いている間に解放している");
  first.dispose();
  assert.deepEqual(loaded.held(), [], "閉じても解放していない");

  // 部屋の読み込みが終わる前に閉じる。
  const late = fakeRoom();
  let finish = () => {};
  models.requested.length = 0;
  models.results.set(ROOM, () => new Promise((resolve) => (finish = () => resolve(late.gltf))));
  const second = open();
  await second.ready;
  assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない");
  second.dispose();
  finish();
  await vi.waitFor(() =>
    assert.deepEqual(late.held(), [], "読み込みの途中で閉じると解放していない"),
  );
});

test("ROULETTEの卓全体の視点に切り替え終わると、カメラの位置と画角は完成イメージの視点の値になる", async () => {
  const { tableViewPose } = (await import(
    /* @vite-ignore */ TABLE_CAMERA
  )) as typeof import("../../src/games/roulette/scene/table-camera.ts");
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
  ] as const) {
    Object.assign(screen, { width, height });
    const scene = open();
    await scene.ready;
    // 別の視点から卓全体へ切り替える。
    switchView(scene, "board");
    const { camera } = switchView(scene, "table");
    const pose = tableViewPose(width / height);
    const label = `${width}×${height} の卓全体の視点`;
    assert.ok(camera instanceof THREE.PerspectiveCamera);
    near(
      camera.position.toArray(),
      [pose.position.x, pose.position.y, pose.position.z],
      `${label}の位置`,
    );
    near([camera.fov], [pose.fov], `${label}の画角`);
    // 画角の値だけでなく、描くのに使う投影にも反映されていることを確かめる。
    near(
      [camera.projectionMatrix.elements[5]!],
      [1 / Math.tan((pose.fov * Math.PI) / 360)],
      `${label}の投影`,
    );
    assertLooksAt(camera, new THREE.Vector3(pose.target.x, pose.target.y, pose.target.z), label);
    scene.dispose();
  }
});

test("ROULETTEのBET盤とホイールの視点は、切り替え終わると今の値になる", async () => {
  const scene = open();
  await scene.ready;

  const board = switchView(scene, "board").camera;
  assert.ok(board instanceof THREE.PerspectiveCamera);
  near(board.position.toArray(), [0.4, 2.25, 0.06], "BET盤の視点の位置");
  near([board.fov], [38], "BET盤の視点の画角");
  near([board.projectionMatrix.elements[5]!], [1 / Math.tan((19 * Math.PI) / 180)], "BET盤の投影");
  assertLooksAt(board, new THREE.Vector3(0.4, 0, 0.06), "BET盤の視点");
  near(board.up.toArray(), [0, 0, -1], "BET盤の視点の上");

  // ホイールは、真上から平行に映す。
  const wheel = switchView(scene, "wheel").camera;
  assert.ok(wheel instanceof THREE.OrthographicCamera);
  near(wheel.position.toArray(), [-0.89, 1.72, 0], "ホイールの視点の位置");
  near([wheel.top], [wheelGeometry.outerRadius / 0.9], "ホイールの視点の映る高さ");
  assertLooksAt(wheel, new THREE.Vector3(-0.89, 0.074, 0), "ホイールの視点");
  scene.dispose();
});

test("ROULETTEのホイールの視点で、ウィール全体が画面に入る", async () => {
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [1024, 768],
    [1024, 1024],
    [768, 1024],
  ] as const) {
    Object.assign(screen, { width, height });
    const scene = open();
    await scene.ready;
    const { camera } = switchView(scene, "wheel");
    camera.updateMatrixWorld();
    const center = scene.wheel.root.position;
    // 外側の縁の上端の一周。GLB の外径と寸法の一致は roulette-model-shape.test.ts で確かめる。
    for (let degree = 0; degree < 360; degree += 5) {
      const angle = THREE.MathUtils.degToRad(degree);
      const point = new THREE.Vector3(
        center.x + wheelGeometry.outerRadius * Math.cos(angle),
        center.y + wheelGeometry.trackWallTop,
        center.z + wheelGeometry.outerRadius * Math.sin(angle),
      ).project(camera);
      assert.ok(
        Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z < 1,
        `${width}×${height} の ${degree}度で、ウィールが画面の外に出る`,
      );
    }
    scene.dispose();
  }
});

test("ROULETTEの結果の視点に切り替え終わると、カメラはボールを向き、位置と画角は結果の視点の値になる", async () => {
  const { resultViewPose } = (await import(
    /* @vite-ignore */ TABLE_CAMERA
  )) as typeof import("../../src/games/roulette/scene/table-camera.ts");
  const scene = open();
  await scene.ready;
  const pose = resultViewPose(scene.wheel.resultBallWorldPosition(new THREE.Vector3()));
  const { camera } = switchView(scene, "result");
  assert.ok(camera instanceof THREE.PerspectiveCamera);
  near(
    camera.position.toArray(),
    [pose.position.x, pose.position.y, pose.position.z],
    "結果の視点の位置",
  );
  near([camera.fov], [pose.fov], "結果の視点の画角");
  near(
    [camera.projectionMatrix.elements[5]!],
    [1 / Math.tan((pose.fov * Math.PI) / 360)],
    "結果の視点の投影",
  );
  assertLooksAt(
    camera,
    new THREE.Vector3(pose.target.x, pose.target.y, pose.target.z),
    "結果の視点",
  );
  scene.dispose();
});
