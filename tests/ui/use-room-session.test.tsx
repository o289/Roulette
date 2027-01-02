// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, renderHook } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { useRoomSession } from "../../src/game/use-room-session.ts";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

type State = Extract<RoomMessage, { type: "state" }>;

const snapshot = (id = 2) =>
  ({
    owner: "red",
    round: { id, phase: "open" },
    wheel: null,
    room: null,
  }) as unknown as RoomSnapshot;
const state = (accepted?: State["accepted"]) =>
  ({ type: "state", state: snapshot(), accepted }) as State;
const frame = (finished: boolean) =>
  ({ finished }) as unknown as NonNullable<RoomSnapshot["wheel"]>;

/** 入室済みの接続の代わり。知らせと切断を、テストから起こす。 */
function setup() {
  let notify!: (message: RoomMessage) => void;
  let drop!: () => void;
  const send = vi.fn(() => true);
  const entry = {
    roomId: "ABC123",
    connection: { send },
    subscribe: (onMessage: typeof notify, onDisconnect: typeof drop) => {
      notify = onMessage;
      drop = onDisconnect;
      return () => {};
    },
  } as unknown as EnteredRoom;
  const hook = renderHook(() => useRoomSession({ entry }));
  const receive = (message: RoomMessage) => act(() => notify(message));
  return { hook, send, receive, disconnect: () => act(() => drop()) };
}

test("設定の保存は、反映の返事が来たら成功になる", async () => {
  const { hook, send, receive } = setup();
  receive(state());
  let saved!: Promise<boolean>;
  act(() => {
    saved = hook.result.current.saveSettings(DEFAULT_GAME_SETTINGS);
  });
  assert.deepEqual(send.mock.calls[0], [
    { type: "updateSelectedGameSettings", gameId: "roulette", settings: DEFAULT_GAME_SETTINGS },
    2,
  ]);
  assert.equal(hook.result.current.roomPending, true);
  let settled = false;
  void saved.then(() => (settled = true));
  receive(state());
  receive(state("place"));
  await act(async () => {});
  assert.equal(settled, false);
  receive(state("updateSelectedGameSettings"));
  assert.equal(await saved, true);
  assert.equal(hook.result.current.roomPending, false);
});

test("設定の保存は、送れない時、エラーの時、切断の時は失敗になる", async () => {
  const { hook, receive, disconnect } = setup();
  assert.equal(await hook.result.current.saveSettings(DEFAULT_GAME_SETTINGS), false);
  receive(state());
  let saved!: Promise<boolean>;
  act(() => {
    saved = hook.result.current.saveSettings(DEFAULT_GAME_SETTINGS);
  });
  receive({ type: "error", code: "rejected" } as RoomMessage);
  assert.equal(await saved, false);
  assert.equal(hook.result.current.roomStatus, "操作を反映できませんでした");
  assert.equal(hook.result.current.roomPending, false);
  act(() => {
    saved = hook.result.current.saveSettings(DEFAULT_GAME_SETTINGS);
  });
  disconnect();
  assert.equal(await saved, false);
  assert.equal(hook.result.current.roomPending, false);
});

test("設定の保存中に画面を閉じると、失敗になる", async () => {
  const { hook, receive } = setup();
  receive(state());
  let saved!: Promise<boolean>;
  act(() => {
    saved = hook.result.current.saveSettings(DEFAULT_GAME_SETTINGS);
  });
  hook.unmount();
  assert.equal(await saved, false);
});

test("部屋の状態を受けると、そのホイールのコマを控える", () => {
  const { hook, receive } = setup();
  receive({ type: "state", state: { ...snapshot(), wheel: frame(true) } } as State);
  assert.deepEqual(hook.result.current.lastWheelFrame.current, frame(true));
  receive(state());
  assert.equal(hook.result.current.lastWheelFrame.current, null);
});

test("ホイールのコマは画面へ配り、着地したコマだけを、同じ回の部屋の状態に入れる", () => {
  const { hook, receive } = setup();
  const wheel = vi.fn();
  hook.result.current.listen({ wheel, state: () => {}, disconnect: () => {} });
  receive(state());
  receive({ type: "wheel", roundId: 2, frame: frame(false) });
  assert.deepEqual(wheel.mock.calls[0], [frame(false)]);
  assert.deepEqual(hook.result.current.lastWheelFrame.current, frame(false));
  assert.equal(hook.result.current.room?.wheel, null);
  receive({ type: "wheel", roundId: 1, frame: frame(true) });
  assert.equal(hook.result.current.room?.wheel, null);
  receive({ type: "wheel", roundId: 2, frame: frame(true) });
  assert.deepEqual(hook.result.current.room?.wheel, frame(true));
});

test("チップの上限と接続の引き継ぎは別々に持ち、返事が来たら上限の表示を消す", () => {
  const { hook, receive } = setup();
  receive(state());
  act(() => void hook.result.current.send({ type: "undo" }));
  assert.equal(hook.result.current.roomPending, true);
  receive({ type: "error", code: "chip_limit" } as RoomMessage);
  assert.equal(hook.result.current.roomPending, false);
  assert.equal(hook.result.current.chipLimited, true);
  assert.equal(hook.result.current.roomStatus, "");
  receive(state());
  assert.equal(hook.result.current.chipLimited, true);
  receive(state("place"));
  assert.equal(hook.result.current.chipLimited, false);
  receive({ type: "error", code: "replaced" } as RoomMessage);
  assert.equal(hook.result.current.replaced, true);
});

test("切断すると、画面に知らせて部屋の状態を消し、再接続中になる", () => {
  const { hook, receive, disconnect } = setup();
  const lost = vi.fn();
  const changed = vi.fn();
  hook.result.current.listen({ wheel: () => {}, state: changed, disconnect: lost });
  receive(state());
  assert.equal(changed.mock.calls.length, 1);
  disconnect();
  assert.equal(lost.mock.calls.length, 1);
  assert.equal(hook.result.current.room, undefined);
  assert.equal(hook.result.current.roomStatus, "再接続中");
});
