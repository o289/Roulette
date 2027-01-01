// Issue #231: チップの額面(2.5・5・10・25・100・500・1000)と、分け方、支払い、両替。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { EMPTY_PURSE, payFromPurse, type ChipPurse } from "../../shared/games/common/chip-purse.ts";
import { quoteExchange, exchangeStep } from "../../shared/games/common/state/chip-exchange.ts";
import {
  CHIP_DENOMINATIONS,
  isChipDenomination,
} from "../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../../shared/games/common/state/player-chip-wallet.ts";
import { makeDenominations } from "../../shared/games/common/state/roulette-settlement.ts";
import { parseRoomRequest } from "../../server/core/websocket/handle-message.ts";

const SEVEN = [2.5, 5, 10, 25, 100, 500, 1000] as const;
type Value = (typeof SEVEN)[number];
const purse = (counts: Partial<Record<Value, number>> = {}) =>
  ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0, ...counts }) as unknown as ChipPurse;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const call = <T>(run: unknown, ...args: unknown[]) => (run as (...a: unknown[]) => T)(...args);

test("額面は2.5・5・10・25・100・500・1000の7種類で、1や3は拒否される", () => {
  assert.deepEqual([...CHIP_DENOMINATIONS], [...SEVEN]);
  for (const value of SEVEN) assert.ok(isChipDenomination(value), `${value}`);
  for (const value of [0, 1, 3, 2, 7.5, 50]) assert.ok(!isChipDenomination(value), `${value}`);
  const place = (value: number) =>
    parseRoomRequest(
      JSON.stringify({ type: "place", roundId: 1, betId: "straight:1", values: [value] }),
    );
  for (const value of SEVEN) assert.ok(place(value), `${value} のBET`);
  for (const value of [1, 3]) assert.equal(place(value), null, `${value} のBET`);
  assert.deepEqual(
    Object.keys(EMPTY_PURSE)
      .map(Number)
      .sort((a, b) => a - b),
    [...SEVEN],
  );
});

test("5で割り切れる配当に2.5はなく、2.5の端数がある時だけ1枚出る", () => {
  for (let halves = 0; halves <= 2_000; halves++) {
    const amount = halves * 2.5;
    const coins: number[] = call(makeDenominations, amount);
    assert.equal(sum(coins), amount, `${amount} の合計`);
    assert.equal(coins.filter((value) => value === 2.5).length, halves % 2, `${amount} の2.5`);
  }
});

test("配当とおつりのチップは大きい額面から分かれ、枚数が最も少ない(105は100と5が1枚ずつ、102.5は100と2.5が1枚ずつ)", () => {
  assert.deepEqual(call(makeDenominations, 105), [100, 5]);
  assert.deepEqual(call(makeDenominations, 102.5), [100, 2.5]);
  assert.deepEqual(call(makeDenominations, 1_667.5), [1000, 500, 100, 25, 25, 10, 5, 2.5]);
  // 枚数の最小値を、2.5を1単位にした総当たりで求めて比べる。
  const units = SEVEN.map((value) => value / 2.5);
  const fewest = [0];
  for (let total = 1; total <= 1_200; total++)
    fewest[total] = 1 + Math.min(...units.filter((u) => u <= total).map((u) => fewest[total - u]!));
  for (let total = 0; total <= 1_200; total++) {
    const coins: number[] = call(makeDenominations, total * 2.5);
    assert.equal(coins.length, fewest[total], `${total * 2.5} の枚数`);
    assert.deepEqual(
      coins,
      [...coins].sort((a, b) => b - a),
      "大きい順",
    );
  }
  // おつりも同じ分け方。
  assert.deepEqual(payFromPurse(purse({ 1000: 1 }), 895)!.change, purse({ 100: 1, 5: 1 }));
  assert.deepEqual(payFromPurse(purse({ 1000: 1 }), 897.5)!.change, purse({ 100: 1, 2.5: 1 }));
});

test("2.5を2枚で5へ両替できる", () => {
  const held = purse({ 2.5: 3 });
  assert.equal(call(exchangeStep, 2.5, 5), 2);
  assert.deepEqual(call(quoteExchange, held, 2.5, 5, 2), {
    amount: 5,
    received: 1,
    held: purse({ 2.5: 1, 5: 1 }),
  });
  assert.equal(call(quoteExchange, held, 2.5, 5, 1), null, "1枚では5にならない");
  assert.ok(
    parseRoomRequest(JSON.stringify({ type: "exchange", roundId: 1, from: 2.5, to: 5, count: 2 })),
  );
});

test("両替の受け取る側に2.5は出ない", () => {
  const held = purse({ 5: 4, 10: 4, 25: 4, 100: 4, 500: 4, 1000: 4 });
  for (const from of SEVEN.filter((value) => value !== 2.5))
    assert.equal(call(quoteExchange, held, from, 2.5, 2), null, `${from} から 2.5`);
  // 画面を通さない命令でも、手持ちは変わらない。
  const round = createPlayerRound(() => held as never);
  const next = updatePlayerRound(round, {
    type: "exchange",
    owner: "red",
    from: 5,
    to: 2.5 as never,
    count: 1,
  } as never);
  assert.equal(next, round);
});

test("25を10へ両替すると2枚単位、10を25へは5枚単位になる", () => {
  const held = purse({ 25: 5, 10: 12 });
  assert.equal(call(exchangeStep, 25, 10), 2);
  assert.equal(call(exchangeStep, 10, 25), 5);
  assert.deepEqual(call(quoteExchange, held, 25, 10, 2), {
    amount: 50,
    received: 5,
    held: purse({ 25: 3, 10: 17 }),
  });
  assert.deepEqual(call(quoteExchange, held, 10, 25, 5), {
    amount: 50,
    received: 2,
    held: purse({ 25: 7, 10: 7 }),
  });
  for (const count of [1, 3]) assert.equal(call(quoteExchange, held, 25, 10, count), null);
  for (const count of [2, 4, 6]) assert.equal(call(quoteExchange, held, 10, 25, count), null);
});

test("25を1枚と10を3枚持って30を払うと、おつりなしで10を3枚払う", () => {
  const result = payFromPurse(purse({ 25: 1, 10: 3 }), 30)!;
  assert.deepEqual(result.paid, purse({ 10: 3 }));
  assert.deepEqual(result.change, purse());
  assert.deepEqual(result.purse, purse({ 25: 1 }));
});

test("始めの手持ちは合計27,400で、2.5は0枚になる", () => {
  const opening = createPlayerRound().wallets.red.held;
  assert.deepEqual(
    opening as unknown as ChipPurse,
    purse({ 5: 25, 10: 25, 25: 21, 100: 40, 500: 15, 1000: 15 }),
  );
  assert.equal(
    Object.entries(opening).reduce((total, [value, count]) => total + Number(value) * count, 0),
    27_400,
  );
});

test("2.5の倍数でない額の支払いと配当は拒否する", () => {
  for (const amount of [1, 3, 101, 1.25, 3.75, 102.4])
    assert.throws(() => call(makeDenominations, amount), RangeError, `配当 ${amount}`);
  for (const price of [1, 3, 101, 1.25, 102.4])
    assert.equal(payFromPurse(purse({ 1000: 1, 2.5: 4 }), price), null, `支払い ${price}`);
});
