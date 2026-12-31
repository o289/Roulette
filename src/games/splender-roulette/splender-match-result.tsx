import "../../styles/splender-match-result.css";
import { MatchOutcomeFlow, MatchResultsShell } from "../common/presentation/match-result-frame.tsx";
import { SplenderResultTable } from "./splender-result-table.tsx";
import { splenderWinners, type SplenderResultRow } from "./splender-result.ts";

const MODE_NAME = "SPLENDER ROULETTE";

/**
 * SPLENDER ROULETTE の試合結果。ROULETTE と同じ部品(`MatchOutcomeFlow` / `MatchResultsShell`)で、
 * 勝敗の演出と最終結果を出す。結果の表だけが、このゲーム用(順位、ポイント、宝石、所有カード)。
 */
export function SplenderMatchOutcome({
  rows,
  owner,
  isHost,
  finishedAt,
  audio,
  volume,
  onVictory,
  onReturnToWaiting,
  returnStatus,
  returnPending,
  onRematch,
  rematchDisabled,
}: {
  rows: readonly SplenderResultRow[];
  owner: SplenderResultRow["id"];
  isHost: boolean;
  finishedAt?: number;
  audio?: AudioContext | null;
  volume?: number;
  onVictory(elapsed: number): (() => void) | undefined;
  onReturnToWaiting(): void;
  returnStatus?: string;
  returnPending?: boolean;
  onRematch?: () => void;
  rematchDisabled?: boolean;
}) {
  const winners = splenderWinners(rows);
  const win = winners.some(({ id }) => id === owner);
  const winnerText = winners.map(({ name }) => name).join(" / ");
  const me = rows.find(({ id }) => id === owner);
  return (
    <MatchOutcomeFlow
      modeName={MODE_NAME}
      win={win}
      subtitle={win ? (me?.name ?? "") : `勝者 · ${winnerText}`}
      finishedAt={finishedAt}
      skipOutcome={false}
      audio={audio}
      volume={volume}
      onVictory={onVictory}
    >
      {(resultsAt) => (
        <MatchResultsShell
          className="match-results"
          modeName={MODE_NAME}
          draw={false}
          winnerText={winnerText}
          isHost={isHost}
          resultsAt={resultsAt}
          onReturnToWaiting={onReturnToWaiting}
          returnStatus={returnStatus}
          returnPending={returnPending}
          onRematch={onRematch}
          rematchDisabled={rematchDisabled}
        >
          <SplenderResultTable rows={rows} />
        </MatchResultsShell>
      )}
    </MatchOutcomeFlow>
  );
}
