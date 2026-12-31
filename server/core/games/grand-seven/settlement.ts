import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenResult } from "../../../../shared/games/grand-seven/events.ts";
import { MAX_BALANCE } from "../../../../shared/games/grand-seven/rules.ts";
import type { Match, MatchPlayer } from "./match.ts";
import { dealerTotal, multiplierOf, payoutOf } from "./scoring.ts";

/** 要件78の表を、上から当てはめる。 */
function outcome(match: Match, player: MatchPlayer): GrandSevenResult {
  if (player.status === "bust") return "lose";
  if (player.status === "grandSeven") return "win";
  if (match.dealer.status === "grandSeven") return "lose";
  if (match.dealer.status === "bust") return "win";
  const difference = multiplierOf(player) - dealerTotal(match.dealer);
  return difference > 0 ? "win" : difference === 0 ? "push" : "lose";
}

/** 全員を清算して、所持を更新する。札は次のラウンドまで残す。 */
export function settleRound(match: Match) {
  return match.order.map((owner) => {
    const player = match.players.find(({ id }) => id === owner)!;
    const result = outcome(match, player);
    const received = result === "win" ? payoutOf(player) : result === "push" ? player.bet : 0;
    player.result = result;
    player.received = received;
    player.balance = Math.min(MAX_BALANCE, player.balance + received);
    return { owner, result, received };
  });
}

/** 所持、累計BETの順に比べる。両方同じなら同順位(要件58)。 */
export function rankPlayers(players: readonly MatchPlayer[]): Map<ChipOwner, number> {
  const ahead = (a: MatchPlayer, b: MatchPlayer) =>
    a.balance > b.balance || (a.balance === b.balance && a.totalBet > b.totalBet);
  return new Map(
    players.map((player) => [
      player.id,
      1 + players.filter((other) => ahead(other, player)).length,
    ]),
  );
}
