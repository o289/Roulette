import { CHIP_OWNERS, type ChipOwner } from './chip-model.ts';
import { getBoardBet } from './board-model.ts';

export type PlacedBetChip = Readonly<{ id: string; owner: ChipOwner; betId: string; amount: number }>;
export type AddBetChipInput = Readonly<{ playerId: ChipOwner; betId: string; chipId: string; amount: number }>;

/** Add one chip to the local board ledger; rejected input returns the original array. */
export function addBetChip(
  chips: readonly PlacedBetChip[],
  input: AddBetChipInput | null | undefined,
  accepting: boolean | undefined,
): readonly PlacedBetChip[] {
  if (accepting !== true || !input) return chips;
  const { playerId, betId, chipId, amount } = input;
  if (typeof playerId !== 'string' || !Object.hasOwn(CHIP_OWNERS, playerId) || typeof betId !== 'string' || !getBoardBet(betId) || typeof chipId !== 'string' || !chipId.trim() || !Number.isFinite(amount) || amount <= 0) return chips;
  if (chips.some((item) => item.id === chipId)) return chips;
  return [...chips, { id: chipId, owner: playerId, betId, amount }];
}

export function undoBetChip(chips: readonly PlacedBetChip[]): readonly PlacedBetChip[] {
  return chips.length ? chips.slice(0, -1) : chips;
}
