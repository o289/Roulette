import {
  DEFAULT_ROULETTE_VARIANT,
  DOUBLE_ZERO,
  EUROPEAN_RED_NUMBERS,
  JEWEL_POCKETS,
  pocketLabel,
  type RouletteVariant,
} from "../../../shared/roulette.ts";
import {
  ALL_JEWELS_BET_ID,
  JEWELRY_VARIANT_RULES,
  isJewelryBetId,
} from "../../../shared/game-modes/roulette-rules.ts";

export const BOARD_TEXTURE_SIZE = { width: 3200, height: 1400 } as const;
export const BOARD_METERS = { width: 1.55, height: 0.678 } as const;
export const BOARD = {
  frame: { x: 84, y: 74, width: 3032, height: 1252 },
  zero: { x: 180, y: 150, width: 180, height: 630 },
  numbers: { x: 360, y: 150, width: 2400, height: 630 },
  payout: { x: 2760, y: 150, width: 260, height: 630 },
  cellWidth: 200,
  rowHeight: 210,
  dozens: { x: 360, y: 780, width: 2400, height: 190 },
  outside: { x: 360, y: 970, width: 2400, height: 190 },
} as const;
export const JEWEL_BAND = { y: 8, height: 134 } as const;
export const ALL_JEWELS_ZONE: Rect = {
  x: BOARD.outside.x + BOARD.outside.width / 3,
  y: BOARD.outside.y + BOARD.outside.height,
  width: BOARD.outside.width / 3,
  height: BOARD.outside.height,
};
export const JEWELRY_FRAME_BOTTOM = 1390;
export const BOARD_HIT_TOLERANCE = 15;
export const BOARD_HIT_TUNING = Object.freeze({
  splitHalfWidth: BOARD_HIT_TOLERANCE,
  cornerHalfWidth: BOARD_HIT_TOLERANCE,
  streetHalfHeight: BOARD_HIT_TOLERANCE,
  zeroSplitHalfWidth: BOARD_HIT_TOLERANCE,
  hysteresisExtra: 6,
});

const SPLIT_MULTIPLIER = 17;
export const PAYOUT_MULTIPLIERS = {
  straight: 35,
  split: SPLIT_MULTIPLIER,
  street: 11,
  corner: 8,
  line: 5,
  dozen: 2,
  column: 2,
  outside: 1,
  zeroSplit: SPLIT_MULTIPLIER,
  zeroTrio: 11,
  zeroFour: 8,
  courtesy: SPLIT_MULTIPLIER,
  jewelPool: JEWELRY_VARIANT_RULES.allJewelsProfitMultiplier,
} as const;

export type BetKind = keyof typeof PAYOUT_MULTIPLIERS;
export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
export type RouletteBet = {
  readonly id: string;
  readonly priority: number;
  readonly regions: readonly Rect[];
  readonly type: BetKind;
  readonly numbers: readonly number[];
  readonly multiplier: number;
  readonly label: string;
  readonly anchor: Point;
  readonly zone: Rect | null;
};

