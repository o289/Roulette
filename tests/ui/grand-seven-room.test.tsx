// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import * as THREE from "three";
import { GrandSevenTableScene } from "../../src/games/grand-seven/scene/table-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓の3D画面が部屋をどう扱うかを確かめる。

const ROOM = "/grand-seven/room.glb";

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
      setPixelRatio() {}
      setSize() {}
      render() {}
      dispose() {}
      forceContextLoss() {}
    },
    PMREMGenerator: class {
      fromScene = () => ({ texture: null, dispose() {} });
      dispose() {}
    },
  };
});
vi.mock("three/addons/environments/RoomEnvironment.js", () => ({
  RoomEnvironment: class {
    dispose() {}
  },
}));
vi.mock("../../src/games/grand-seven/scene/card-visual.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createGrandSevenCards: async () => ({
      create: () => ({ object: new Group(), setGray: nothing, showSides: nothing, dispose() {} }),
      createPile: () => ({
        object: new Group(),
        setCount: nothing,
        height: () => 0,
        dispose: nothing,
      }),
      dispose: nothing,
    }),
  };
});
vi.mock("../../src/games/common/scene/chip-scene.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createChipVisualFactory: () => ({
      ready: Promise.resolve(true),
      setRenderer: nothing,
      createLayout: () => new Group(),
      replaceLayout: nothing,
      releaseLayout: nothing,
      dispose: nothing,
    }),
  };
});

beforeEach(() => {
  models.requested.length = 0;
  models.results.clear();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** 形と材質が2つずつある部屋と、まだ解放していないものの名前。 */
function fakeRoom() {
  const scene = new THREE.Group();
  const held = new Set<string>();
  for (const name of ["床", "灯籠"]) {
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
    scene.add(new THREE.Mesh(geometry, material));
  }
  return { gltf: { scene }, held: () => [...held] };
}

const open = () => new GrandSevenTableScene(document.createElement("div"));
const ALL = ["床の形", "床の材質", "灯籠の形", "灯籠の材質"];

test("部屋のモデルを読み込めないと、卓の3D画面の準備が失敗する", async () => {
  models.results.set(ROOM, () => Promise.reject(new Error("部屋を読み込めない")));
  const scene = open();
  await assert.rejects(scene.ready);
  scene.dispose();
});

test("画面を閉じると、読み込みの途中でも、部屋の形と材質を解放する", async () => {
  // 読み込みが終わってから閉じる。
  const loaded = fakeRoom();
  models.results.set(ROOM, async () => loaded.gltf);
  const first = open();
  await first.ready;
  assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない");
  assert.deepEqual(loaded.held(), ALL, "開いている間に解放している");
  first.dispose();
  assert.deepEqual(loaded.held(), [], "閉じても解放していない");

  // 部屋の読み込みが終わる前に閉じる。
  const late = fakeRoom();
  let finish = () => {};
  models.requested.length = 0;
  models.results.set(ROOM, () => new Promise((resolve) => (finish = () => resolve(late.gltf))));
  const second = open();
  await vi.waitFor(() => assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない"));
  second.dispose();
  finish();
  await second.ready;
  await vi.waitFor(() =>
    assert.deepEqual(late.held(), [], "読み込みの途中で閉じると解放していない"),
  );
});

test("読み込んだ部屋は、卓の3D画面の scene に、卓と一緒に入る", async () => {
  const room = fakeRoom();
  const table = new THREE.Group();
  models.results.set(ROOM, async () => room.gltf);
  models.results.set("/grand-seven/table.glb", async () => ({ scene: table }));
  const scene = open();
  await scene.ready;
  assert.ok(room.gltf.scene.parent instanceof THREE.Scene, "部屋が scene に入っていない");
  assert.equal(room.gltf.scene.parent, table.parent, "部屋と卓の scene が違う");
  scene.dispose();
});
