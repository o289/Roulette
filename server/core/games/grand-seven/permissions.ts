import { ADD_BET_NUMBERS, MIN_BET } from "../../../../shared/games/grand-seven/rules.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import type { Match, MatchPlayer } from "./match.ts";

export const pendingBet = (player: MatchPlayer) =>
  player.pendingChips.reduce((sum, value) => sum + value, 0);

/** 追加BETできる手札と所持か(要件13、32)。 */
export function canAddBet(player: MatchPlayer) {
  return (
    player.status === "playing" &&
    player.numbers.length === ADD_BET_NUMBERS &&
    !player.secondChance &&
    !player.frozen &&
    player.balance >= MIN_BET
  );
}

/** この人が、今できる操作。時刻では変わらない。 */
export function allowedActions(match: Match, player: MatchPlayer): GrandSevenPublicState["mine"] {
  const pending = pendingBet(player);
  const choosing =
    (match.phase === "turn" || match.phase === "flipThreeBet") && match.active === player.id;
  const canBet = choosing && canAddBet(player);
  return {
    pendingBet: pending,
    canBet,
    maxBet: canBet ? player.balance - pending : 0,
    canDraw: choosing && (pending === 0 || pending >= MIN_BET),
    // 追加BETを確定した後は、降りられない(要件23)。
    canCashOut:
      choosing &&
      match.phase === "turn" &&
      player.numbers.length > 0 &&
      pending === 0 &&
      player.bet === player.autoBet,
  };
}
