import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { CARD_GEM_ORDER, CARD_LEVELS } from "../../shared/games/splender-roulette/card-face.ts";
import { GEM_CHIP_KINDS } from "../../src/games/splender-roulette/gem-chip.ts";
import { GEM_CHIP_ORDER } from "../../shared/games/splender-roulette/gem-kinds.ts";
import {
  NOBLE_PORTRAIT_LABELS,
  NOBLE_PORTRAITS,
} from "../../shared/games/splender-roulette/noble-face.ts";

test("宝石の一覧は、決まった順番と名前で並ぶ", () => {
  assert.deepEqual(
    GEM_CHIP_ORDER.map((kind) => `${kind}:${GEM_CHIP_KINDS[kind].label}`),
    [
      "emerald:エメラルド",
      "diamond:ダイヤモンド",
      "sapphire:サファイア",
      "onyx:オニキス",
      "ruby:ルビー",
      "wild:万能宝石",
    ],
  );
  assert.deepEqual(CARD_GEM_ORDER, ["emerald", "diamond", "sapphire", "onyx", "ruby"]);
  assert.deepEqual(CARD_LEVELS, [1, 2, 3]);
});

test("貴族の肖像は、決まった順番と名前を持つ", () => {
  assert.deepEqual(
    NOBLE_PORTRAITS.map((portrait) => `${portrait}:${NOBLE_PORTRAIT_LABELS[portrait]}`),
    [
      "king:国王",
      "queen:女王",
      "duchess:公爵夫人",
      "count:伯爵",
      "princess:王女",
      "knight:騎士",
      "merchant:女商人",
      "prince:王子",
    ],
  );
});
