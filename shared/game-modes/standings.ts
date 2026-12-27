import type { JewelRaceProgress } from "./jewel-race.ts";
import type { ChipOwner } from "../games/common/state/chip-model.ts";

export type Standing = Readonly<{
  owner: ChipOwner;
  rank: number;
  assets: number;
  totalBet: number;
  eliminated: boolean;
}>;

export type StandingsPresentation =
  | Readonly<{
      kind: "standings";
      id: number;
      startsAt: number;
      endsAt: number;
      previous: readonly Standing[];
      newLeader?: ChipOwner;
    }>
  | Readonly<{ kind: "finalRound"; id: number; startsAt: number; endsAt: number }>;

export type CompetitionGoal = Readonly<
  | { roundLimit: number; jewels?: never; targetAssets?: never }
  | { jewels: JewelRaceProgress; roundLimit?: never; targetAssets?: never }
  | { targetAssets: number; roundLimit?: never; jewels?: never }
>;

export type RankedCompetition = CompetitionGoal &
  Readonly<{
    initialFunds: number;
    standings: readonly Standing[];
    settledRounds: number;
    pendingPresentation?: Extract<StandingsPresentation, { kind: "standings" }>;
    presentation?: StandingsPresentation;
  }>;
