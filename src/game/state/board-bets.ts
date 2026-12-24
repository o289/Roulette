import {
  CHIP_OWNERS,
  isChipDenomination,
  type ChipDenomination,
  type ChipOwner,
} from "./chip-model.ts";
import type { RouletteVariant } from "../../../shared/roulette.ts";
import { getBoardBet } from "../board/board-model.ts";
import { canPlaceVariantBet } from "../../../shared/game-modes/roulette-rules.ts";

export type PlacedBetChip = Readonly<{
  id: string;
  owner: ChipOwner;
  betId: string;
  amount: number;
  batchId?: string;
}>;
export type AddBetChipInput = Readonly<{
  playerId: ChipOwner;
  betId: string;
  chipId: string;
  amount: number;
}>;

/** ローカルの盤面台帳にチップを1枚追加する。入力が拒否された場合は元の配列を返す。 */
export function addBetChip(
  chips: readonly PlacedBetChip[],
  input: AddBetChipInput | null | undefined,
  accepting: boolean | undefined,
  variant?: RouletteVariant,
): readonly PlacedBetChip[] {
  if (accepting !== true || !input) return chips;
  const { playerId, betId, chipId, amount } = input;
  if (
    typeof playerId !== "string" ||
    !Object.hasOwn(CHIP_OWNERS, playerId) ||
    typeof betId !== "string" ||
    !getBoardBet(betId, variant) ||
    typeof chipId !== "string" ||
    !chipId.trim() ||
    !Number.isFinite(amount) ||
    amount <= 0
  )
    return chips;
  if (!canPlaceVariantBet(chips, playerId, betId, variant ?? "european")) return chips;
  if (chips.some((item) => item.id === chipId)) return chips;
  return [...chips, { id: chipId, owner: playerId, betId, amount }];
}

export type AddBetBatchInput = Readonly<{
  playerId: ChipOwner;
  betId: string;
  batchId: string;
  denominations: readonly ChipDenomination[];
}>;

export function addBetBatch(
  chips: readonly PlacedBetChip[],
  { playerId, betId, batchId, denominations }: AddBetBatchInput,
  accepting: boolean,
  variant?: RouletteVariant,
): readonly PlacedBetChip[] {
  if (
    !accepting ||
    !getBoardBet(betId, variant) ||
    !Object.hasOwn(CHIP_OWNERS, playerId) ||
    !batchId.trim() ||
    !denominations.length ||
    !denominations.every(isChipDenomination)
  )
    return chips;
  if (!canPlaceVariantBet(chips, playerId, betId, variant ?? "european")) return chips;
  const batch = denominations.map((amount, index) => ({
    id: `${batchId}:${index}`,
    owner: playerId,
    betId,
    amount,
    batchId,
  }));
  const ids = new Set(batch.map((item) => item.id));
  if (chips.some((item) => item.batchId === batchId || ids.has(item.id))) return chips;
  return [...chips, ...batch];
}

export function undoBetChip(
  chips: readonly PlacedBetChip[],
  owner?: ChipOwner,
): readonly PlacedBetChip[] {
  let index = chips.length - 1;
  while (index >= 0 && owner && chips[index].owner !== owner) index--;
  const last = chips[index];
  if (!last) return chips;
  return last.batchId
    ? chips.filter((item) => item.owner !== last.owner || item.batchId !== last.batchId)
    : chips.filter((item) => item.id !== last.id);
}
