import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "vite-plus/test";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import type {
  SplenderPublicPlayer,
  SplenderPublicState,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardFace } from "../../shared/games/splender-roulette/card-face.ts";
import { splenderReservedHand } from "../../src/games/splender-roulette/splender-hand-model.ts";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";

test("「reserved-hand」は、splender-roulette のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "reserved-hand");
  assert.ok(entry);
  assert.equal(entry.game, "splender-roulette");
  for (const file of entry.source)
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
});

const card = (id: string, gemCost: CardFace["gemCost"]): CardFace => ({
  id,
  level: 1,
  points: 0,
  discount: "ruby",
  gemCost,
  coinCost: 500,
});
const player = (
  cards: CardFace[],
  { stage = 0, coins = 10000, wild = 0, owned = 0, ruby = 20 } = {},
): SplenderPublicPlayer => ({
  id: "red",
  name: "あなた",
  connected: true,
  balance: {
    coin: purseFromTotal(coins),
    ruby,
    sapphire: 20,
    emerald: 20,
    diamond: 20,
    onyx: 20,
    wild,
  },
  owned: Array.from({ length: owned }, (_, index) => card(`owned-${index}`, {})),
  reserved: cards.map((reserved) => ({ card: reserved, hidden: false })),
  discountStage: stage,
  points: 0,
  totalBet: 0,
  ready: false,
});
const state = (
  me: SplenderPublicPlayer,
  change: Partial<SplenderPublicState> = {},
): SplenderPublicState =>
  ({
    phase: "choosing",
    me: "red",
    active: "red",
    players: [me],
    ...change,
  }) as SplenderPublicState;
const firstSlot = (me: SplenderPublicPlayer) => splenderReservedHand(state(me), false)?.slots[0];

test("手元の欄: 予約カードは、割引後の支払い数で表示する", () => {
  const slot = firstSlot(player([card("a", { ruby: 5, onyx: 1 })], { owned: 2 }));
  assert.deepEqual(slot?.gems, [
    { kind: "ruby", count: 3 },
    { kind: "onyx", count: 1 },
  ]);
  assert.equal(slot?.note, "購入できます");
});

test("手元の欄: 宝石が足りないカードは、不足の数を表示する", () => {
  const slot = firstSlot(player([card("a", { ruby: 8 })], { ruby: 3, wild: 1 }));
  assert.equal(slot?.note, "宝石があと4個不足");
  assert.equal(slot?.buyable, false);
});

test("手元の欄: 万能宝石で補えるカードは、購入できると表示する", () => {
  const slot = firstSlot(player([card("a", { ruby: 8 })], { ruby: 6, wild: 2 }));
  assert.equal(slot?.note, "万能2個で購入できます");
  assert.equal(slot?.buyable, true);
});

test("手元の欄: 予約が3枚未満なら、残りは空き枠になる", () => {
  const hand = splenderReservedHand(state(player([card("a", { ruby: 1 })])), false);
  assert.equal(hand?.count, 1);
  assert.equal(hand?.slots.length, 3);
  assert.deepEqual(hand?.slots.slice(1), [null, null]);
});

test("手元の欄: 自分の手番でない時は、欄を出さない", () => {
  const me = player([]);
  assert.ok(splenderReservedHand(state(me), false), "自分の手番では出る");
  assert.equal(splenderReservedHand(state(me, { active: "blue" }), false), null);
  assert.equal(splenderReservedHand(state(me, { phase: "betting" }), false), null);
  assert.equal(splenderReservedHand(state(me), true), null);
});
