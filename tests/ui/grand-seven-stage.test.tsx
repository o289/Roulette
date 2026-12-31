// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenEvent } from "../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { GameViewProps } from "../../src/game/game-client.ts";
import { GrandSevenStage } from "../../src/games/grand-seven/presentation/grand-seven-stage.tsx";
import { GrandSevenGame } from "../../src/games/grand-seven/room.tsx";
import { resetServerClock, syncServerClock } from "../../src/network/server-clock.ts";
import { card, publicState, step } from "../helpers/grand-seven-state.ts";
import { FakeSocket, join, makeState, receive } from "./helpers/grand-seven.tsx";
import { useScreenTest } from "./helpers/screen.ts";

/** 3D画面の代わりが受けた呼び出し。 */
const scene = vi.hoisted(() => ({
  /** "ready" 以外にすると、準備の失敗("reject")か、作る時の例外("throw")になる。 */
  mode: "ready" as "ready" | "reject" | "throw",
  created: 0,
  disposed: 0,
  calls: [] as { name: "setView" | "play"; args: unknown[] }[],
}));

vi.mock("../../src/games/grand-seven/scene/table-scene.ts", () => ({
  GrandSevenTableScene: class {
    readonly ready: Promise<void>;
    constructor() {
      scene.created++;
      if (scene.mode === "throw") throw new Error("3D画面を作れない");
      this.ready =
        scene.mode === "reject" ? Promise.reject(new Error("3Dの準備に失敗")) : Promise.resolve();
      this.ready.catch(() => {});
    }
    setView(...args: unknown[]) {
      scene.calls.push({ name: "setView", args });
    }
    play(...args: unknown[]) {
      scene.calls.push({ name: "play", args });
    }
    stats() {
      return null;
    }
    dispose() {
      scene.disposed++;
    }
  },
}));

useScreenTest();
const START = 1_000_000;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  resetServerClock();
  Object.assign(scene, { mode: "ready", created: 0, disposed: 0, calls: [] });
});
afterEach(() => {
  sessionStorage.clear();
  resetServerClock();
  vi.useRealTimers();
});

const plays = () => scene.calls.filter((call) => call.name === "play");
const freeze: GrandSevenEvent = {
  type: "draw",
  to: "red",
  source: "turn",
  card: card("c1", "freeze"),
  result: "kept",
};
const flipThree: GrandSevenEvent = { type: "flipThreeStart", to: "red" };
const stateAt = (seq: number, event: GrandSevenEvent) =>
  publicState({ step: step(seq, event, Date.now()) });
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const almost = (event: GrandSevenEvent) => grandSevenEffectMs(event) * 0.75;

async function open(state: GrandSevenPublicState) {
  const onReady = vi.fn();
  const onFailure = vi.fn();
  const element = (next: GrandSevenPublicState) => (
    <>
      <p>ほかの画面</p>
      <GrandSevenStage
        state={next}
        onSeatAnchors={() => {}}
        onReady={onReady}
        onFailure={onFailure}
      />
    </>
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(element(state));
  });
  return {
    onReady,
    onFailure,
    unmount: () => view.unmount(),
    update: (next: GrandSevenPublicState) => act(async () => view.rerender(element(next))),
  };
}

test("同じ出来事は、状態が再び届いても2回再生しない", async () => {
  const state = stateAt(1, freeze);
  const stage = await open(state);
  assert.equal(plays().length, 1);
  await wait(500);
  // 通知が届き直すと、中身が同じでも新しいオブジェクトになる。
  await stage.update(structuredClone(state));
  await wait(grandSevenEffectMs(freeze));
  await stage.update(structuredClone(state));
  assert.equal(plays().length, 1);
  assert.equal(scene.created, 1);
  assert.equal(stage.onReady.mock.calls.length, 1);
  assert.equal(stage.onFailure.mock.calls.length, 0);
});

