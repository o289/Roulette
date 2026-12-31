// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import * as THREE from "three";
import { trayStacks } from "../../src/games/grand-seven/scene/chip-layout.ts";
import { pileSpot } from "../../src/games/grand-seven/scene/layout.ts";
import { GrandSevenTableScene } from "../../src/games/grand-seven/scene/table-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓の3D画面が部屋をどう扱うかを確かめる。

const ROOM = "/grand-seven/room.glb";

/** モデルの読み込みの代わり。URLごとに結果を決め、読み込んだURLを残す。 */
const models = vi.hoisted(() => ({
  requested: [] as string[],
  results: new Map<string, () => Promise<unknown>>(),
}));

/** 札の山と、チップの並べ方の代わりが受けた値。 */
const laid = vi.hoisted(() => ({
  /** 山の置き場所と、見せている枚数。本番と同じく、作った直後は上限の枚数。 */
  piles: [] as { object: { position: { x: number; z: number } }; count: number }[],
  /** 最後に並べたチップ。 */
  stacks: [] as { chips: readonly { location: string }[] }[],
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
    traverse() {}
    dispose() {}
  },
}));
vi.mock("../../src/games/grand-seven/scene/card-visual.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createGrandSevenCards: async () => ({
      create: () => ({ object: new Group(), setGray: nothing, showSides: nothing, dispose() {} }),
      createPile: (limit: number) => {
        const pile = { object: new Group(), count: limit };
        laid.piles.push(pile);
        return {
          object: pile.object,
          setCount: (count: number) => {
            pile.count = count;
          },
          height: () => 0,
          dispose: nothing,
        };
      },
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
      replaceLayout: (_group: unknown, stacks: typeof laid.stacks) => {
        laid.stacks = [...stacks];
      },
      releaseLayout: nothing,
      dispose: nothing,
    }),
  };
});

beforeEach(() => {
  models.requested.length = 0;
  models.results.clear();
  laid.piles.length = 0;
  laid.stacks = [];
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
  vi.restoreAllMocks();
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

/** 状態を届けずに卓の3D画面を開き、読み込みの後の描画まで進める。 */
async function openWithoutState() {
  const room = fakeRoom();
  const table = new THREE.Group();
  let finish = () => {};
  models.results.set(ROOM, () => new Promise((resolve) => (finish = () => resolve(room.gltf))));
  models.results.set("/grand-seven/table.glb", async () => ({ scene: table }));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  const flush = () => frames.splice(0).forEach((frame) => frame(performance.now()));
  const render = vi.spyOn(THREE.WebGLRenderer.prototype, "render");

  const scene = open();
  await vi.waitFor(() => assert.ok(models.requested.includes(ROOM), "部屋を読み込んでいない"));
  // 開いた直後の描画は、読み込みの前に済ませる。
  flush();
  render.mockClear();
  finish();
  await scene.ready;
  flush();
  return { scene, room, table, frames, render };
}

test("状態が届く前でも、読み込みが終わると卓と部屋を描く", async () => {
  const { scene, room, table, render } = await openWithoutState();
  assert.ok(render.mock.calls.length > 0, "読み込みが終わった後に描いていない");
  const drawn = render.mock.calls.at(-1)![0];
  assert.equal(room.gltf.scene.parent, drawn, "描いた scene に部屋がない");
  assert.equal(table.parent, drawn, "描いた scene に卓がない");
  scene.dispose();
});

test("GRAND SEVEN の待機画面の卓には、山札とトレイのチップがあり、捨て札はなく、描いた後は次の描画を予約しない", async () => {
  const { scene, frames } = await openWithoutState();
  const locations = (stacks: typeof laid.stacks) => stacks.map(({ chips }) => chips[0]?.location);
  assert.deepEqual(
    locations(laid.stacks),
    locations(trayStacks()),
    "トレイのチップだけが並んでいない",
  );
  const count = (name: Parameters<typeof pileSpot>[0]) => {
    const spot = pileSpot(name);
    const pile = laid.piles.find(
      ({ object }) => object.position.x === spot.x && object.position.z === spot.z,
    );
    assert.ok(pile, `${name} の山がない`);
    return pile.count;
  };
  assert.ok(count("dealerDeck") >= 1, "ディーラーの山札がない");
  assert.ok(count("playerDeck") >= 1, "プレイヤーの山札がない");
  assert.equal(count("discard"), 0, "捨て札がある");
  assert.equal(frames.length, 0, "次の描画を予約している");
  scene.dispose();
});
