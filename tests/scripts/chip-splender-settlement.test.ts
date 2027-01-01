// Issue #231: 額面1がなくなっても、SPLENDER の宝石の配当は個数どおり。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { evaluateBets, type Bet } from "../../server/core/games/splender-roulette/betting.ts";
import { boardBets } from "../../shared/games/common/board/board-model.ts";
import { splenderBoardBet } from "../../shared/games/splender-roulette/payout.ts";
import {
  planSplenderSettlement,
  splenderBoardChips,
} from "../../src/games/splender-roulette/splender-settlement.ts";

const covering = (type: string) =>
  boardBets("jewelry").find((bet) => bet.type === type && bet.numbers.includes(1))!.id;

test("SPLENDER の宝石を1・2・3個置いて当てると、外側でも1点でも個数どおりの配当になる", () => {
  for (const [betId, multiplier] of [
    [covering("outside"), 1],
    [covering("dozen"), 2],
    ["straight:1", 35],
  ] as const) {
    assert.equal(splenderBoardBet(betId)!.multiplier, multiplier);
    for (const count of [1, 2, 3]) {
      const bet: Bet = { id: "g", owner: "red", betId, asset: "ruby", amount: count };
      const { plan, payoutKinds } = planSplenderSettlement(splenderBoardChips([bet]), 1);
      const label = `${multiplier}倍に${count}個`;
      assert.equal(plan.losing.length, 0, label);
      const [player] = plan.winning[0]!.players;
      assert.equal(player!.stake.length, count, label);
      assert.equal(player!.payout.length, count * multiplier, label);
      assert.equal(player!.stake.length + player!.payout.length, evaluateBets([bet], 1).payout);
      assert.ok(
        player!.payout.every(
          ({ id, amount }) => (amount as number) === 1 && payoutKinds.get(id) === "ruby",
        ),
        label,
      );
    }
  }
});
