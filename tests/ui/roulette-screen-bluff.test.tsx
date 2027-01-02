// @vitest-environment jsdom
// ROULETTE の画面の、BLUFFと精算と知らせの受け取りを守るテスト(#245)。
import assert from "node:assert/strict";
import { act, fireEvent, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { DEFAULT_GAME_SETTINGS, selectGameMode } from "../../shared/games/roulette/settings.ts";
import { RESULT_REVEAL_MS } from "../../shared/round-timing.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import {
  setHidden,
  PLAYER,
  match,
  roomState,
  bet,
  openTable,
  button,
  noButton,
  addCoin,
  board,
  click,
  useRouletteScreenTest,
} from "./helpers/roulette-screen.tsx";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { RoomListener } from "../../src/game/use-room-session.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useRouletteScreenTest();

const voting = (changes: Record<string, unknown> = {}) =>
  roomState({
    owner: "blue",
    role: "participant",
    round: { id: 1, phase: "bluffVoting", number: 17 },
    npcs: { red: { number: 1, preference: "random" } },
    deathmatch: match(),
    bluff: {
      stage: "voting",
      since: 0,
      confirmed: [],
      evidence: [
        { owner: "red", stake: 100, payout: 0, bets: [] },
        { owner: "blue", stake: 100, payout: 0, bets: [] },
      ],
    },
    ...changes,
  });

test("BLUFFの投票には当選番号、自分の席、NPCの名前が出て、選んだ投票を送る", async () => {
  const table = await openTable(voting());
  const panel = screen.getByRole("region", { name: "BLUFF 投票" });
  assert.match(panel.textContent!, /当選 17/);
  assert.match(panel.textContent!, /PLAYER 02（自分）/);
  assert.ok(noButton("投票受付を終了"));
  await click("NPC 01に投票");
  assert.deepEqual(table.send.mock.calls, [[{ type: "selectBluffVote", choice: "red" }]]);
});

test("BLUFFの投票は、返事を待つ間は押せず、失敗の知らせを出す", async () => {
  await openTable(voting(), { roomPending: true, roomStatus: "操作を反映できませんでした" });
  assert.equal(button("NPC 01に投票").disabled, true);
  assert.equal(screen.getByRole("alert").textContent, "操作を反映できませんでした");
});

test("BLUFFで脱落した人には、投票のボタンがない", async () => {
  await openTable(
    voting({
      deathmatch: match({ players: { red: PLAYER, blue: { ...PLAYER, eliminated: true } } }),
    }),
  );
  assert.ok(noButton("投票を確定"));
});

test("BLUFFの回転中の当たり目には、推理の投票を含まないと添える", async () => {
  await openTable(
    roomState({
      round: { id: 1, phase: "spinning" },
      bets: [bet()],
      room: { phase: "playing", settings: selectGameMode(undefined, BLUFF) },
    }),
  );
  assert.ok(screen.getByText("推理の投票による増減は含みません。"));
});

test("BLUFFのうそつきの受付中は、盤の当選番号を光らせる", async () => {
  const table = await openTable(roomState());
  const setSecretPocket = vi.fn();
  Object.assign(table.scene(), { setSecretPocket });
  await table.update(roomState({ bluff: { stage: "betting", pocket: 17 } }));
  assert.deepEqual(setSecretPocket.mock.calls.at(-1), [17]);
});

const settling = (changes: Record<string, unknown> = {}) =>
  roomState({
    round: { id: 1, phase: "settling", number: 17 },
    settlement: { winning: [], losing: [] },
    holdings: { red: 4_321, blue: 1_000, green: 500 },
    players: ["red", "blue", "green"],
    npcs: { blue: { number: 1, preference: "random" } },
    owner: "green",
    ...changes,
  });

const summary = () => screen.queryByRole("status", { name: "精算表" });

test("精算表には、参加者の名前、自分の行、手持ちが出て、待機に戻ると消える", async () => {
  const table = await openTable(settling());
  const rows = [...summary()!.querySelectorAll("tbody tr")];
  assert.equal(rows.length, 3);
  assert.match(summary()!.textContent!, /NPC 01/);
  assert.match(summary()!.textContent!, /4,321/);
  const own = rows.find((row) => row.textContent!.includes("あなた"))!;
  assert.match(own.textContent!, /500/);
  await table.update(
    roomState({ room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS }, owner: "green" }),
  );
  assert.ok(!summary());
});