test("次の出来事が来たら、前の演出を最後の形にして切り替える", async () => {
  const first = stateAt(1, freeze);
  const stage = await open(first);
  await wait(almost(freeze));
  assert.ok(screen.queryByText(/追加BET不可/));
  scene.calls.length = 0;
  const second = stateAt(2, flipThree);
  await stage.update(second);
  assert.equal(screen.queryByText(/追加BET不可/), null, "前の文字は残さない");
  // 前の状態の形にそろえてから、次を再生する。
  assert.deepEqual(
    scene.calls.map((call) => call.name),
    ["setView", "play"],
  );
  assert.equal(scene.calls[0]!.args[0], first);
  assert.equal(scene.calls[1]!.args[0], second);
  await wait(almost(flipThree));
  assert.ok(screen.queryByText(/最大3枚/));
});

test("長さを過ぎた出来事で開くと、再生せず最後の形を出す", async () => {
  const state = stateAt(1, freeze);
  // サーバーの時計は端末より進んでいて、演出はもう終わっている。
  syncServerClock(Date.now() + grandSevenEffectMs(freeze) + 1_000);
  await open(state);
  assert.equal(plays().length, 0);
  assert.equal(scene.calls.filter((call) => call.name === "setView").at(-1)?.args[0], state);
  await wait(almost(freeze));
  assert.equal(screen.queryByText(/追加BET不可/), null);
  assert.equal(plays().length, 0);
});

test("文言は、FREEZE が「追加BET不可」、FLIP THREE が「最大3枚」", async () => {
  const stage = await open(stateAt(1, freeze));
  await wait(almost(freeze));
  assert.ok(screen.getByText(/追加BET不可/));
  await wait(grandSevenEffectMs(freeze));
  await stage.update(stateAt(2, flipThree));
  await wait(almost(flipThree));
  assert.ok(screen.getByText(/最大3枚/));
});

test("3D画面を作れなくても、画面は消えず onFailure を呼ぶ", async () => {
  for (const mode of ["reject", "throw"] as const) {
    scene.mode = mode;
    const stage = await open(stateAt(1, freeze));
    await wait(0);
    assert.equal(stage.onFailure.mock.calls.length, 1, mode);
    assert.equal(stage.onReady.mock.calls.length, 0, mode);
    assert.ok(screen.getByText("ほかの画面"));
    stage.unmount();
  }
});

test("画面を閉じると、3D画面を解放し、タイマーを残さない", async () => {
  const stage = await open(stateAt(1, freeze));
  await wait(500);
  assert.equal(scene.created, 1);
  stage.unmount();
  assert.equal(scene.disposed, 1);
  assert.equal(vi.getTimerCount(), 0);
});

test("試合の開始と再戦で、3D画面を作り直さない", async () => {
  FakeSocket.made = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  sessionStorage.setItem("roulette-room:ROOM42", "secret");
  const element = (started: boolean) => {
    const room = {
      owner: "red",
      role: "host",
      host: "red",
      players: ["red", "blue"],
      round: { id: 1, phase: "open" },
      room: { phase: "waiting", settings: { mode: "simple" } },
      floor: {
        phase: "game",
        transitionId: 1,
        targetGameId: "grand-seven",
        status: "ready",
        required: [],
        ready: [],
        started,
      },
    } as unknown as RoomSnapshot;
    const props = {
      session: { room, roomPending: false, roomStatus: "", send: () => true, saveSettings() {} },
      lobby: {
        roomId: "ROOM42",
        inviteUrl: "",
        leaveError: false,
        onInvite() {},
        onLeave() {},
        renderFloor: () => null,
      },
      reportScene() {},
      memory: {},
    } as unknown as GameViewProps;
    return <GrandSevenGame {...props} />;
  };
  /** 各時点の [3D画面を作った回数, 解放した回数]。 */
  const counts: [number, number][] = [];
  const record = () => counts.push([scene.created, scene.disposed]);

  let view!: ReturnType<typeof render>;
  await act(async () => void (view = render(element(false))));
  record(); // 待機
  await act(async () => view.rerender(element(true)));
  await join();
  await receive(makeState());
  record(); // 試合の開始
  await receive(makeState({ phase: "finished" }));
  record(); // 試合の終了
  await receive(makeState({ gameId: "match-2" }));
  record(); // 再戦
  assert.deepEqual(counts, [
    [1, 0],
    [1, 0],
    [1, 0],
    [1, 0],
  ]);
  view.unmount();
});
