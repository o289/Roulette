import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import type { Match } from "./match.ts";
import { allowedActions } from "./permissions.ts";
import { dealerTotal, multiplierOf, payoutOf } from "./scoring.ts";
import { rankPlayers } from "./settlement.ts";

/** 本人向けの公開状態。裏の札の中身、他人の未確定BET、山札の中身は入れない。 */
export function matchView(
  match: Match,
  me: ChipOwner,
  host: ChipOwner,
  now: number,
  isConnected: (id: ChipOwner) => boolean,
): GrandSevenPublicState {
  const ranks = rankPlayers(match.players);
  const { hole, pendingFlipThree: _flips, ...dealer } = match.dealer;
  return structuredClone({
    gameId: match.gameId,
    serverTime: now,
    host,
    me,
    phase: match.phase,
    round: match.round,
    settings: match.settings,
    order: match.order,
    active: match.active,
    decision: match.decision,
    readyAt: match.readyAt,
    deadline: match.deadline,
    deck: { player: match.decks.player.length, dealer: match.decks.dealer.length },
    discard: match.discard,
    players: match.players.map(({ pendingChips: _chips, ...player }) => {
      return {
        ...player,
        connected: !!player.npc || isConnected(player.id),
        multiplier: multiplierOf(player),
        payout: payoutOf(player),
        rank: ranks.get(player.id)!,
      };
    }),
    dealer: {
      ...dealer,
      hole: hole && { id: hole.id, face: null },
      total: dealerTotal(dealer),
    },
    step: match.step,
    finishedAt: match.finishedAt,
    mine: allowedActions(
      match,
      match.players.find(({ id }) => id === me)!,
    ),
  });
}
