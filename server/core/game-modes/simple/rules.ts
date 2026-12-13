import type { GameSettings } from '../../../../shared/game-modes/settings.ts';
import type { Standing } from '../../../../shared/game-modes/standings.ts';
import type { DeathmatchState } from '../../../../shared/public-room-state.ts';
import type { ChipOwner } from '../../../../src/game/state/chip-model.ts';
import { CHIP_PLAYER_NUMBERS } from '../../../../src/game/state/chip-model.ts';
import { chipValue } from '../../../../src/game/state/chip-exchange.ts';
import type { BetLedger } from '../../room/bets.ts';
import { createMatch, participants } from '../deathmatch/rules.ts';

type Settings = Extract<GameSettings, { mode: 'simple' }>['values'];

export function rankPlayers(match: DeathmatchState): readonly Standing[] {
  const rows = participants(match).sort(([a, first], [b, second]) => second.assets - first.assets
    || second.totalBet - first.totalBet || CHIP_PLAYER_NUMBERS[a] - CHIP_PLAYER_NUMBERS[b]);
  let rank = 0;
  return rows.map(([owner, player], index) => {
    const previous = rows[index - 1]?.[1];
    if (!previous || previous.assets !== player.assets || previous.totalBet !== player.totalBet) rank = index + 1;
    return { owner, rank, assets: player.assets, totalBet: player.totalBet, eliminated: player.eliminated };
  });
}

export function startSimple(settings: Settings, owners: readonly ChipOwner[], now: number) {
  const { initialFunds, minimumBet, betDurationSeconds, rounds } = settings;
  const { ledger, match } = createMatch(initialFunds, minimumBet, minimumBet, owners, now + betDurationSeconds * 1000);
  return { ledger, match: { ...match, competition: { initialFunds, roundLimit: rounds, standings: rankPlayers(match), settledRounds: 0 } } };
}

export function settleSimple(match: DeathmatchState, ledger: BetLedger, id: number, now: number): DeathmatchState {
  const competition = match.competition!;
  const players = { ...match.players };
  for (const [owner, player] of participants(match)) {
    if (player.eliminated) continue;
    const assets = chipValue(ledger.wallets[owner].held);
    players[owner] = { ...player, assets, eliminated: assets === 0 };
  }
  const standings = rankPlayers({ ...match, players });
  const survivors = standings.filter((player) => !player.eliminated);
  const finished = match.roundNumber >= competition.roundLimit || survivors.length <= 1;
  const winners = (survivors.length === 1 ? survivors : standings.filter(({ rank }) => rank === 1)).map(({ owner }) => owner);
  const previous = competition.standings;
  const leader = standings.filter(({ rank }) => rank === 1);
  const newLeader = leader.length === 1 && !previous.some(({ owner, rank }) => owner === leader[0].owner && rank === 1)
    ? leader[0].owner : undefined;
  return {
    ...match, players, endsAt: null, result: finished ? { kind: winners.length === 1 ? 'win' : 'draw', winners } : null,
    competition: { ...competition, standings, settledRounds: match.roundNumber,
      pendingPresentation: { kind: 'standings', id, startsAt: now, endsAt: now, previous, newLeader } },
  };
}

export function openSimpleRound(match: DeathmatchState, endsAt: number): DeathmatchState {
  const players = { ...match.players };
  for (const [owner, player] of participants(match)) {
    if (!player.eliminated) players[owner] = { ...player, confirmed: false, stake: 0, autoBet: 0 };
  }
  return { ...match, players, endsAt, roundNumber: match.roundNumber + 1 };
}
