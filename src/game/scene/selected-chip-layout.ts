import { CHIP_DIAMETER_M, type ChipDenomination, type ChipOwner } from "../state/chip-model.ts";
import type { StackSpec } from "./chip-scene.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "./table-model.ts";

export const SELECTED_CHIPS_PER_STACK = 10;
const BOARD_GAP = 0.018;
const FELT_NEAR_EDGE = 0.58;
const PITCH = CHIP_DIAMETER_M + 0.009;
const board = TABLE_ANCHORS.board;
const firstZ = board.z + board.depth / 2 + CHIP_DIAMETER_M / 2 + BOARD_GAP;
const sideColumns = Math.floor((board.width / 2 - CHIP_DIAMETER_M / 2) / PITCH);
const columns = sideColumns * 2 + 1;
const rows = 1 + Math.floor((FELT_NEAR_EDGE - CHIP_DIAMETER_M / 2 - firstZ) / PITCH);
export const SELECTED_CHIP_VISIBLE_LIMIT = columns * rows * SELECTED_CHIPS_PER_STACK;
export const SELECTED_CHIP_ENTRY_Z = FELT_NEAR_EDGE - CHIP_DIAMETER_M / 2;
export const PLAYER_CHIP_EXIT_Z = TABLE_SIZE.depth / 2 + 1.25;

export function layoutSelectedChips(
  owner: ChipOwner,
  values: readonly ChipDenomination[],
): StackSpec[] {
  const visible = Math.min(values.length, SELECTED_CHIP_VISIBLE_LIMIT);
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
        .map((denomination, offset) => ({
          id: `selected:${start + offset}`,
          denomination,
          owner,
          location: "selected-chips",
        })),
    });
  }
  return stacks;
}
