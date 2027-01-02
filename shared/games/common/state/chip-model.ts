export const CHIP_DIAMETER_M = 0.039;
export const CHIP_THICKNESS_M = 0.0033;

export const CHIP_OWNERS = {
  red: { name: "Rouge", color: "#8f1e20" },
  blue: { name: "Saphir", color: "#244b79" },
  green: { name: "Émeraude", color: "#17623e" },
  black: { name: "Onyx", color: "#24211f" },
  gold: { name: "Or", color: "#bb8021" },
  purple: { name: "Améthyste", color: "#65336e" },
} as const;

export type ChipOwner = keyof typeof CHIP_OWNERS;
export const CHIP_PLAYER_NUMBERS: Readonly<Record<ChipOwner, number>> = {
  red: 1,
  blue: 2,
  green: 3,
  black: 4,
  gold: 5,
  purple: 6,
};
export type ChipUnitValues = Record<ChipOwner, number>;
export const DEFAULT_CHIP_UNIT_VALUES: Readonly<ChipUnitValues> = {
  red: 1,
  blue: 1,
  green: 1,
  black: 1,
  gold: 1,
  purple: 1,
};
export const CHIP_DENOMINATIONS = [2.5, 5, 10, 25, 100, 500, 1000] as const;
export type ChipDenomination = (typeof CHIP_DENOMINATIONS)[number];
/** すべての金額の最小の単位。2.5の倍数は、浮動小数点でも誤差なく足し引きできる。 */
export const CHIP_AMOUNT_UNIT = 2.5;
/** 2.5の額面ボタンがないゲーム(SPLENDER ROULETTE と GRAND SEVEN)の額面ボタン。 */
export const DENOMINATIONS_FROM_FIVE: readonly ChipDenomination[] = CHIP_DENOMINATIONS.filter(
  (value) => value !== CHIP_AMOUNT_UNIT,
);
export function isChipDenomination(value: number): value is ChipDenomination {
  return (CHIP_DENOMINATIONS as readonly number[]).includes(value);
}
/** チップの色は、置いた人ではなく金額で決まる。`scripts/chip-model/build.py` の確認画像も、ここを読む。 */
export const CHIP_DENOMINATION_COLORS: Readonly<Record<ChipDenomination, string>> = {
  2.5: "#77cff7",
  5: "#ec6367",
  10: "#a26cc5",
  25: "#63c181",
  100: "#6384e8",
  500: "#f88bb6",
  1000: "#616061",
};
/** 中央の金額の文字の色(額面の色を暗くした色)。 */
export const CHIP_DENOMINATION_TEXT_COLORS: Readonly<Record<ChipDenomination, string>> = {
  2.5: "#66747e",
  5: "#996767",
  10: "#756780",
  25: "#66796b",
  100: "#666b8e",
  500: "#986675",
  1000: "#656565",
};
/** 額面を持たないチップ(開発デモの選択表示など)の色。人の色は使わない。 */
export const CHIP_BLANK_COLOR = "#b8ab90";
export function chipColor(denomination: ChipDenomination | undefined) {
  return denomination === undefined ? CHIP_BLANK_COLOR : CHIP_DENOMINATION_COLORS[denomination];
}
/** NPC と自動BETが、割合で決める額の単位。2.5は、端数やあまりが出た時だけ使う。 */
export const AUTO_AMOUNT_UNIT = 5;
export function isChipAmount(value: number) {
  return value >= 0 && Number.isSafeInteger(value / CHIP_AMOUNT_UNIT);
}
export const floorToUnit = (amount: number, unit: number) => Math.floor(amount / unit) * unit;
export const ceilToUnit = (amount: number, unit: number) => Math.ceil(amount / unit) * unit;
export type ChipRecord = {
  id: string;
  owner: ChipOwner;
  location: string;
  denomination?: ChipDenomination;
};
export type ChipPose = { x: number; y: number; z: number; yaw: number };

export function chipUnitValue(
  owner: ChipOwner,
  unitValues: Readonly<ChipUnitValues> = DEFAULT_CHIP_UNIT_VALUES,
) {
  const value = unitValues[owner];
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(`Invalid unit value for ${owner}.`);
  return value;
}

export function stackHeight(count: number) {
  if (!Number.isInteger(count) || count < 0)
    throw new RangeError("Chip count must be a nonnegative integer.");
  return count * CHIP_THICKNESS_M;
}

export function chipPose(chip: ChipRecord, index: number, baseX = 0, baseZ = 0): ChipPose {
  if (!Number.isInteger(index) || index < 0)
    throw new RangeError("Chip index must be a nonnegative integer.");
  const noise = stableNoise(`${chip.location}:${chip.id}`);
  return {
    x: baseX + (noise.x - 0.5) * 0.001,
    y: (index + 0.5) * CHIP_THICKNESS_M,
    z: baseZ + (noise.z - 0.5) * 0.001,
    yaw: (noise.yaw - 0.5) * 0.09,
  };
}

export function chipStackHeight(chips: readonly ChipRecord[]) {
  return stackHeight(chips.length);
}

export function validateChipStack(chips: readonly ChipRecord[]) {
  const ids = new Set<string>();
  const location = chips[0]?.location;
  const poses = chips.map((chip, index) => {
    if (ids.has(chip.id)) throw new Error(`Duplicate chip id: ${chip.id}`);
    ids.add(chip.id);
    if (!(chip.owner in CHIP_OWNERS)) throw new Error(`Unknown chip owner: ${chip.owner}`);
    if (!chip.location || chip.location !== location)
      throw new Error("A chip stack must keep a single logical location.");
    return chipPose(chip, index);
  });
  for (let i = 1; i < poses.length; i++) {
    const verticalGap = poses[i].y - poses[i - 1].y;
    if (Math.abs(verticalGap - CHIP_THICKNESS_M) > 1e-9)
      throw new Error("Stack spacing differs from the physical chip thickness.");
    const lateral = Math.hypot(poses[i].x - poses[i - 1].x, poses[i].z - poses[i - 1].z);
    if (lateral >= CHIP_DIAMETER_M)
      throw new Error("Stacked chips no longer overlap in plan view.");
  }
  return { count: chips.length, height: stackHeight(chips.length), uniqueIds: ids.size, poses };
}

function stableNoise(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  const next = (salt: number) => (Math.imul(unsigned ^ salt, 2246822519) >>> 0) / 0xffffffff;
  return { x: next(0x9e3779b9), z: next(0x85ebca6b), yaw: next(0xc2b2ae35) };
}
