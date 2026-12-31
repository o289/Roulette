import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import { MIN_BET } from "../../../../shared/games/grand-seven/rules.ts";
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
const TRAY_OWNERS: readonly ChipOwner[] = [
  ...(["green", "green", "green", "red", "red", "red"] as const),
  ...(["black", "gold", "gold", "purple", "red"] as const),
];

const chips = (count: number, owner: ChipOwner, location: string): ChipRecord[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${location}-${i}`, owner, location }));

/**
 * 1つの置き場(`spot`、卓の座標の m)に積むチップ。`owner` はチップの色だけに使う。
 * 額は画面の数字で示すので、枚数は額が倍になるごとに増やし、1列で上限まで。
 * 1列なので、隣り合う BET と追加BET の山は、上限の額でも重ならない。
 */
export function betStacks(
  amount: number,
  owner: ChipOwner,
  spot: { x: number; z: number },
): StackSpec[] {
  if (amount <= 0) return [];
  const count = Math.round(2 * Math.log2(Math.max(1, amount / MIN_BET))) + 2;
  return [
    {
      chips: chips(Math.min(MAX_BET_CHIPS, count), owner, `grand-seven-${owner}`),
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
    chips: chips(TRAY_CHIPS, TRAY_OWNERS[i]!, `grand-seven-tray-${i}`),
    x: slotX + slotWidth / 2 + i * slotPitch,
    z: onFelt(0, y + length - 0.02 - depth / 2).z,
    uprightY: 0.005 + LAYOUT.chipDiameter / 2,
  }));
}
