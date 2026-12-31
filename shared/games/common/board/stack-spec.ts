import type { ChipRecord } from "../state/chip-model.ts";

/** 盤や卓に積むコインの束の、中身と位置。 */
export type StackSpec = {
  chips: readonly ChipRecord[];
  x: number;
  z: number;
  uprightY?: number;
  baseY?: number;
};
