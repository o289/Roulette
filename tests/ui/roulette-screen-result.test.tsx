// @vitest-environment jsdom
// ROULETTE の画面の、試合の結果を守るテスト(#245)。
import assert from "node:assert/strict";
import { act, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { MATCH_RESULTS_MS } from "../../shared/round-timing.ts";
import { createReturnGate } from "../../src/games/common/presentation/match-result-actions-model.ts";
import {
  match,
  ranked,
  roomState,
  inGame,
  openTable,
  button,
  noButton,
  click,
  useRouletteScreenTest,
} from "./helpers/roulette-screen.tsx";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useRouletteScreenTest();

const results = (changes: Record<string, unknown> = {}, matchChanges = {}) =>
  roomState({
    round: { id: 1, phase: "finished", number: 17 },
    floor: inGame,
    deathmatch: match({
      result: { kind: "draw", winners: ["red", "blue"] },
      finishedAt: Date.now(),
      ...matchChanges,
    }),
    ...changes,
  });

test("試合の結果は、回が終わってから出し、モード名と統計を表示する", async () => {
  const settings = selectGameMode(undefined, TARGET_RACE);
  const over = results({
    room: { phase: "finished", settings },
    statistics: { maxPayout: 43_210, series: {} },
  });
  const table = await openTable({ ...over, round: { id: 1, phase: "result", number: 17 } });
  assert.ok(!screen.queryByRole("region", { name: "最終結果" }));
  await table.update(over);
  const panel = screen.getByRole("region", { name: "最終結果" });
  assert.match(panel.textContent!, /TARGET RACE/);
  assert.match(panel.textContent!, /43,210/);
});

test("試合に勝った席の人には、勝利の演出が出る", async () => {
  await openTable(results({ owner: "blue" }, { result: { kind: "win", winners: ["blue"] } }));
  assert.ok(screen.getByRole("status", { name: "YOU WIN" }));
});

test("結果の画面で参加者は、ホストの操作を待つ", async () => {
  await openTable(results({ role: "participant" }));
  assert.ok(screen.getByText("ホストの操作を待っています"));
  assert.ok(noButton("ロビーへ戻る"));
});

test("結果の画面の「ロビーへ戻る」は、移動の番号を付けてフロアに戻る命令を送る", async () => {
  const table = await openTable(results({ floor: { ...inGame, transitionId: 7 } }));
  await click("ロビーへ戻る");
  assert.deepEqual(table.send.mock.calls, [[{ type: "returnToFloor", transitionId: 7 }]]);
  assert.equal(table.setRoomStatus.mock.calls.length, 0);
});

test("フロアに戻る命令を送れない時は、再接続を案内する", async () => {
  const table = await openTable(results(), { send: () => false });
  await click("ロビーへ戻る");
  assert.deepEqual(table.setRoomStatus.mock.calls, [["再接続してから待機画面へ戻ってください"]]);
});

test("結果の画面は知らせを表示し、返事を待つ間はボタンを押せない", async () => {
  await openTable(results({}, { competition: ranked() }), {
    roomPending: true,
    roomStatus: "操作を反映できませんでした",
  });
  assert.ok(screen.getByText("操作を反映できませんでした"));
  assert.equal(button("ロビーへ戻る").disabled, true);
  assert.equal(button("再対戦").disabled, true);
});

test("返事を待つ間は、時間切れの自動の戻りを送らない", async () => {
  const table = await openTable(results({}, { finishedAt: Date.now() - MATCH_RESULTS_MS - 1 }), {
    roomPending: true,
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  assert.equal(table.send.mock.calls.length, 0);
});

test("順位戦の結果では再対戦と設定に戻るを送り、順位戦でなければ再対戦がない", async () => {
  const table = await openTable(results());
  assert.ok(noButton("再対戦"));
  await table.update(results({}, { competition: ranked() }));
  await click("再対戦");
  await click("ゲーム設定へ戻る");
  assert.deepEqual(table.send.mock.calls, [[{ type: "rematch" }], [{ type: "returnToSettings" }]]);
});

test("ゲーム画面の外の結果には、設定に戻るがない", async () => {
  const table = await openTable(results());
  assert.ok(button("ゲーム設定へ戻る"));
  await table.update(results({ floor: { phase: "floor", targetGameId: null, transitionId: 2 } }));
  assert.ok(noButton("ゲーム設定へ戻る"));
});

test("再対戦は、人数が足りないと押せない(BLUFFは3人必要)", async () => {
  const competition = ranked();
  const table = await openTable(results({ players: ["red"] }, { competition }));
  assert.equal(button("再対戦").disabled, true);
  await table.update(results({}, { competition }));
  assert.equal(button("再対戦").disabled, false);
  await table.update(
    results(
      { room: { phase: "finished", settings: selectGameMode(undefined, BLUFF) } },
      { competition },
    ),
  );
  assert.equal(button("再対戦").disabled, true);
});

test("「ロビーへ戻る」は、返事が来るまで二重に送らない", async () => {
  const returnGate = createReturnGate();
  const table = await openTable(results(), { returnGate });
  await click("ロビーへ戻る");
  await click("ロビーへ戻る");
  assert.equal(table.send.mock.calls.length, 1);
  // 返事が届いた後は、もう一度送れる。
  returnGate.settle("returnToFloor");
  await click("ロビーへ戻る");
  assert.equal(table.send.mock.calls.length, 2);
});
