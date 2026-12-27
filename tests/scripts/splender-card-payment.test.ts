import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import type { CardFace } from "../../shared/games/splender-roulette/card-face.ts";
import {
  splenderCardPayment,
  splenderReservation,
} from "../../src/games/splender-roulette/splender-card-payment.ts";

const card: CardFace = {
  id: "market",
  level: 2,
  points: 3,
  discount: "ruby",
  gemCost: { ruby: 4, onyx: 2 },
  coinCost: 1500,
};
const buyer = {
  balance: {
    coin: purseFromTotal(2300),
    ruby: 2,
    onyx: 1,
    wild: 2,
    emerald: 0,
    diamond: 0,
    sapphire: 0,
  },
  owned: [{ ...card, id: "owned" }],
  reserved: [],
  discountStage: 1,
};
test("カードの割引と万能宝石の自動補填を反映する", () => {
  const payment = splenderCardPayment(card, buyer);
  assert.equal(payment.rows.find(({ kind }) => kind === "ruby")?.needed, 2);
  assert.equal(payment.wild, 1);
  assert.equal(payment.coinsAfter, 800);
  assert.equal(payment.reason, null);
});
test("保有数・必要数を上回る支払いと、万能宝石の不足を拒否する", () => {
  assert.match(splenderCardPayment(card, buyer, { onyx: 2 }).reason!, /範囲/);
  assert.match(splenderCardPayment(card, buyer, { ruby: 3 }).reason!, /範囲/);
  assert.match(splenderCardPayment(card, buyer, { ruby: 0 }).reason!, /不足 1/);
});
test("予約済みカードは購入費がなく、予約3枚では追加できない", () => {
  assert.equal(splenderCardPayment(card, buyer, {}, true).cost, 0);
  assert.equal(splenderCardPayment(card, buyer, {}, true).coinsAfter, 2300);
  assert.equal(splenderReservation(2, buyer).coinsAfter, 50);
  assert.equal(
    splenderReservation(2, {
      ...buyer,
      reserved: Array.from({ length: 3 }, () => ({ card, hidden: false })),
    }).reason,
    "予約は最大3枚です",
  );
});
