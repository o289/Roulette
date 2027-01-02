import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import {
  CHIP_AMOUNT_UNIT,
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  floorToUnit,
  type ChipDenomination,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import { makeDenominations } from "../../../../shared/games/common/state/roulette-settlement.ts";
import { LAYOUT, onFelt } from "./layout.ts";

/**
 * この卓で今のチップを大きくする倍率。ここが返す `x`、`z`、`uprightY` は卓の座標(m)で、
 * 3D画面は、チップの入れ物をこの倍率にして、座標を同じ倍率で割ってから渡す。
 * 1枚の厚み(縦置きの間隔を含む)は、入れ物の中の単位なので、卓の上では倍率をかけた値になる。
 */
export const CHIP_SCALE = LAYOUT.chipDiameter / CHIP_DIAMETER_M;
/** 1つの置き場の列の高さの上限(今の卓のチップの山と同じ)。 */
const MAX_BET_CHIPS = 12;
/** トレーの1つの溝に見せる枚数。 */
const TRAY_CHIPS = 10;
/** トレーの溝ごとの額面(左から)。この卓に2.5の額面ボタンはないので、2.5は並べない。 */
const TRAY_VALUES: readonly ChipDenomination[] = [
  ...([5, 5, 10, 10, 25, 25] as const),
  ...([100, 100, 500, 500, 1000] as const),
];

const chips = (
  denominations: readonly ChipDenomination[],
  owner: ChipOwner,
  location: string,
): ChipRecord[] =>
  denominations.map((denomination, i) => ({
    id: `${location}-${i}`,
    owner,
    location,
    denomination,
  }));

/**
 * 1つの置き場(`spot`、卓の座標の m)に積むチップ。額を大きい額面から分け、色は額面で決まる。
 * `owner` はチップの記録の持ち主で、色には使わない。
 * 1列で上限の枚数まで(超える分は、小さい額面から省く。額は画面の数字で示す)。
 * 1列なので、隣り合う BET と追加BET の山は、上限の額でも重ならない。
 */
export function betStacks(
  amount: number,
  owner: ChipOwner,
  spot: { x: number; z: number },
): StackSpec[] {
  if (amount <= 0) return [];
  const values = makeDenominations(floorToUnit(amount, CHIP_AMOUNT_UNIT), MAX_BET_CHIPS);
  return [
    {
      chips: chips(values, owner, `grand-seven-${owner}`),
      x: spot.x,
      z: spot.z,
    },
  ];
}

/** ディーラーのチップトレー。見えない面を省くため、縦に並べる。 */
export function trayStacks(): StackSpec[] {
  const { y, length, slots, slotX, slotPitch, slotWidth } = LAYOUT.tray;
  const depth = TRAY_CHIPS * CHIP_THICKNESS_M * CHIP_SCALE;
  return Array.from({ length: slots }, (_, i) => ({
    chips: chips(Array(TRAY_CHIPS).fill(TRAY_VALUES[i]!), "red", `grand-seven-tray-${i}`),
    x: slotX + slotWidth / 2 + i * slotPitch,
    z: onFelt(0, y + length - 0.02 - depth / 2).z,
    uprightY: 0.005 + LAYOUT.chipDiameter / 2,
  }));
}
