import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { evaluateBets, type Bet } from "../../server/core/games/splender-roulette/betting.ts";
import {
  planSplenderSettlement,
  splenderBoardChips,
} from "../../src/games/splender-roulette/splender-settlement.ts";
import type { ChipDenomination } from "../../shared/games/common/state/chip-model.ts";

const coinBet = (id: string, betId: string, values: ChipDenomination[]): Bet => ({
  id,
  owner: "red",
  betId,
  asset: "coin",
  amount: values.reduce((sum, value) => sum + value, 0),
  values,
});
const gemBet = (id: string, betId: string, asset: Bet["asset"], count: number): Bet => ({
  id,
  owner: "blue",
  betId,
  asset,
  amount: count,
});
const total = (coins: readonly { amount: number }[]) =>
  coins.reduce((sum, coin) => sum + coin.amount, 0);

test("coin bets become one chip per placed denomination", () => {
  const chips = splenderBoardChips([coinBet("b1", "straight:17", [1000, 100, 100])]);
  assert.deepEqual(
    chips.map(({ amount, kind }) => [amount, kind]),
    [
      [1000, "coin"],
      [100, "coin"],
      [100, "coin"],
    ],
  );
  assert.equal(new Set(chips.map(({ id }) => id)).size, 3);
});

test("gem bets become one chip per gem", () => {
  const chips = splenderBoardChips([gemBet("g1", "straight:17", "ruby", 3)]);
  assert.equal(chips.length, 3);
  assert.ok(chips.every(({ amount, kind }) => amount === 1 && kind === "ruby"));
});

test("a winning coin bet pays like the server (stake plus net payout)", () => {
  const bet = coinBet("b1", "straight:17", [1000, 100, 10]);
  const { plan, payoutKinds } = planSplenderSettlement(splenderBoardChips([bet]), 17);
  assert.equal(plan.losing.length, 0);
  const [win] = plan.winning;
  const [player] = win.players;
  const server = evaluateBets([bet], 17);
  assert.equal(total(player.stake) + total(player.payout), server.payout);
  assert.ok(player.payout.every(({ id }) => payoutKinds.get(id) === "coin"));
});

test("a losing bet is collected and nothing is paid", () => {
  const bet = coinBet("b1", "straight:17", [100]);
  const { plan } = planSplenderSettlement(splenderBoardChips([bet]), 5);
  assert.equal(plan.winning.length, 0);
  assert.equal(plan.losing.length, 1);
  assert.equal(evaluateBets([bet], 5).payout, 0);
});

test("a winning gem bet pays one chip per gem of the same colour", () => {
  const bet = gemBet("g1", "straight:17", "ruby", 2);
  const { plan, payoutKinds } = planSplenderSettlement(splenderBoardChips([bet]), 17);
  const [player] = plan.winning[0].players;
  const server = evaluateBets([bet], 17);
  assert.equal(player.stake.length + player.payout.length, server.payout);
  assert.equal(player.payout.length, 2 * 35);
  assert.ok(
    player.payout.every(({ id, amount }) => amount === 1 && payoutKinds.get(id) === "ruby"),
  );
});

test("a wild gem pays half of the net multiplier, rounded down", () => {
  const bet = gemBet("g1", "straight:17", "wild", 2);
  const { plan, payoutKinds } = planSplenderSettlement(splenderBoardChips([bet]), 17);
  const [player] = plan.winning[0].players;
  const server = evaluateBets([bet], 17);
  assert.equal(player.stake.length + player.payout.length, server.payout);
  assert.equal(player.payout.length, 2 * 17);
  assert.ok(player.payout.every(({ id }) => payoutKinds.get(id) === "wild"));
});

test("a player with several winning positions keeps stake and payout per position", () => {
  const bets = [coinBet("b1", "straight:17", [100]), coinBet("b2", "straight:18", [100])];
  const { plan } = planSplenderSettlement(splenderBoardChips(bets), 17);
  assert.equal(plan.winning.length, 1);
  assert.equal(plan.losing.length, 1);
  assert.equal(
    total(plan.winning[0].players[0].stake) + total(plan.winning[0].players[0].payout),
    evaluateBets(bets, 17).payout,
  );
});

test("payout chip ids never collide with board chip ids", () => {
  const bet = gemBet("g1", "straight:17", "emerald", 3);
  const chips = splenderBoardChips([bet]);
  const { plan } = planSplenderSettlement(chips, 17);
  const ids = new Set(chips.map(({ id }) => id));
  assert.ok(plan.winning[0].players[0].payout.every(({ id }) => !ids.has(id)));
});