const ROW_SETS: ReadonlyArray<ReadonlyArray<number>> = [
  Array.from({ length: 12 }, (_, column) => column * 3 + 3),
  Array.from({ length: 12 }, (_, column) => column * 3 + 2),
  Array.from({ length: 12 }, (_, column) => column * 3 + 1),
];
const DOZEN_ZONES: ReadonlyArray<{ label: string; numbers: number[]; zone: Rect }> = [1, 2, 3].map(
  (dozen) => ({
    label: `${dozen}${dozen === 1 ? "st" : dozen === 2 ? "nd" : "rd"} 12`,
    numbers: Array.from({ length: 12 }, (_, i) => (dozen - 1) * 12 + i + 1),
    zone: {
      x: BOARD.dozens.x + (dozen - 1) * 800,
      y: BOARD.dozens.y,
      width: 800,
      height: BOARD.dozens.height,
    },
  }),
);
const COURTESY_WIDTH = 310;
const COURTESY_INSET = 22;
export const COURTESY_ZONE: Rect = {
  x: DOZEN_ZONES[2].zone.x - COURTESY_WIDTH / 2,
  y: BOARD.dozens.y + COURTESY_INSET,
  width: COURTESY_WIDTH,
  height: BOARD.dozens.height - 2 * COURTESY_INSET,
};
const OUTSIDE_ZONES: ReadonlyArray<{ label: string; numbers: number[]; zone: Rect }> = [
  { label: "1 to 18", numbers: range(1, 18), zone: outsideRect(0) },
  { label: "EVEN", numbers: range(1, 36).filter((n) => n % 2 === 0), zone: outsideRect(1) },
  {
    label: "RED",
    numbers: Array.from(EUROPEAN_RED_NUMBERS).sort((a, b) => a - b),
    zone: outsideRect(2),
  },
  {
    label: "BLACK",
    numbers: range(1, 36).filter((n) => !EUROPEAN_RED_NUMBERS.has(n)),
    zone: outsideRect(3),
  },
  { label: "ODD", numbers: range(1, 36).filter((n) => n % 2 === 1), zone: outsideRect(4) },
  { label: "19 to 36", numbers: range(19, 36), zone: outsideRect(5) },
];

function outsideRect(index: number): Rect {
  return {
    x: BOARD.outside.x + index * 400,
    y: BOARD.outside.y,
    width: 400,
    height: BOARD.outside.height,
  };
}
function range(start: number, end: number) {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}
function cellNumber(row: number, column: number) {
  return ROW_SETS[row]?.[column] ?? null;
}
function sorted(numbers: number[]) {
  return [...new Set(numbers)].sort((a, b) => a - b);
}
function contains(rect: Rect, p: Point) {
  return (
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
  );
}

