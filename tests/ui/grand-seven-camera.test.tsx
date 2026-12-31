// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenEvent } from "../../shared/games/grand-seven/events.ts";
import { resetServerClock } from "../../src/network/server-clock.ts";
import { card, player, publicState, step } from "../helpers/grand-seven-state.ts";
import {
  GrandSevenTableScene,
  type SeatAnchors,
} from "../../src/games/grand-seven/scene/table-scene.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓の視点を、知らせる席の位置で確かめる。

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
vi.mock("three/addons/loaders/GLTFLoader.js", async () => {
  const { Group } = await import("three");
  return {
    GLTFLoader: class {
      loadAsync = async () => ({ scene: new Group() });
    },
  };
});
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

const START = 1_000_000;
let frames: FrameRequestCallback[] = [];
let now = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  resetServerClock();
  frames = [];
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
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
  resetServerClock();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** `ms` の間、画面の描き直しを進める。 */
function advance(ms: number) {
  for (let passed = 0; passed < ms; passed += 50) {
    now += 50;
    vi.setSystemTime(Date.now() + 50);
    for (const callback of frames.splice(0)) callback(now);
  }
}

test("相手の BUST の次が自分の番の時、演出が終わるまで自分の席へ寄らない", async () => {
  const seen: SeatAnchors[] = [];
  const host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1280 }, clientHeight: { value: 720 } });
  const scene = new GrandSevenTableScene(host, { onAnchors: (anchors) => seen.push(anchors) });
  await scene.ready;

  const bustCard = card("c2", "n07");
  const before = publicState({ me: "red", active: "blue" });
  const event: GrandSevenEvent = {
    type: "draw",
    to: "blue",
    source: "turn",
    card: bustCard,
    result: "bust",
  };
  // 通知の状態は、出来事を適用した後の形(番は、もう自分)。
  const after = publicState({
    me: "red",
    active: "red",
    players: [player("red"), player("blue", { status: "bust", bustCard }), player("green")],
    step: step(1, event, START + 1_000),
  });
  scene.setView(before);
  advance(1_000);
  const overview = seen.at(-1);

  scene.play(after, after.step!);
  advance(grandSevenEffectMs(event) - 100);
  assert.deepEqual(seen.at(-1), overview, "演出の間は、卓の全体のまま");

  scene.setView(after);
  advance(1_000);
  assert.notDeepEqual(seen.at(-1), overview, "演出の後は、自分の席へ寄る");
  scene.dispose();
});
