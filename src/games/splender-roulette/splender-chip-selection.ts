import {
  blocksOutsideBet,
  isOutsideBet,
  type SplenderAsset,
  type SplenderBalance,
  type SplenderBetPayload,
  type SplenderGemAsset,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import {
  boardBets,
  getBoardBet,
  type RouletteBet,
} from "../../../shared/games/common/board/board-model.ts";
import type { ChipDenomination } from "../../../shared/games/common/state/chip-model.ts";

/** 選択した1枚。コインは額面、宝石は種類(1個を1単位とする)。 */
export type SelectedChip = { kind: "coin"; value: ChipDenomination } | { kind: SplenderGemAsset };
export type ChipSelection = readonly SelectedChip[];

export const chipAsset = (chip: SelectedChip): SplenderAsset => chip.kind;

/** 選択中の資産。1ラウンドで使える資産は1種類だけなので、最初に選んだ1枚で決まる。 */
export const selectionAsset = (selection: ChipSelection): SplenderAsset | null =>
  selection.length ? chipAsset(selection[0]) : null;

const sameChip = (a: SelectedChip, b: SelectedChip) =>
  a.kind === b.kind && (a.kind !== "coin" || (b.kind === "coin" && a.value === b.value));

/**
 * もう1枚選べるか。
 * - すでにBETを置いている(`locked`)場合は、同じ資産だけ。
 * - すでに選んでいる場合は、同じ資産だけ(コインと宝石、宝石どうしを混ぜない)。
 * - 保有している枚数まで。
 */
export function canSelect(
  selection: ChipSelection,
  chip: SelectedChip,
  held: SplenderBalance,
  locked: SplenderAsset | undefined,
): boolean {
  const asset = chipAsset(chip);
  if (locked && locked !== asset) return false;
  const current = selectionAsset(selection);
  if (current && current !== asset) return false;
  const count = selection.filter((item) => sameChip(item, chip)).length;
  return chip.kind === "coin" ? count < held.coin[chip.value] : count < held[chip.kind];
}

export function selectChip(
  selection: ChipSelection,
  chip: SelectedChip,
  held: SplenderBalance,
  locked: SplenderAsset | undefined,
): ChipSelection {
  return canSelect(selection, chip, held, locked) ? [...selection, chip] : selection;
}

export const undoSelection = (selection: ChipSelection): ChipSelection => selection.slice(0, -1);

/** 選択の合計。コインは額面の合計、宝石は個数。 */
export function selectionAmount(selection: ChipSelection): number {
  return selection.reduce((sum, chip) => sum + (chip.kind === "coin" ? chip.value : 1), 0);
}

export const selectedCoinValues = (selection: ChipSelection): ChipDenomination[] =>
  selection.flatMap((chip) => (chip.kind === "coin" ? [chip.value] : []));

export function selectedGemCount(selection: ChipSelection, kind: SplenderGemAsset): number {
  return selection.filter((chip) => chip.kind === kind).length;
}

/** サーバーへ送るBETの内容。選択が空なら `null`。 */
export function selectionPayload(selection: ChipSelection): SplenderBetPayload | null {
  const asset = selectionAsset(selection);
  if (!asset) return null;
  if (asset === "coin") return { asset, values: selectedCoinValues(selection) };
  return { asset, count: selection.length };
}

/** 選択をこのBETの場所へ置けるか。万能宝石は外側の賭けに使えない。 */
export const canDropOn = (selection: ChipSelection, bet: RouletteBet): boolean =>
  selection.length > 0 && !(selectionAsset(selection) === "wild" && isOutsideBet(bet));

/** 盤で暗くする外側のマス。置いたBETと、選んでいる資産で決まる。 */
export function dimmedOutsideBets(
  ownBets: readonly { betId: string; asset: SplenderAsset }[],
  selected: SplenderAsset | null,
): readonly RouletteBet[] {
  const asset = selected ?? ownBets[0]?.asset ?? null;
  const placed = ownBets.map(({ betId }) => getBoardBet(betId, "jewelry")!);
  return boardBets("jewelry").filter((bet) => blocksOutsideBet(bet, asset, placed));
}
