// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, screen, within } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { MATCH_OUTCOME_MS } from "../../shared/round-timing.ts";
import {
  advance,
  amount,
  button,
  click,
  commands,
  FakeSocket,
  fields,
  makeState,
  openMatch,
  player,
  receive,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();

/**
 * 2人が同順位の1位、1人が3位で終わった状態。自分(AOI)が勝つか、負けるかを選ぶ。
 * 1億以上の値は、最終結果でも省略しないことの確認に使う。
 */
function finished({ lose = false } = {}) {
  const now = Date.now();
  return makeState({
    phase: "finished",
    round: 7,
    active: null,
    deadline: null,
    finishedAt: now,
    step: {
      seq: 90,
      startedAt: now,
      event: { type: "finished", winners: lose ? ["blue", "green"] : ["red", "blue"] },
    },
    players: [
      lose
        ? player("red", "AOI", { balance: 800, totalBet: 9_876, rank: 3 })
        : player("red", "AOI", { balance: 12_345_678_901, totalBet: 456_789_123, rank: 1 }),
      player("blue", "MIDORI", { balance: 12_345_678_901, totalBet: 456_789_123, rank: 1 }),
      lose
        ? player("green", "KAEDE", { balance: 12_345_678_901, totalBet: 456_789_123, rank: 1 })
        : player("green", "KAEDE", { balance: 800, totalBet: 9_876, rank: 3 }),
    ],
    mine: { pendingBet: 0, canBet: false, maxBet: 0, canDraw: false, canCashOut: false },
  });
}

test("試合が終わると勝敗と順位の表(所持、累計BET)を出し、同順位は同じ順位になる", async () => {
  // 試合中の画面に終了が届いたら、待たずに勝敗を出す。
  await openMatch(makeState());
  await receive(finished());
  assert.ok(screen.getByRole("status", { name: "YOU WIN" }));
  await advance(MATCH_OUTCOME_MS);
  const result = screen.getByRole("region", { name: "最終結果" });
  for (const [name, rank, balance, totalBet] of [
    ["AOI", "1", "12,345,678,901", "456,789,123"],
    ["MIDORI", "1", "12,345,678,901", "456,789,123"],
    ["KAEDE", "3", "800", "9,876"],
  ] as const) {
    const row = within(result)
      .getAllByRole("row")
      .find((element) => element.textContent!.includes(name))!;
    const cells = fields(row);
    assert.equal(cells[0], rank, `${name}の順位`);
    for (const value of [balance, totalBet])
      assert.ok(
        cells.some((cell) => amount(value).test(cell)),
        `${name}の${value}`,
      );
  }

  cleanup();
  await openMatch(makeState());
  await receive(finished({ lose: true }));
  assert.ok(screen.getByRole("status", { name: "YOU LOSE" }));
  assert.equal(screen.queryByRole("status", { name: "YOU WIN" }), null);
});

test("ホストは再戦とロビーへ戻るを選べ、参加者は待つだけになる", async () => {
  const host = await openMatch(finished());
  await advance(MATCH_OUTCOME_MS);
  await click(button("再対戦"));
  assert.deepEqual(commands(), [{ type: "rematch" }]);

  // 新しい試合の状態が届いたら、結果を閉じて試合の画面に戻る。
  await receive(makeState({ gameId: "match-2", round: 1, decision: 1 }));
  assert.equal(screen.queryByRole("region", { name: "最終結果" }), null);
  assert.equal(screen.queryByRole("status", { name: /YOU (WIN|LOSE)/ }), null);
  assert.match(document.body.textContent!, /ROUND\D*1\s*\/\s*7/);
  assert.ok(button(/^DRAW/));

  await receive({ ...finished(), gameId: "match-2" });
  await advance(MATCH_OUTCOME_MS);
  await click(button("ロビーへ戻る"));
  assert.deepEqual(
    host.send.mock.calls.map(([command]) => command),
    [{ type: "returnToFloor", transitionId: 1 }],
  );

  cleanup();
  await openMatch({ ...finished(), host: "blue" }, { host: false });
  await advance(MATCH_OUTCOME_MS);
  assert.ok(screen.getByRole("region", { name: "最終結果" }));
  assert.equal(screen.queryByRole("button", { name: "再対戦" }), null);
  assert.equal(screen.queryByRole("button", { name: "ロビーへ戻る" }), null);
  assert.match(document.body.textContent!, /ホストの操作を待っています/);
});

test("再戦やロビーへ戻るが断られたら、結果の画面に知らせを出す", async () => {
  await openMatch(finished());
  await advance(MATCH_OUTCOME_MS);
  assert.doesNotMatch(document.body.textContent!, /操作を反映できませんでした/);
  await click(button("再対戦"));
  await act(async () => FakeSocket.made[0]!.receive({ type: "error", code: "rejected" }));
  assert.match(document.body.textContent!, /操作を反映できませんでした/);
  cleanup();

  // ロビーへ戻るは共通の部屋へ送るので、共通の部屋の知らせを出す。
  FakeSocket.made = [];
  await openMatch(finished(), { feedback: "操作を反映できませんでした" });
  await advance(MATCH_OUTCOME_MS);
  assert.match(document.body.textContent!, /操作を反映できませんでした/);
});
