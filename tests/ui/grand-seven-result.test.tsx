// @vitest-environment jsdom
import assert from "node:assert/strict";
import { cleanup, screen, within } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { MATCH_OUTCOME_MS } from "../../shared/round-timing.ts";
import {
  advance,
  button,
  click,
  commands,
  makeState,
  openMatch,
  player,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();

/** AOI と MIDORI が同順位の1位、KAEDE が3位で終わった状態。 */
function finished() {
  const now = Date.now();
  return makeState({
    phase: "finished",
    round: 7,
    active: null,
    deadline: null,
    finishedAt: now,
    step: { seq: 90, startedAt: now, event: { type: "finished", winners: ["red", "blue"] } },
    players: [
      player("red", "AOI", { balance: 12_000, totalBet: 4_321, rank: 1 }),
      player("blue", "MIDORI", { balance: 12_000, totalBet: 4_321, rank: 1 }),
      player("green", "KAEDE", { balance: 800, totalBet: 9_876, rank: 3 }),
    ],
    mine: { pendingBet: 0, canBet: false, maxBet: 0, canDraw: false, canCashOut: false },
  });
}

test("試合が終わると勝敗と順位の表(所持、累計BET)を出し、同順位は同じ順位になる", async () => {
  await openMatch(finished());
  assert.ok(screen.getByRole("status", { name: "YOU WIN" }));
  await advance(MATCH_OUTCOME_MS);
  const result = screen.getByRole("region", { name: "最終結果" });
  for (const [name, rank, balance, totalBet] of [
    ["AOI", "1", "12,000", "4,321"],
    ["MIDORI", "1", "12,000", "4,321"],
    ["KAEDE", "3", "800", "9,876"],
  ]) {
    const row = within(result)
      .getAllByRole("row")
      .find((element) => element.textContent!.includes(name!))!;
    assert.equal(row.firstElementChild!.textContent, rank, `${name}の順位`);
    assert.ok(row.textContent!.includes(balance!), `${name}の所持`);
    assert.ok(row.textContent!.includes(totalBet!), `${name}の累計BET`);
  }
});

test("ホストは再戦とロビーへ戻るを選べ、参加者は待つだけになる", async () => {
  const host = await openMatch(finished());
  await advance(MATCH_OUTCOME_MS);
  await click(button("再対戦"));
  assert.deepEqual(commands(), [{ type: "rematch" }]);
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
