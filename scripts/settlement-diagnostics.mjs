import assert from "node:assert/strict";
import { addBetBatch } from "../shared/games/common/state/board-bets.ts";
import { BOARD_BETS, getBoardBet } from "../shared/games/common/board/board-model.ts";
import {
  DEALER_OWNERS,
  DEALER_STOCK_LIMITS,
  DEALER_VALUES,
  DealerStock,
  makeDenominations,
  planSettlement,
} from "../shared/games/common/state/roulette-settlement.ts";

const sum = (values) => values.reduce((a, b) => a + b, 0);
assert.deepEqual(makeDenominations(3500), [1000, 1000, 1000, 100, 100, 100, 100, 100]);
assert.deepEqual(makeDenominations(1111), [1000, 100, 10, 1]);
assert.throws(() => makeDenominations(1.5), RangeError);
for (let amount = 0; amount < 5000; amount++) assert.equal(sum(makeDenominations(amount)), amount);

const fixtures = [];
for (const bet of BOARD_BETS) {
  const owner = DEALER_OWNERS[fixtures.length % DEALER_OWNERS.length];
  fixtures.push(
    ...addBetBatch(
      [],
      { playerId: owner, betId: bet.id, batchId: bet.id, denominations: [100, 10, 1] },
      true,
    ),
  );
}
for (let number = 0; number <= 36; number++) {
  const round = planSettlement(fixtures, number);
  const expectedWinners = BOARD_BETS.filter((bet) => bet.numbers.includes(number));
  assert.equal(round.winning.length, expectedWinners.length);
  assert.equal(round.losing.length + round.winning.length, BOARD_BETS.length);
  assert.equal(
    round.losing.reduce((count, group) => count + group.coins.length, 0),
    fixtures.filter((coin) => !getBoardBet(coin.betId).numbers.includes(number)).length,
  );
  const paid = round.winning.flatMap((group) => group.players.flatMap((player) => player.payout));
  assert.equal(new Set(paid.map((coin) => coin.id)).size, paid.length);
  for (const { bet, players, total } of round.winning) {
    assert.ok(bet.numbers.includes(number));
    assert.equal(total, 111 * bet.multiplier);
    assert.equal(sum(players.flatMap((player) => player.payout.map((coin) => coin.amount))), total);
    for (const { owner, stake, payout } of players) {
      assert.deepEqual(
        stake.map((coin) => coin.amount),
        [100, 10, 1],
      );
      assert.ok(payout.every((coin) => coin.owner === owner && coin.betId === bet.id));
    }
  }
  assert.deepEqual(
    round.winning.map((group) => group.total),
    round.winning.map((group) => group.total).sort((a, b) => a - b),
  );
}
let stakes = addBetBatch(
  [],
  { playerId: "blue", betId: "straight:15", batchId: "b", denominations: [10, 1] },
  true,
);
stakes = addBetBatch(
  stakes,
  { playerId: "red", betId: "straight:15", batchId: "a", denominations: [100, 100] },
  true,
);
const result = planSettlement(stakes, 15);
assert.equal(result.losing.length, 0);
assert.deepEqual(
  result.winning[0].players.map((player) => [player.owner, player.amount]),
  [
    ["red", 7000],
    ["blue", 385],
  ],
);
assert.equal(
  sum(
    result.winning[0].players.flatMap((player) =>
      [...player.stake, ...player.payout].map((coin) => coin.amount),
    ),
  ),
  7596,
);
assert.equal(planSettlement(stakes, 0).winning.length, 0);
assert.deepEqual(planSettlement([], 0), { winning: [], losing: [] });
assert.throws(() => planSettlement(stakes, 37), RangeError);

const stock = new DealerStock();
assert.equal(DEALER_OWNERS.length * DEALER_VALUES.length, 24);
assert.equal(stock.count("red", 1000), DEALER_STOCK_LIMITS.initial);
stock.add("red", 1000, 50);
assert.equal(stock.count("red", 1000), 56);
assert.equal(stock.visibleCount("red", 1000), DEALER_STOCK_LIMITS.visibleMax);
stock.take("red", 1000, 58);
assert.equal(stock.count("red", 1000), DEALER_STOCK_LIMITS.refillTo);
stock.take("blue", 10, 5);
assert.equal(stock.count("blue", 10), 1);
stock.tidy();
assert.equal(stock.count("blue", 10), DEALER_STOCK_LIMITS.refillTo);
const copy = stock.copy();
copy.take("blue", 10, 1);
assert.equal(stock.count("blue", 10), DEALER_STOCK_LIMITS.refillTo);
console.log(
  "PASS all 157 bets and 37 pockets, zero, no stakes, mixed players, payout order, chip conservation and dealer stock",
);
