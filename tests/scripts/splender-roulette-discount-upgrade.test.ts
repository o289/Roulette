import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "vite-plus/test";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import type { SplenderPublicPlayer } from "../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardFace } from "../../shared/games/splender-roulette/card-face.ts";
import { splenderDiscountUpgrade } from "../../src/games/splender-roulette/splender-hand-model.ts";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";

test("「discount-upgrade」は、splender-roulette のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "discount-upgrade");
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

test("割引強化: 強化後の支払い数を表示する", () => {
  const upgrade = splenderDiscountUpgrade(
    player([card("a", { ruby: 10, onyx: 3 })], { stage: 1, coins: 16000, owned: 2 }),
  );
  assert.equal(upgrade?.discount, 2);
  assert.equal(upgrade?.nextDiscount, 3);
  assert.equal(upgrade?.price, 15000);
  assert.equal(upgrade?.reason, null);
  assert.deepEqual(upgrade?.reserved[0]?.gems, [
    { kind: "ruby", before: 6, after: 4 },
    { kind: "onyx", before: 3, after: 3 },
  ]);
});

test("割引強化: コインが足りないと強化できず、不足額を表示する", () => {
  const upgrade = splenderDiscountUpgrade(player([], { coins: 7000 }));
  assert.equal(upgrade?.reason, "コインが足りません ― あと 500 コイン");
});

test("割引強化: 4段階まで強化すると、強化できない", () => {
  const upgrade = splenderDiscountUpgrade(player([], { stage: 4, coins: 100000 }));
  assert.equal(upgrade?.price, null);
  assert.equal(upgrade?.nextDiscount, null);
  assert.equal(upgrade?.reason, "これ以上は強化できません");
});
