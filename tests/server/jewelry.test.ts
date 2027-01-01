import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  AMERICAN_ORDER,
  JEWELRY_ORDER,
  JEWEL_POCKETS,
  pocketOrder,
  type RouletteVariant,
} from "../../shared/games/common/roulette.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import {
  ALL_JEWELS_BET_ID,
  blockedJewelryBetCategories,
  compatibleAutoBetTargets,
  JEWELRY_VARIANT_RULES,
  jewelryBetCategory,
} from "../../shared/games/common/roulette-rules.ts";
import {
  ALL_JEWELS_ZONE,
  BOARD,
  getBoardBet,
  hitTestBoard,
  jewelCellRect,
  numberCellRect,
  boardBets,
} from "../../shared/games/common/board/board-model.ts";
import { addBetBatch, undoBetChip } from "../../shared/games/common/state/board-bets.ts";
import { planSettlement } from "../../shared/games/common/state/roulette-settlement.ts";
import { DEFAULT_GAME_SETTINGS, readGameSettings } from "../../shared/games/roulette/settings.ts";
import { betGuide } from "../../src/games/common/presentation/bet-guide-data.ts";

const variant: RouletteVariant = "jewelry";

test("ジュエリーホイールは6種類の宝石を含む固有の44ポケット式アメリカン方式である", () => {
  const order = pocketOrder(variant);
  assert.equal(order.length, 44);
  assert.equal(new Set(order).size, 44);
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    Array.from({ length: 44 }, (_, i) => i),
  );
  assert.deepEqual(
    order.filter((number) => number < 38),
    AMERICAN_ORDER,
  );
  assert.equal(order.indexOf(37), 22);
  assert.deepEqual(
    JEWEL_POCKETS.map(({ wheelIndex }) => wheelIndex),
    [4, 11, 18, 26, 33, 40],
  );
  const jewelGaps = JEWEL_POCKETS.map(({ wheelIndex }, index, jewels) => {
    const next = jewels[(index + 1) % jewels.length]!.wheelIndex;
    return (next - wheelIndex + order.length) % order.length;
  });
  assert.deepEqual(jewelGaps, [7, 7, 8, 7, 7, 8]);
  assert.deepEqual(
    JEWEL_POCKETS.map(({ name }) => name),
    ["Ruby", "Sapphire", "Emerald", "Amethyst", "Topaz", "Onyx"],
  );
  assert.equal(JEWELRY_VARIANT_RULES.straightMultiplier, 53);
});

test("6つの宝石ストレートBETを対応する数字列に個別配置する", () => {
  const order = JEWELRY_ORDER;
  const bets = boardBets(variant).filter(
    ({ type, numbers }) => type === "straight" && numbers.some((number) => number >= 38),
  );
  assert.equal(bets.length, 6);
  for (const [index, jewel] of JEWEL_POCKETS.entries()) {
    const bet = getBoardBet(`straight:${jewel.id}`, variant);
    assert.ok(bet);
    const gemRect = jewelCellRect(jewel.after)!;
    const numberRect = numberCellRect(jewel.after)!;
    assert.equal(bet.multiplier, 53);
    assert.equal(gemRect.x, numberRect.x);
    assert.equal(gemRect.width, numberRect.width);
    assert.equal(bet.label, jewel.name);
    assert.equal(
      hitTestBoard({ x: gemRect.x + gemRect.width / 2, y: gemRect.y + gemRect.height / 2 }, variant)
        ?.id,
      bet.id,
    );
    assert.equal(
      index,
      ["Ruby", "Sapphire", "Emerald", "Amethyst", "Topaz", "Onyx"].indexOf(jewel.name),
    );
    assert.equal(order[jewel.wheelIndex], jewel.id);
  }
});

