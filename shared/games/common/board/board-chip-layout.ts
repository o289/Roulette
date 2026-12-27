import type { PlacedBetChip } from "../state/board-bets.ts";
import { BOARD_METERS, BOARD_TEXTURE_SIZE, type RouletteBet } from "./board-model.ts";
import { boardAnchorToLocal } from "./board-world.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_PLAYER_NUMBERS,
  CHIP_THICKNESS_M,
  isChipDenomination,
  type ChipOwner,
} from "../state/chip-model.ts";
import type { StackSpec } from "../../../../src/game/scene/chip-scene.ts";

const STACK_DIAMETER = CHIP_DIAMETER_M + 0.001; // Allow the existing chip pose variation.
const STACK_GAP = 0.004;
const BORDER_INSET = 0.004;
const STACK_PITCH = STACK_DIAMETER + STACK_GAP;

export type BetStackLayout = { mode: "stack" | "row" | "grid"; stacks: readonly StackSpec[] };

export function chipsByPlayer<T extends PlacedBetChip>(items: readonly T[]) {
  const byPlayer = new Map<ChipOwner, T[]>();
  for (const item of items) {
    const group = byPlayer.get(item.owner);
    if (group) group.push(item);
    else byPlayer.set(item.owner, [item]);
  }
  return [...byPlayer].sort(
    ([first], [second]) => CHIP_PLAYER_NUMBERS[first] - CHIP_PLAYER_NUMBERS[second],
  );
}

export function isOutsideBet(bet: RouletteBet) {
  return bet.type === "outside" || bet.type === "dozen" || bet.type === "column";
}

export type StraightPayoutLayout = { betId: string; at: { x: number; z: number } | null };

export function layoutBetChips(
  bet: RouletteBet,
  items: readonly PlacedBetChip[],
  payout?: StraightPayoutLayout,
): BetStackLayout {
  const center = boardAnchorToLocal(bet.anchor);
  const groups = chipsByPlayer(items);
  const makeStack = (chips: readonly PlacedBetChip[], x: number, z: number): StackSpec => ({
    x,
    z,
    chips: chips.map((item) => ({
      id: item.id,
      owner: item.owner,
      location: `board-${bet.id}`,
      denomination: item.batchId && isChipDenomination(item.amount) ? item.amount : undefined,
    })),
  });

  if (payout?.betId === bet.id) {
    const byOwner = groups.flatMap(([, chips]) => chips);
    const stake = byOwner.filter((chip) => chip.batchId !== "round-payout");
    const won = byOwner.filter((chip) => chip.batchId === "round-payout");
    const stacks = [makeStack(stake, center.x, center.z)];
    if (payout.at) stacks.push(makeStack(won, payout.at.x, payout.at.z));
    return { mode: "row", stacks };
  }

  const zone = bet.zone;
  if (isOutsideBet(bet) && zone) {
    const width = (zone.width * BOARD_METERS.width) / BOARD_TEXTURE_SIZE.width - 2 * BORDER_INSET;
    const depth =
      (zone.height * BOARD_METERS.height) / BOARD_TEXTURE_SIZE.height - 2 * BORDER_INSET;
    const columns = Math.min(groups.length, Math.floor((width + STACK_GAP) / STACK_PITCH));
    const rows = columns > 0 ? Math.ceil(groups.length / columns) : Infinity;
    if (columns > 0 && rows <= Math.floor((depth + STACK_GAP) / STACK_PITCH)) {
      const stacks = groups.map(([, chips], index) => {
        const row = Math.floor(index / columns);
        const countInRow = Math.min(columns, groups.length - row * columns);
        const x = center.x + ((index % columns) - (countInRow - 1) / 2) * STACK_PITCH;
        const z = center.z + (row - (rows - 1) / 2) * STACK_PITCH;
        return makeStack(chips, x, z);
      });
      return { mode: rows === 1 ? "row" : "grid", stacks };
    }
  }
  return {
    mode: "stack",
    stacks: groups.length
      ? [
          makeStack(
            groups.flatMap(([, group]) => group),
            center.x,
            center.z,
          ),
        ]
      : [],
  };
}

type Vector = { x: number; y: number; z: number };

/** 選択レイと表示中のコイン積み上げ範囲が交差する最近点を返す。 */
export function stackRayDistance(
  origin: Vector,
  direction: Vector,
  stack: StackSpec,
  baseY: number,
) {
  const x = origin.x - stack.x;
  const z = origin.z - stack.z;
  const radius = STACK_DIAMETER / 2;
  const a = direction.x ** 2 + direction.z ** 2;
  const b = x * direction.x + z * direction.z;
  const c = x * x + z * z - radius ** 2;
  const root = b * b - a * c;
  if (root < 0 || (a < 1e-12 && c > 0)) return Infinity;

  const nearWall = a < 1e-12 ? -Infinity : (-b - Math.sqrt(root)) / a;
  const farWall = a < 1e-12 ? Infinity : (-b + Math.sqrt(root)) / a;
  const top = baseY + stack.chips.length * CHIP_THICKNESS_M;
  if (Math.abs(direction.y) < 1e-12) {
    const near = Math.max(nearWall, 0);
    return origin.y >= baseY && origin.y <= top && near <= farWall ? near : Infinity;
  }
  const baseT = (baseY - origin.y) / direction.y;
  const topT = (top - origin.y) / direction.y;
  const near = Math.max(nearWall, Math.min(baseT, topT), 0);
  return near <= Math.min(farWall, Math.max(baseT, topT)) ? near : Infinity;
}
