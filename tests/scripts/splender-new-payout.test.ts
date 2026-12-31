// 仕様テスト(Issue #218)。配当の演出と当たり目が使う精算の計画も、SPLENDER の新しい倍率にする。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  planSplenderSettlement,
  splenderBoardChips,
} from "../../src/games/splender-roulette/splender-settlement.ts";
import type { SplenderAsset } from "../../shared/games/splender-roulette/splender-roulette.ts";

/** 当たった時に、賭け金に加えて配られる数。 */
function paidOut(betId: string, asset: SplenderAsset, amount: number) {
  const chips = splenderBoardChips([{ id: "b", owner: "red", betId, asset, amount }]);
  const { plan } = planSplenderSettlement(chips, 38);
  return plan.winning
    .flatMap(({ players }) => players)
    .flatMap(({ payout }) => payout)
    .reduce((sum, coin) => sum + coin.amount, 0);
}

test("SPLENDERの配当の演出は、全宝石BETに利益5倍の数を配る", () => {
  assert.equal(paidOut("all-jewels", "coin", 100), 500);
  assert.equal(paidOut("all-jewels", "ruby", 2), 10);
  assert.equal(paidOut("all-jewels", "wild", 2), 4);
});

test("SPLENDERの配当の演出は、宝石1点BETに利益35倍の数を配る", () => {
  assert.equal(paidOut("straight:38", "coin", 100), 3500);
  assert.equal(paidOut("straight:38", "ruby", 2), 70);
  assert.equal(paidOut("straight:38", "wild", 2), 34);
});
