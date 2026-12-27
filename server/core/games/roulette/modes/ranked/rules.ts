import type {
  CompetitionGoal,
  Standing,
} from "../../../../../../shared/games/roulette/modes/standings.ts";
import type { DeathmatchState } from "../../../../../../shared/games/roulette/public-room-state.ts";
import {
  CHIP_PLAYER_NUMBERS,
  type ChipOwner,
} from "../../../../../../shared/games/common/state/chip-model.ts";
import { chipValue } from "../../../../../../shared/games/common/state/chip-exchange.ts";
import type { BetLedger } from "../../bets.ts";
import { createMatch, participants } from "../deathmatch/rules.ts";

export function rankPlayers(
  match: DeathmatchState,
  lastSurvivors?: ReadonlySet<ChipOwner>,
): readonly Standing[] {
  const priority = (owner: ChipOwner) => Number(lastSurvivors?.has(owner) ?? false);
  const rows = participants(match).sort(
    ([a, first], [b, second]) =>
      priority(b) - priority(a) ||
      second.assets - first.assets ||
      second.totalBet - first.totalBet ||
      CHIP_PLAYER_NUMBERS[a] - CHIP_PLAYER_NUMBERS[b],
  );
  let rank = 0;
  return rows.map(([owner, player], index) => {
    const previous = rows[index - 1];
    if (
      !previous ||
      priority(previous[0]) !== priority(owner) ||
      previous[1].assets !== player.assets ||
      previous[1].totalBet !== player.totalBet
    )
      rank = index + 1;
    return {
      owner,
      rank,
      assets: player.assets,
      totalBet: player.totalBet,
      eliminated: player.eliminated,
    };
  });
}

export function createRankedMatch(
  initialFunds: number,
  minimumBet: number,
  owners: readonly ChipOwner[],
  endsAt: number,
  goal: CompetitionGoal,
) {
  const { ledger, match } = createMatch(initialFunds, minimumBet, minimumBet, owners, endsAt);
  return {
    ledger,
    match: {
      ...match,
      competition: { ...goal, initialFunds, standings: rankPlayers(match), settledRounds: 0 },
    },
  };
}

export function settleRankedRound(
  match: DeathmatchState,
  ledger: BetLedger,
  id: number,
  now: number,
  targetReached: boolean,
  newestEliminationsOnly = false,
  minimumSurvivors = 2,
): DeathmatchState {
  const competition = match.competition!;
  const players = { ...match.players };
  const lastSurvivors = new Set<ChipOwner>();
  const survivors: ChipOwner[] = [];
  for (const [owner, player] of participants(match)) {
    if (player.eliminated) continue;
    lastSurvivors.add(owner);
    const assets = chipValue(ledger.wallets[owner].held);
    players[owner] = { ...player, assets, eliminated: assets === 0 };
    if (assets > 0) survivors.push(owner);
  }
  // 同時脱落時に最後の組で勝者を決めるモードでは、その組を上位にする。
  const standings = rankPlayers(
    { ...match, players },
    newestEliminationsOnly && !survivors.length ? lastSurvivors : undefined,
  );
  const finished = targetReached || survivors.length < minimumSurvivors;
  const leaders = standings.filter(({ rank }) => rank === 1);
  const winners = survivors.length === 1 ? survivors : leaders.map(({ owner }) => owner);
  const previous = competition.standings;
  const newLeader =
    leaders.length === 1 &&
    !previous.some(({ owner, rank }) => owner === leaders[0].owner && rank === 1)
      ? leaders[0].owner
      : undefined;
  return {
    ...match,
    players,
    endsAt: null,
    result: finished ? { kind: winners.length === 1 ? "win" : "draw", winners } : null,
    competition: {
      ...competition,
      standings,
      settledRounds: match.roundNumber,
      pendingPresentation: {
        kind: "standings",
        id,
        startsAt: now,
        endsAt: now,
        previous,
        newLeader,
      },
    },
  };
}

export function openRankedRound(match: DeathmatchState, endsAt: number): DeathmatchState {
  const players = { ...match.players };
  for (const [owner, player] of participants(match)) {
    if (!player.eliminated) players[owner] = { ...player, confirmed: false, stake: 0, autoBet: 0 };
  }
  return { ...match, players, endsAt, roundNumber: match.roundNumber + 1 };
}
