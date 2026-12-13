import type { ChipOwner } from '../../src/game/state/chip-model.ts';

export type Standing = Readonly<{ owner: ChipOwner; rank: number; assets: number; totalBet: number; eliminated: boolean }>;

export type StandingsPresentation =
  | Readonly<{ kind: 'standings'; id: number; startsAt: number; endsAt: number; previous: readonly Standing[]; newLeader?: ChipOwner }>
  | Readonly<{ kind: 'finalRound'; id: number; startsAt: number; endsAt: number }>;

export type RankedCompetition = Readonly<{
  initialFunds: number;
  roundLimit: number;
  standings: readonly Standing[];
  settledRounds: number;
  pendingPresentation?: Extract<StandingsPresentation, { kind: 'standings' }>;
  presentation?: StandingsPresentation;
}>;
