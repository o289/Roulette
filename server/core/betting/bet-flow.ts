import type { BetCommand, BetStake } from "../../../shared/games/common/bet-command.ts";
import { canPlaceVariantBet } from "../../../shared/games/common/roulette-rules.ts";
import type { RouletteVariant } from "../../../shared/games/common/roulette.ts";
import { getBoardBet } from "../../../shared/games/common/board/board-model.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";

/**
 * BETフェーズの共通の流れ(置く、取り消す、確定)。ROULETTE と SPLENDER ROULETTE が、同じ関数を呼ぶ。
 * 台帳(BETの記録の持ち方)は、ゲームごとに別のまま。ゲームは、台帳に求める操作を `BetBook` として渡す。
 * 台帳の状態(`State`)は、変更せず、新しい状態を返す。置けない・戻せないときは `null`。
 */
export interface BetBook<State, Gem extends string = never> {
  /** そのプレイヤーが、すでに置いているBET(宝石盤の区分の排他の判定に使う)。 */
  placed(state: State, owner: ChipOwner): readonly { betId: string }[];
  /** ゲーム固有の追加の条件(資産の固定、万能宝石の外側BET禁止など)で、置けないとき `true`。 */
  rejects?(state: State, owner: ChipOwner, betId: string, stake: BetStake<Gem>): boolean;
  /** 保有から引いて、BETを台帳へ足す。保有が足りない、形が不正なときは `null`。 */
  place(state: State, owner: ChipOwner, betId: string, stake: BetStake<Gem>): State | null;
  /** 最後に置いたBETを台帳から外して、保有へ返す。外すものがなければ `null`。 */
  undo(state: State, owner: ChipOwner): State | null;
}

/** BET先が盤にあり、宝石盤の区分の排他(同じ区分だけ)に反しない。ゲームの台帳に関係しない判定。 */
export function canTargetBet(
  placed: readonly { betId: string }[],
  owner: ChipOwner,
  betId: string,
  variant: RouletteVariant,
): boolean {
  return (
    getBoardBet(betId, variant) !== null &&
    canPlaceVariantBet(
      placed.map((bet) => ({ owner, betId: bet.betId })),
      owner,
      betId,
      variant,
    )
  );
}

export function placeBet<State, Gem extends string>(
  book: BetBook<State, Gem>,
  state: State,
  owner: ChipOwner,
  betId: string,
  stake: BetStake<Gem>,
  variant: RouletteVariant,
): State | null {
  if (!canTargetBet(book.placed(state, owner), owner, betId, variant)) return null;
  if (book.rejects?.(state, owner, betId, stake)) return null;
  return book.place(state, owner, betId, stake);
}

export function undoBet<State, Gem extends string>(
  book: BetBook<State, Gem>,
  state: State,
  owner: ChipOwner,
): State | null {
  return book.undo(state, owner);
}

/**
 * BET命令を1つ処理する。受け付けられなければ `null`。
 * - 置く・取り消す: 台帳を更新した新しい状態を返す。
 * - 確定(`confirmBet`): 台帳は変えない。`confirmed: true` を返すので、呼び出し側が、確定の印を付ける
 *   (ROULETTE のデスマッチ・練習の `confirmed`、SPLENDER の `ready`。印と、締め切りの進行は、ゲームごとに別)。
 */
export function runBetCommand<State, Gem extends string>(
  book: BetBook<State, Gem>,
  state: State,
  owner: ChipOwner,
  command: BetCommand<Gem>,
  variant: RouletteVariant,
): { state: State; confirmed: boolean } | null {
  if (command.type === "confirmBet") return { state, confirmed: true };
  const next =
    command.type === "place"
      ? placeBet(book, state, owner, command.betId, command.stake, variant)
      : undoBet(book, state, owner);
  return next === null ? null : { state: next, confirmed: false };
}