export function numberCellRect(number: number): Rect | null {
  if (!Number.isInteger(number) || number < 1 || number > 36) return null;
  const column = Math.floor((number - 1) / 3),
    row = 2 - ((number - 1) % 3);
  return cellRect(row, column);
}
export function jewelCellRect(number: number): Rect | null {
  if (![12, 15, 18, 21, 24, 27].includes(number)) return null;
  const cell = numberCellRect(number);
  return cell ? { x: cell.x, y: JEWEL_BAND.y, width: cell.width, height: JEWEL_BAND.height } : null;
}
export function zeroCells(variant: RouletteVariant): readonly { number: number; rect: Rect }[] {
  const rect = BOARD.zero;
  if (variant === "european") return [{ number: 0, rect }];
  const height = rect.height / 2;
  return [
    { number: DOUBLE_ZERO, rect: { ...rect, height } },
    { number: 0, rect: { ...rect, y: rect.y + height, height } },
  ];
}
function cellRect(row: number, column: number): Rect {
  return {
    x: BOARD.numbers.x + column * BOARD.cellWidth,
    y: BOARD.numbers.y + row * BOARD.rowHeight,
    width: BOARD.cellWidth,
    height: BOARD.rowHeight,
  };
}
function center(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

// 変更不可の定義一式でヒット判定、台帳、コイン配置を統一する。
const region = (x: number, y: number, radius = BOARD_HIT_TOLERANCE): Rect => ({
  x: x - radius,
  y: y - radius,
  width: radius * 2,
  height: radius * 2,
});
const makeId = (type: BetKind, nums: readonly number[]) =>
  `${type}:${[...nums].sort((a, b) => a - b).join("-")}`;
const definitions: RouletteBet[] = [];
function add(
  type: BetKind,
  nums: number[],
  anchor: Point,
  zones: Rect[] = [region(anchor.x, anchor.y)],
  label?: string,
  zone: Rect | null = null,
  target = definitions,
) {
  const clean = sorted(nums),
    id = makeId(type, clean);
  const old = target.find((item) => item.id === id);
  if (old) {
    (old.regions as Rect[]).push(...zones);
    return;
  }
  const priority = (
    {
      zeroFour: 10,
      zeroTrio: 10,
      corner: 10,
      line: 20,
      split: 30,
      zeroSplit: 30,
      street: 40,
      jewelPool: 50,
      straight: 50,
      courtesy: 55,
      dozen: 60,
      column: 60,
      outside: 70,
    } as const
  )[type];
  target.push({
    id: type === "jewelPool" ? ALL_JEWELS_BET_ID : id,
    priority,
    regions: zones,
    type,
    numbers: clean,
    multiplier: PAYOUT_MULTIPLIERS[type],
    label: label ?? clean.map(pocketLabel).join(" / "),
    anchor,
    zone,
  });
}
for (let n = 1; n <= 36; n++) {
  const r = 2 - ((n - 1) % 3),
    c = Math.floor((n - 1) / 3),
    z = cellRect(r, c);
  add("straight", [n], center(z), [z], String(n), z);
}
add(
  "straight",
  [0],
  { x: BOARD.zero.x + BOARD.zero.width / 2, y: BOARD.zero.y + BOARD.zero.height / 2 },
  [BOARD.zero],
  "0",
  BOARD.zero,
);
for (let c = 0; c < 12; c++)
  for (let r = 0; r < 3; r++) {
    const n = cellNumber(r, c)!;
    if (c < 11) {
      const x = BOARD.numbers.x + (c + 1) * BOARD.cellWidth,
        y = BOARD.numbers.y + r * BOARD.rowHeight,
        w = BOARD_HIT_TUNING.splitHalfWidth;
      add("split", [n, cellNumber(r, c + 1)!], { x, y: y + BOARD.rowHeight / 2 }, [
        { x: x - w, y: y + w, width: 2 * w, height: BOARD.rowHeight - 2 * w },
      ]);
    }
    if (r < 2) {
      const x = BOARD.numbers.x + c * BOARD.cellWidth,
        y = BOARD.numbers.y + (r + 1) * BOARD.rowHeight,
        w = BOARD_HIT_TUNING.splitHalfWidth;
      add("split", [n, cellNumber(r + 1, c)!], { x: x + BOARD.cellWidth / 2, y }, [
        { x: x + w, y: y - w, width: BOARD.cellWidth - 2 * w, height: 2 * w },
      ]);
    }
    if (c < 11 && r < 2) {
      const x = BOARD.numbers.x + (c + 1) * BOARD.cellWidth,
        y = BOARD.numbers.y + (r + 1) * BOARD.rowHeight,
        w = BOARD_HIT_TUNING.cornerHalfWidth;
      add(
        "corner",
        [n, cellNumber(r, c + 1)!, cellNumber(r + 1, c)!, cellNumber(r + 1, c + 1)!],
        { x, y },
        [region(x, y, w)],
      );
    }
    if (r === 0) {
      const x = BOARD.numbers.x + c * BOARD.cellWidth,
        y = BOARD.numbers.y + BOARD.numbers.height,
        h = BOARD_HIT_TUNING.streetHalfHeight;
      add(
        "street",
        [cellNumber(0, c)!, cellNumber(1, c)!, cellNumber(2, c)!],
        { x: x + BOARD.cellWidth / 2, y },
        [{ x, y: y - h, width: BOARD.cellWidth, height: 2 * h }],
      );
    }
  }
for (let b = 1; b < 12; b++)
  add(
    "line",
    [0, 1, 2].flatMap((r) => [cellNumber(r, b - 1)!, cellNumber(r, b)!]),
    { x: BOARD.numbers.x + b * BOARD.cellWidth, y: BOARD.numbers.y + BOARD.numbers.height },
  );
for (let r = 0; r < 3; r++) {
  const y = BOARD.zero.y + r * BOARD.rowHeight,
    w = BOARD_HIT_TUNING.zeroSplitHalfWidth;
  add(
    "zeroSplit",
    [0, cellNumber(r, 0)!],
    { x: BOARD.zero.x + BOARD.zero.width, y: y + BOARD.rowHeight / 2 },
    [{ x: BOARD.zero.x + BOARD.zero.width - w, y, width: 2 * w, height: BOARD.rowHeight }],
  );
}
add("zeroTrio", [0, 2, 3], {
  x: BOARD.zero.x + BOARD.zero.width,
  y: BOARD.zero.y + BOARD.rowHeight,
});
add("zeroTrio", [0, 1, 2], {
  x: BOARD.zero.x + BOARD.zero.width,
  y: BOARD.zero.y + 2 * BOARD.rowHeight,
});
add("zeroFour", [0, 1, 2, 3], {
  x: BOARD.zero.x + BOARD.zero.width,
  y: BOARD.numbers.y + BOARD.numbers.height,
});
for (const d of DOZEN_ZONES) add("dozen", d.numbers, center(d.zone), [d.zone], d.label, d.zone);
for (let r = 0; r < 3; r++) {
  const z = {
    x: BOARD.payout.x,
    y: BOARD.payout.y + r * BOARD.rowHeight,
    width: BOARD.payout.width,
    height: BOARD.rowHeight,
  };
  add(
    "column",
    range(0, 11).map((c) => ROW_SETS[r][c]),
    center(z),
    [z],
    "2 to 1",
    z,
  );
}
for (const o of OUTSIDE_ZONES) add("outside", o.numbers, center(o.zone), [o.zone], o.label, o.zone);
export const BOARD_BETS = freezeBets(definitions);
const american: RouletteBet[] = [];
for (const { number, rect } of zeroCells("american")) {
  add("straight", [number], center(rect), [rect], pocketLabel(number), rect, american);
}

const { x, y, width, height } = BOARD.zero;
const seam = x + width;
const middle = y + height / 2;
const tolerance = BOARD_HIT_TUNING.zeroSplitHalfWidth;
add(
  "zeroSplit",
  [0, DOUBLE_ZERO],
  { x: x + width / 2, y: middle },
  [{ x, y: middle - tolerance, width, height: 2 * tolerance }],
  "0 / 00",
  null,
  american,
);
const zeroEdges = [
  { numbers: [DOUBLE_ZERO, 3], from: y, to: y + BOARD.rowHeight },
  { numbers: [DOUBLE_ZERO, 2], from: y + BOARD.rowHeight, to: middle },
  { numbers: [0, 2], from: middle, to: y + 2 * BOARD.rowHeight },
  { numbers: [0, 1], from: y + 2 * BOARD.rowHeight, to: y + height },
];
for (const { numbers, from, to } of zeroEdges) {
  add(
    "zeroSplit",
    numbers,
    { x: seam, y: (from + to) / 2 },
    [{ x: seam - tolerance, y: from, width: 2 * tolerance, height: to - from }],
    undefined,
    null,
    american,
  );
}
for (const { numbers, at } of [
  { numbers: [DOUBLE_ZERO, 2, 3], at: y + BOARD.rowHeight },
  { numbers: [0, DOUBLE_ZERO, 2], at: middle },
  { numbers: [0, 1, 2], at: y + 2 * BOARD.rowHeight },
]) {
  add("zeroTrio", numbers, { x: seam, y: at }, [region(seam, at)], undefined, null, american);
}
add(
  "courtesy",
  [0, DOUBLE_ZERO],
  center(COURTESY_ZONE),
  [COURTESY_ZONE],
  "0 / 00",
  COURTESY_ZONE,
  american,
);

function freezeBets(bets: RouletteBet[]): readonly RouletteBet[] {
  return Object.freeze(
    bets.map((bet) =>
      Object.freeze({
        ...bet,
        regions: Object.freeze([...bet.regions]),
        numbers: Object.freeze([...bet.numbers]),
      }),
    ),
  );
}

const AMERICAN_BETS = Object.freeze([
  ...BOARD_BETS.filter((bet) => !bet.numbers.includes(0)),
  ...freezeBets(american),
]);
const JEWEL_BETS: readonly RouletteBet[] = Object.freeze(
  JEWEL_POCKETS.map((pocket) => {
    const zone = jewelCellRect(pocket.after)!;
    return Object.freeze({
      id: `straight:${pocket.id}`,
      priority: 50,
      regions: Object.freeze([zone]),
      type: "straight" as const,
      numbers: Object.freeze([pocket.id]),
      multiplier: JEWELRY_VARIANT_RULES.straightMultiplier,
      label: pocket.name,
      anchor: Object.freeze(center(zone)),
      zone: Object.freeze(zone),
    });
  }),
);
const ALL_JEWELS_BET: RouletteBet = Object.freeze({
  id: ALL_JEWELS_BET_ID,
  priority: 50,
  regions: Object.freeze([ALL_JEWELS_ZONE]),
  type: "jewelPool",
  numbers: Object.freeze(JEWEL_POCKETS.map(({ id }) => id)),
  multiplier: JEWELRY_VARIANT_RULES.allJewelsProfitMultiplier,
  label: "全宝石",
  anchor: Object.freeze(center(ALL_JEWELS_ZONE)),
  zone: Object.freeze(ALL_JEWELS_ZONE),
});
const JEWELRY_BETS = Object.freeze([...AMERICAN_BETS, ...JEWEL_BETS, ALL_JEWELS_BET]);
export function isJewelryBet(betId: string) {
  return isJewelryBetId(betId);
}
const BOARD_BET_BY_ID = {
  european: new Map(BOARD_BETS.map((bet) => [bet.id, bet])),
  american: new Map(AMERICAN_BETS.map((bet) => [bet.id, bet])),
  jewelry: new Map(JEWELRY_BETS.map((bet) => [bet.id, bet])),
};
export function boardBets(variant: RouletteVariant): readonly RouletteBet[] {
  return variant === "jewelry" ? JEWELRY_BETS : variant === "american" ? AMERICAN_BETS : BOARD_BETS;
}
export function getBoardBet(
  id: string,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
): RouletteBet | null {
  return BOARD_BET_BY_ID[variant].get(id) ?? null;
}
export function resolveBoardBet(
  point: Point,
  previousId?: string | null,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
): { bet: RouletteBet | null; candidates: readonly RouletteBet[]; retained: boolean } {
  const top = variant === "jewelry" ? JEWEL_BAND.y : BOARD.numbers.y;
  const bottom = variant === "jewelry" ? JEWELRY_FRAME_BOTTOM : BOARD.frame.y + BOARD.frame.height;
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.y < top ||
    point.x > BOARD_TEXTURE_SIZE.width ||
    point.y > bottom
  )
    return { bet: null, candidates: [], retained: false };
  const candidates = boardBets(variant)
    .filter((b) => b.regions.some((r) => contains(r, point)))
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        Math.hypot(point.x - a.anchor.x, point.y - a.anchor.y) -
          Math.hypot(point.x - b.anchor.x, point.y - b.anchor.y) ||
        a.id.localeCompare(b.id),
    );
  let selected = candidates[0] ?? null;
  let retained = false;
  const previous = previousId ? getBoardBet(previousId, variant) : undefined;
  if (
    previous &&
    selected &&
    previous.type !== "courtesy" &&
    previous.id !== selected.id &&
    previous.priority <= selected.priority
  ) {
    const gap = Math.min(
      ...previous.regions.map((r) =>
        Math.hypot(
          Math.max(r.x - point.x, 0, point.x - (r.x + r.width)),
          Math.max(r.y - point.y, 0, point.y - (r.y + r.height)),
        ),
      ),
    );
    if (gap > 0 && gap <= BOARD_HIT_TUNING.hysteresisExtra) {
      selected = previous;
      retained = true;
    }
  }
  return { bet: selected, candidates, retained };
}

export function hitTestBoard(point: Point, variant?: RouletteVariant): RouletteBet | null {
  return resolveBoardBet(point, null, variant).bet;
}

export function betKindName(bet: RouletteBet) {
  return (
    {
      straight: "ストレート",
      split: "スプリット",
      street: "ストリート",
      corner: "コーナー",
      line: "シックスライン",
      dozen: "ダズン",
      column: "縦列",
      outside: "アウトサイド",
      zeroSplit: "ゼロスプリット",
      zeroTrio: "ゼロトリオ",
      jewelPool: "全宝石BET",
      zeroFour: "0-1-2-3",
      courtesy: "コーテシー・ベット",
    } satisfies Record<RouletteBet["type"], string>
  )[bet.type];
}