test("各プレイヤーは全BETを取り消すまでジュエリーの1区分だけを使える", () => {
  const ordinary = addBetBatch(
    [],
    { playerId: "red", betId: "straight:12", batchId: "regular", denominations: [5] },
    true,
    variant,
  );
  assert.equal(ordinary.length, 1);
  assert.equal(
    addBetBatch(
      ordinary,
      { playerId: "red", betId: "straight:38", batchId: "mixed", denominations: [5] },
      true,
      variant,
    ),
    ordinary,
  );
  assert.equal(
    addBetBatch(
      ordinary,
      { playerId: "red", betId: ALL_JEWELS_BET_ID, batchId: "pool-blocked", denominations: [5] },
      true,
      variant,
    ),
    ordinary,
  );
  const otherPlayer = addBetBatch(
    ordinary,
    { playerId: "black", betId: "straight:38", batchId: "other", denominations: [5] },
    true,
    variant,
  );
  assert.equal(otherPlayer.length, 2);
  const undone = undoBetChip(ordinary, "red");
  assert.equal(undone.length, 0);
  assert.equal(
    addBetBatch(
      undone,
      { playerId: "red", betId: "straight:38", batchId: "jewel", denominations: [5] },
      true,
      variant,
    ).length,
    1,
  );
  const rubyOnly = addBetBatch(
    [],
    { playerId: "red", betId: "straight:38", batchId: "ruby-first", denominations: [5] },
    true,
    variant,
  );
  const rubyStack = addBetBatch(
    rubyOnly,
    { playerId: "red", betId: "straight:38", batchId: "ruby-second", denominations: [10] },
    true,
    variant,
  );
  assert.equal(rubyStack.length, 2);
  assert.equal(
    addBetBatch(
      rubyStack,
      { playerId: "red", betId: "straight:39", batchId: "sapphire-blocked", denominations: [5] },
      true,
      variant,
    ),
    rubyStack,
  );
  assert.equal(
    addBetBatch(
      rubyStack,
      { playerId: "red", betId: "straight:12", batchId: "regular-blocked", denominations: [5] },
      true,
      variant,
    ),
    rubyStack,
  );
  assert.equal(
    addBetBatch(
      rubyStack,
      { playerId: "red", betId: ALL_JEWELS_BET_ID, batchId: "pool-blocked", denominations: [5] },
      true,
      variant,
    ),
    rubyStack,
  );
  assert.deepEqual(blockedJewelryBetCategories(rubyStack.filter(({ owner }) => owner === "red")), [
    "regular",
    "single-jewel:39",
    "single-jewel:40",
    "single-jewel:41",
    "single-jewel:42",
    "single-jewel:43",
    "all-jewels",
  ]);
  const oneUndo = undoBetChip(rubyStack, "red");
  assert.equal(
    addBetBatch(
      oneUndo,
      { playerId: "red", betId: "straight:12", batchId: "still-locked", denominations: [5] },
      true,
      variant,
    ),
    oneUndo,
  );
  const empty = undoBetChip(oneUndo, "red");
  assert.equal(empty.length, 0);
  assert.equal(
    addBetBatch(
      empty,
      { playerId: "red", betId: "straight:12", batchId: "unlocked", denominations: [5] },
      true,
      variant,
    ).length,
    1,
  );
  const allPool = addBetBatch(
    [],
    { playerId: "red", betId: ALL_JEWELS_BET_ID, batchId: "pool-one", denominations: [5] },
    true,
    variant,
  );
  const poolStack = addBetBatch(
    allPool,
    { playerId: "red", betId: ALL_JEWELS_BET_ID, batchId: "pool-two", denominations: [10] },
    true,
    variant,
  );
  assert.equal(poolStack.length, 2);
  assert.equal(
    addBetBatch(
      poolStack,
      { playerId: "red", betId: "straight:38", batchId: "single-blocked", denominations: [5] },
      true,
      variant,
    ),
    poolStack,
  );
  assert.equal(
    addBetBatch(
      poolStack,
      { playerId: "red", betId: "straight:12", batchId: "regular-blocked", denominations: [5] },
      true,
      variant,
    ),
    poolStack,
  );
  assert.deepEqual(
    compatibleAutoBetTargets(boardBets(variant), rubyStack, variant).map(({ id }) => id),
    ["straight:38"],
  );
  assert.deepEqual(
    compatibleAutoBetTargets(boardBets(variant), poolStack, variant).map(({ id }) => id),
    [ALL_JEWELS_BET_ID],
  );
  assert.deepEqual(
    compatibleAutoBetTargets(
      boardBets(variant),
      [{ betId: "straight:38" }, { betId: "straight:39" }],
      variant,
    ),
    [],
  );
  assert.equal(
    compatibleAutoBetTargets(boardBets(variant), [], variant).length,
    boardBets(variant).length,
  );
  assert.equal(jewelryBetCategory("straight:12"), "regular");
});

