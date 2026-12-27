import {
  MARKET_COUNTS,
  PURCHASE_COINS,
  SPLENDER_GEMS,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import type {
  CardFace,
  CardGemKind,
  CardLevel,
} from "../../../../shared/games/splender-roulette/card-face.ts";
import type {
  NobleFace,
  NoblePortrait,
} from "../../../../shared/games/splender-roulette/noble-face.ts";

type PickRandom = () => number;
const LEVELS = [1, 2, 3] as const;
const TOTALS: Record<CardLevel, Readonly<Record<number, number>>> = {
  1: { 0: 50, 1: 100 },
  2: { 1: 150, 2: 200, 3: 275, 4: 375, 5: 500 },
  3: { 6: 300, 7: 400, 8: 550, 9: 900, 10: 1500 },
};
const PORTRAITS: readonly NoblePortrait[] = [
  "king",
  "queen",
  "duchess",
  "count",
  "princess",
  "knight",
  "merchant",
  "prince",
];

export function shuffled<T>(source: readonly T[], random: PickRandom) {
  const values = [...source];
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

export function drawSplenderCard(id: string, level: CardLevel, random: PickRandom): CardFace {
  const roll = random();
  const points =
    level === 1
      ? Number(roll >= 0.7)
      : level === 2
        ? 1 + Math.floor(roll * 5)
        : roll < 0.8
          ? 6 + Math.floor((roll * 3) / 0.8)
          : roll < 0.9
            ? 9
            : 10;
  const total = TOTALS[level][points];
  const colorCount = Math.floor(random() * SPLENDER_GEMS.length) + 1;
  const colors = shuffled(SPLENDER_GEMS, random).slice(0, colorCount);
  // Distinct cut points partition the total into positive amounts, including strongly uneven cards.
  const cuts = shuffled(
    Array.from({ length: total - 1 }, (_, i) => i + 1),
    random,
  )
    .slice(0, colorCount - 1)
    .sort((a, b) => a - b);
  const boundaries = [0, ...cuts, total];
  const gemCost: Partial<Record<CardGemKind, number>> = {};
  colors.forEach((kind, i) => {
    gemCost[kind] = boundaries[i + 1] - boundaries[i];
  });
  return {
    id,
    level,
    points,
    coinCost: PURCHASE_COINS[level],
    gemCost,
    discount: SPLENDER_GEMS[Math.floor(random() * SPLENDER_GEMS.length)],
  };
}

export function dealMarket(draw: (level: CardLevel) => CardFace) {
  return LEVELS.map((level) => Array.from({ length: MARKET_COUNTS[level - 1] }, () => draw(level)));
}

function combinations<T>(pool: readonly T[], count: number): T[][] {
  if (!count) return [[]];
  return pool.flatMap((value, i) =>
    combinations(pool.slice(i + 1), count - 1).map((rest) => [value, ...rest]),
  );
}

export function dealNobles(gameId: string, players: number, random: PickRandom): NobleFace[] {
  const count = players + 1;
  const even = Math.floor(count / 2);
  const pairs = count % 2 === 0 ? even : even + Number(random() < 0.5);
  const requirements = shuffled(
    [
      ...shuffled(combinations(SPLENDER_GEMS, 2), random)
        .slice(0, pairs)
        .map((row) => row.map((kind) => ({ kind, cards: 5 }))),
      ...shuffled(combinations(SPLENDER_GEMS, 3), random)
        .slice(0, count - pairs)
        .map((row) => row.map((kind) => ({ kind, cards: 4 }))),
    ],
    random,
  );
  const view = shuffled(PORTRAITS, random);
  return requirements.map((conditions, index) => ({
    id: `${gameId}-noble-${index + 1}`,
    portrait: view[index],
    points: 3,
    requirements: conditions,
  }));
}
