import {
  CHIP_DIAMETER_M,
  type ChipDenomination,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "./table-model.ts";

export const SELECTED_CHIPS_PER_STACK = 10;
const BOARD_GAP = 0.018;
const FELT_NEAR_EDGE = 0.58;
const PITCH = CHIP_DIAMETER_M + 0.009;

/** 選択したチップを並べる場所。ボードの手前から、フェルトの手前の縁までを使う。 */
export type SelectedChipArea = {
  board: { x: number; z: number; width: number; depth: number };
  feltNearEdge: number;
};

/** 選択チップの置き場の配置。`V` は選択する1枚の表現(ROULETTE は額面)。 */
export type SelectedChipLayout<V> = {
  visibleLimit: number;
  entryZ: number;
  layout(owner: ChipOwner, values: readonly V[]): StackSpec[];
};

export function createSelectedChipLayout<V>(
  area: SelectedChipArea,
  toChip: (value: V, id: string, owner: ChipOwner) => ChipRecord,
): SelectedChipLayout<V> {
  const { board } = area;
  const firstZ = board.z + board.depth / 2 + CHIP_DIAMETER_M / 2 + BOARD_GAP;
  const sideColumns = Math.floor((board.width / 2 - CHIP_DIAMETER_M / 2) / PITCH);
  const columns = sideColumns * 2 + 1;
  const rows = 1 + Math.floor((area.feltNearEdge - CHIP_DIAMETER_M / 2 - firstZ) / PITCH);
  return {
    visibleLimit: columns * rows * SELECTED_CHIPS_PER_STACK,
    entryZ: area.feltNearEdge - CHIP_DIAMETER_M / 2,
    layout(owner, values) {
      const visible = Math.min(values.length, columns * rows * SELECTED_CHIPS_PER_STACK);
      const stacks: StackSpec[] = [];
      for (let start = 0; start < visible; start += SELECTED_CHIPS_PER_STACK) {
        const index = stacks.length;
        const column = index % columns;
        const horizontal = Math.ceil(column / 2) * (column % 2 ? 1 : -1);
        stacks.push({
          x: board.x + horizontal * PITCH,
          z: firstZ + Math.floor(index / columns) * PITCH,
          chips: values
            .slice(start, Math.min(start + SELECTED_CHIPS_PER_STACK, visible))
            .map((value, offset) => toChip(value, `selected:${start + offset}`, owner)),
        });
      }
      return stacks;
    },
  };
}

export const ROULETTE_SELECTED_CHIP_AREA: SelectedChipArea = {
  board: TABLE_ANCHORS.board,
  feltNearEdge: FELT_NEAR_EDGE,
};
export const ROULETTE_SELECTED_CHIP_LAYOUT = createSelectedChipLayout<ChipDenomination>(
  ROULETTE_SELECTED_CHIP_AREA,
  (denomination, id, owner) => ({ id, denomination, owner, location: "selected-chips" }),
);
export const SELECTED_CHIP_VISIBLE_LIMIT = ROULETTE_SELECTED_CHIP_LAYOUT.visibleLimit;
export const SELECTED_CHIP_ENTRY_Z = ROULETTE_SELECTED_CHIP_LAYOUT.entryZ;
export const PLAYER_CHIP_EXIT_Z = TABLE_SIZE.depth / 2 + 1.25;

export function layoutSelectedChips(
  owner: ChipOwner,
  values: readonly ChipDenomination[],
): StackSpec[] {
  return ROULETTE_SELECTED_CHIP_LAYOUT.layout(owner, values);
}
