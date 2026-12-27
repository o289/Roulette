import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { evaluateBets, type Bet } from "../../server/core/games/splender-roulette/betting.ts";
import {
  planSplenderSettlement,
  splenderBoardChips,
  type SplenderPlacedChip,
} from "../../src/games/splender-roulette/splender-settlement.ts";
import { betOutcomes } from "../../src/games/common/state/bet-outcome.ts";

const view = (bets: readonly Bet[]) =>
  betOutcomes(
    splenderBoardChips(bets),
    "red",
    "jewelry",
    (own: readonly SplenderPlacedChip[], pocket) => planSplenderSettlement(own, pocket).plan,
  );
const bet = (betId: string, asset: Bet["asset"], amount: number): Bet => ({
  id: `${betId}-${asset}`,
  owner: "red",
  betId,
  asset,
  amount,
});
/** どの番号でも、戻る数がサーバーの精算と同じであること。 */
const matchesServer = (bets: readonly Bet[]) => {
  const result = view(bets);
  assert.ok(result);
  assert.equal(result.outcomes.length, 44);
  for (const { pocket, returned } of result.outcomes)
    assert.equal(returned, evaluateBets(bets, pocket).payout, `番号 ${pocket}`);
  return result;
};

test("SPLENDERのコインのBETは、どの番号でもサーバーの精算と同じ額が戻る", () => {
  const result = matchesServer([bet("straight:17", "coin", 110)]);
  assert.equal(result.total, 110);
});

test("SPLENDERの宝石のBETは、個数で戻る数を数える", () => {
  const result = matchesServer([bet("straight:17", "ruby", 3)]);
  assert.equal(result.total, 3);
  assert.equal(result.maxNet, 3 * 36 - 3);
});

test("SPLENDERの万能宝石は、半分の倍率で戻る数と倍率を出す", () => {
  const result = matchesServer([bet("straight:1", "wild", 2)]);
  assert.equal(result.outcomes[1].returned, 2 * 18);
  assert.deepEqual(result.bets, [{ betId: "straight:1", amount: 2, multiplier: 18 }]);
});