test("BLUFFの精算では、精算表を出さない", async () => {
  await openTable(
    settling({ room: { phase: "playing", settings: selectGameMode(undefined, BLUFF) } }),
  );
  assert.ok(!summary());
});

test("裏のタブで精算の段階になると、演出をせずに完了を知らせる", async () => {
  setHidden(true);
  const table = await openTable(settling());
  assert.equal(table.scene().playSettlement.mock.calls.length, 0);
  assert.deepEqual(table.completeSettlement.mock.calls, [[1]]);
});

const playbackError = "コイン演出を再生できませんでした";
const notify = (listener: RoomListener, changes: Record<string, unknown> = {}) =>
  act(async () =>
    listener.state({
      kind: "state",
      betting: false,
      clearSelection: false,
      state: { owner: "red" },
      ...changes,
    } as unknown as Parameters<RoomListener["state"]>[0]),
  );
const frame = { elapsed: 1, spinning: true } as unknown as NonNullable<RoomSnapshot["wheel"]>;

test("ホイールのコマが届くと、3Dの卓へ渡す", async () => {
  const table = await openTable(roomState());
  const wheel = table.scene().wheelFlow;
  await act(async () => table.listener().wheel(frame));
  assert.deepEqual(wheel.receive.mock.calls, [[frame]]);
});

test("ホイールの値を持つ状態が届くと、3Dの卓に出す", async () => {
  const table = await openTable(roomState());
  const wheel = table.scene().wheelFlow;
  await notify(table.listener(), { betting: true, state: { owner: "red", wheel: frame } });
  assert.deepEqual(wheel.show.mock.calls, [[frame]]);
});

test("切断すると、ホイールを止めてドラッグを取り消し、指を離しても送らない", async () => {
  const table = await openTable(roomState());
  const wheel = table.scene().wheelFlow;
  fireEvent.click(addCoin());
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => table.listener().disconnect());
  assert.equal(wheel.pause.mock.calls.length, 1);
  assert.equal(table.scene().cancelBoardDrag.mock.calls.length, 1);
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  assert.equal(table.send.mock.calls.length, 0);
});

test("直前のホイールのコマがある時に3Dの卓を作ると、そのコマを出す", async () => {
  const table = await openTable(roomState(), { lastWheelFrame: { current: frame } });
  assert.deepEqual(table.scene().wheelFlow.show.mock.calls, [[frame]]);
});

test("次の受付の知らせで、精算の演出のエラーの文が消える", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  tableScene.settlement = () => Promise.reject(new Error("再生に失敗"));
  const table = await openTable(settling());
  const status = () => document.querySelector(".integrated-feedback")!.textContent!;
  assert.ok(status().includes(playbackError));
  await notify(table.listener(), { betting: true });
  assert.ok(!status().includes(playbackError));
});

test("次の受付の知らせの後は、同じ番号の回の精算の演出も再生する", async () => {
  const table = await openTable(settling());
  await table.update(roomState());
  await notify(table.listener(), { betting: true });
  await table.update(settling());
  assert.equal(table.scene().playSettlement.mock.calls.length, 2);
});

test("次の受付の知らせの後は、同じ番号の回の当選番号の演出も出す", async () => {
  vi.useFakeTimers();
  try {
    const result = roomState({ round: { id: 1, phase: "result", number: 17 } });
    const table = await openTable(result);
    await act(() => vi.advanceTimersByTimeAsync(RESULT_REVEAL_MS + 100));
    await table.update(roomState());
    await notify(table.listener(), { betting: true });
    await table.update(result);
    assert.ok(screen.getByTestId("result-reveal"));
  } finally {
    vi.useRealTimers();
  }
});

test("演出の途中で接続が替わっても、完了は始めた時の接続へ1回だけ送る", async () => {
  let finish!: () => void;
  tableScene.settlement = () => new Promise<void>((resolve) => (finish = resolve));
  const first = { completeSettlement: vi.fn() };
  const second = { completeSettlement: vi.fn() };
  // 画面を開いた時はまだ接続がなく、後から入る。
  const connection: { current: typeof first | null } = { current: null };
  const table = await openTable(roomState(), { connection });
  connection.current = first;
  // 精算表を出すと完了が後になるので、手持ちを届けない。
  await table.update(settling({ holdings: undefined }));
  connection.current = second;
  await act(async () => finish());
  assert.deepEqual(first.completeSettlement.mock.calls, [[1]]);
  assert.equal(second.completeSettlement.mock.calls.length, 0);
});
