import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../../../common/player-label.ts";
import { RankedResultDetails } from "../standings/ranked-presentation.tsx";
import { DeathmatchResultDetails } from "./deathmatch-result-details.tsx";
import {
  MatchOutcomeFlow,
  MatchResultsShell,
} from "../../../common/presentation/match-result-frame.tsx";

export type MatchPresentation = {
  match: DeathmatchState;
  modeName?: string;
  owner: ChipOwner;
  isHost: boolean;
  statistics?: DeathmatchStatistics;
  audio?: AudioContext | null;
  volume?: number;
  onReturnToWaiting(): void;
  returnStatus?: string;
  returnPending?: boolean;
  onRematch?: () => void;
  rematchDisabled?: boolean;
  onReturnToSettings?: () => void;
};

export function MatchOutcome({
  match,
  modeName = match.competition?.jewels
    ? "JEWEL RACE"
    : match.competition
      ? "SIMPLE"
      : "DEATH MATCH",
  owner,
  isHost,
  statistics,
  audio,
  volume,
  onReturnToWaiting,
  returnStatus,
  returnPending,
  onRematch,
  rematchDisabled,
  onReturnToSettings,
  onVictory,
}: MatchPresentation & {
  onVictory(elapsed: number): (() => void) | undefined;
}) {
  const winners = match.result?.winners ?? [];
  const win = match.result?.kind === "win" && winners.includes(owner);
  const draw = match.result?.kind === "draw";

  return (
    <MatchOutcomeFlow
      modeName={modeName}
      win={win}
      subtitle={
        win
          ? playerLabel(owner, match.npcs?.[owner])
          : `勝者 · ${winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}`
      }
      finishedAt={match.finishedAt}
      skipOutcome={draw}
      audio={audio}
      volume={volume}
      onVictory={onVictory}
    >
      {(resultsAt) => (
        <MatchResults
          match={match}
          modeName={modeName}
          statistics={statistics}
          isHost={isHost}
          resultsAt={resultsAt}
          onReturnToWaiting={onReturnToWaiting}
          returnStatus={returnStatus}
          returnPending={returnPending}
          onRematch={onRematch}
          rematchDisabled={rematchDisabled}
          onReturnToSettings={onReturnToSettings}
        />
      )}
    </MatchOutcomeFlow>
  );
}

function MatchResults({
  match,
  modeName,
  statistics,
  isHost,
  resultsAt,
  onReturnToWaiting,
  returnStatus,
  returnPending,
  onRematch,
  rematchDisabled,
  onReturnToSettings,
}: {
  match: DeathmatchState;
  statistics?: DeathmatchStatistics;
  modeName: string;
  isHost: boolean;
  resultsAt: number;
  onReturnToWaiting(): void;
  returnStatus?: string;
  returnPending?: boolean;
  onRematch?: () => void;
  rematchDisabled?: boolean;
  onReturnToSettings?: () => void;
}) {
  const draw = match.result?.kind === "draw";
  const winners = match.result?.winners ?? [];
  return (
    <MatchResultsShell
      className={match.competition ? "match-results ranked-results" : "match-results"}
      modeName={modeName}
      draw={draw}
      winnerText={winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}
      isHost={isHost}
      resultsAt={resultsAt}
      onReturnToWaiting={onReturnToWaiting}
      returnStatus={returnStatus}
      returnPending={returnPending}
      onRematch={onRematch}
      rematchDisabled={rematchDisabled}
      onReturnToSettings={onReturnToSettings}
    >
      {match.competition ? (
        <RankedResultDetails match={match} statistics={statistics} />
      ) : (
        <DeathmatchResultDetails match={match} statistics={statistics} />
      )}
    </MatchResultsShell>
  );
}
