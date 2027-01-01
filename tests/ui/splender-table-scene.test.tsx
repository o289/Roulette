// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import * as THREE from "three";
import { SplenderTableScene } from "../../src/games/splender-roulette/table-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓の3D画面が部屋をどう扱うかを確かめる。

const ROOM_DIR = "/splender-roulette/room/";

const models = vi.hoisted(() => ({
  requested: [] as string[],
  rooms: [] as unknown[],
  table: null as unknown,
  failRoom: false,
}));

vi.mock("three/addons/loaders/GLTFLoader.js", async () => {
  const { BoxGeometry, Group, Mesh, MeshBasicMaterial } = await import("three");
  return {
    GLTFLoader: class {
      loadAsync = async (url: string) => {
        models.requested.push(url);
        const scene = new Group();
        if (url.startsWith("/splender-roulette/room/")) {
          if (models.failRoom) throw new Error("部屋を読み込めない");
          scene.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
          models.rooms.push(scene);
        }
        return { scene };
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
// ホイール、卓、札、貴族、宝石、チップの素材。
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
vi.mock("../../src/games/splender-roulette/table-materials.ts", async () => {
  const { Group } = await import("three");
  return {
    loadSplenderTableModel: async () => {
      const model = new Group();
      models.table = model;
      return { model, dispose() {} };
    },
  };
});
vi.mock("../../src/games/splender-roulette/card-visual.ts", async (original) => ({
  ...(await original<typeof import("../../src/games/splender-roulette/card-visual.ts")>()),
  loadCardVisuals: async () => ({ dispose() {} }),
}));
vi.mock("../../src/games/splender-roulette/noble-visual.ts", async (original) => ({
  ...(await original<typeof import("../../src/games/splender-roulette/noble-visual.ts")>()),
  loadNobleVisuals: async () => ({ dispose() {} }),
}));
vi.mock("../../src/games/splender-roulette/gem-chip.ts", async (original) => ({
  ...(await original<typeof import("../../src/games/splender-roulette/gem-chip.ts")>()),
  loadGemChipVisuals: async () => ({ setRefractive() {}, dispose() {} }),
  createGemBoardVisuals: () => ({ replaceLayout() {} }),
}));
vi.mock("../../src/games/splender-roulette/table-market.ts", async () => {
  const { Group } = await import("three");
  return {
    buildGemTrays: () => ({ group: new Group(), dispose() {} }),
    buildTableMarket: async () => ({
      root: new Group(),
      pickables: new Group(),
      highlightNoble() {},
      dispose() {},
    }),
  };
});
vi.mock("../../src/games/common/board/board-print.ts", async () => {
  const { Texture } = await import("three");
  return { applyBoardPrint: () => new Texture(), applyFeltBoardPrint: () => new Texture() };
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

beforeEach(() => {
  models.requested.length = 0;
  models.rooms.length = 0;
  models.table = null;
  models.failRoom = false;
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

const DATA = { cards: [[], [], []], nobles: [] };
const rootOf = (object: THREE.Object3D): THREE.Object3D =>
  object.parent ? rootOf(object.parent) : object;

test("SPLENDERの3D画面は、指定された景色の部屋だけを読み込み、卓と一緒に置く", async () => {
  for (const area of ["day", "dusk", "night"] as const) {
    models.requested.length = 0;
    models.rooms.length = 0;
    const scene = new SplenderTableScene(
      document.createElement("div"),
      DATA,
      () => {},
      () => {},
      true,
      true,
      area,
    );
    await scene.ready;
    assert.deepEqual(
      models.requested.filter((url) => url.startsWith(ROOM_DIR)),
      [`${ROOM_DIR}${area}.glb`],
    );
    const room = models.rooms[0] as THREE.Group;
    assert.equal(rootOf(room), scene.scene, `${area}: 部屋が卓の scene に入っていない`);
    assert.equal(rootOf(models.table as THREE.Group), scene.scene, "卓が scene にない");
    scene.dispose();
  }
});

test("SPLENDERの部屋を読み込めないと、卓の準備は失敗する", async () => {
  models.failRoom = true;
  const scene = new SplenderTableScene(
    document.createElement("div"),
    DATA,
    () => {},
    () => {},
    true,
    true,
  );
  await assert.rejects(scene.ready, /専用室のアセットを読み込めませんでした/);
  assert.ok(
    models.requested.some((url) => url.startsWith(ROOM_DIR)),
    "部屋を読み込んでいない",
  );
  scene.dispose();
});