test("一致する宝石だけが配当53倍を払い、元金は別に返還する", () => {
  for (const jewel of JEWEL_POCKETS) {
    const stake = [
      {
        id: `chip-${jewel.id}`,
        owner: "red" as const,
        betId: `straight:${jewel.id}`,
        amount: 5 as const,
      },
    ];
    const hit = planSettlement(stake, jewel.id, variant);
    assert.equal(hit.winning[0]?.total, 265);
    assert.equal(
      hit.winning[0]?.players[0]?.payout.reduce((sum, coin) => sum + coin.amount, 0),
      265,
    );
    for (const other of JEWEL_POCKETS.filter((candidate) => candidate.id !== jewel.id)) {
      const miss = planSettlement(stake, other.id, variant);
      assert.equal(miss.winning.length, 0);
      assert.equal(miss.losing.length, 1);
    }
  }
});

test("全宝石BETは6種類のいずれでも当たり、利益20倍と元金を支払う", () => {
  const bet = getBoardBet(ALL_JEWELS_BET_ID, variant);
  assert.ok(bet);
  assert.equal(bet.type, "jewelPool");
  assert.equal(bet.multiplier, 20);
  assert.deepEqual(
    bet.numbers,
    JEWEL_POCKETS.map(({ id }) => id),
  );
  assert.deepEqual(bet.zone, ALL_JEWELS_ZONE);
  const red = boardBets(variant).find(({ label }) => label === "RED")!.zone!;
  const black = boardBets(variant).find(({ label }) => label === "BLACK")!.zone!;
  assert.equal(ALL_JEWELS_ZONE.x, red.x);
  assert.equal(ALL_JEWELS_ZONE.width, red.width + black.width);
  assert.equal(ALL_JEWELS_ZONE.y, BOARD.outside.y + BOARD.outside.height);
  assert.equal(ALL_JEWELS_ZONE.height, red.height);
  assert.equal(
    hitTestBoard(
      {
        x: ALL_JEWELS_ZONE.x + ALL_JEWELS_ZONE.width / 2,
        y: ALL_JEWELS_ZONE.y + ALL_JEWELS_ZONE.height / 2,
      },
      variant,
    )?.id,
    ALL_JEWELS_BET_ID,
  );
  const chip = [
    { id: "all-jewel-chip", owner: "red" as const, betId: ALL_JEWELS_BET_ID, amount: 100 as const },
  ];
  for (const jewel of JEWEL_POCKETS) {
    const result = planSettlement(chip, jewel.id, variant);
    assert.equal(result.winning[0]?.players[0]?.amount, 2000);
    assert.equal(
      result.winning[0]?.players[0]?.stake.reduce((sum, coin) => sum + coin.amount, 0),
      100,
    );
    assert.equal(result.losing.length, 0);
  }
  for (const number of [0, 1, 37]) {
    const result = planSettlement(chip, number, variant);
    assert.equal(result.winning.length, 0);
    assert.equal(result.losing[0]?.bet.id, ALL_JEWELS_BET_ID);
  }
  const guide = betGuide(variant).find(({ id }) => id === "all-jewels");
  assert.ok(guide);
  assert.equal(guide.examples[0]?.bet.multiplier, 20);
  assert.match(guide.condition, /元金込み21倍/);
});

test("練習モードとDEATH MATCHで既定設定を変えずにジュエリー方式を使える", () => {
  assert.ok(PRACTICE.rouletteVariants.includes(variant));
  assert.ok(DEATHMATCH.rouletteVariants.includes(variant));
  assert.equal(DEFAULT_GAME_SETTINGS.variant, undefined);
  const parsed = readGameSettings({ ...DEFAULT_GAME_SETTINGS, variant });
  assert.equal(parsed?.variant, variant);
});

test("ジュエリーのBET説明の例は、すべてジュエリーの盤に置ける", () => {
  const examples = betGuide("jewelry").flatMap((entry) => entry.examples);
  const missing = examples.filter(({ bet }) => !getBoardBet(bet.id, "jewelry"));
  assert.deepEqual(
    missing.map(({ bet }) => bet.id),
    [],
  );
});

test("ジュエリーの盤にある賭け方は、すべてBET説明の例に載る", () => {
  const explained = new Set(
    betGuide("jewelry").flatMap((entry) => entry.examples.map(({ bet }) => bet.type)),
  );
  const unexplained = new Set(
    boardBets("jewelry")
      .map((bet) => bet.type)
      .filter((type) => !explained.has(type)),
  );
  assert.deepEqual([...unexplained], []);
});

test("ジュエリーのストレートの説明に、00の例が載る", () => {
  const straight = betGuide("jewelry").find(({ id }) => id === "straight");
  assert.ok(straight?.examples.some(({ label }) => label === "00"));
});
