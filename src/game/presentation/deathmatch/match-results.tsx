import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../shared/public-room-state.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../state/chip-model.ts";
import { playerLabel } from "./elimination.tsx";
import { RankedResultDetails } from "../standings/ranked-presentation.tsx";
import { AssetHistory } from "./asset-history.tsx";
import { MatchOutcomeFlow, MatchResultsShell } from "../match-result-frame.tsx";

const format = new Intl.NumberFormat("ja-JP");
export type MatchPresentation = {
  match: DeathmatchState;
  modeName?: string;
  owner: ChipOwner;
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
  const rows = Object.entries(match.players) as [
    ChipOwner,
    NonNullable<DeathmatchState["players"][ChipOwner]>,
  ][];
  const totalStake = rows.reduce((total, [, player]) => total + player.totalBet, 0);

  return (
    <MatchResultsShell
      className={match.competition ? "match-results ranked-results" : "match-results"}
      modeName={modeName}
      draw={draw}
      winnerText={winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}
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
        <>
          <dl className="match-summary">
            <div>
              <dt>全ラウンド数</dt>
              <dd>{format.format(match.roundNumber)}</dd>
            </div>
            <div>
              <dt>最大配当額{statistics?.partial ? "（記録分）" : ""}</dt>
              <dd>{statistics ? format.format(statistics.maxPayout) : "—"}</dd>
            </div>
            <div>
              <dt>全プレイヤーの総BET額</dt>
              <dd>{format.format(totalStake)}</dd>
            </div>
          </dl>
          <table className="match-results-table">
            <thead>
              <tr>
                <th scope="col">プレイヤー</th>
                <th scope="col">結果</th>
                <th scope="col">残存資産</th>
                <th scope="col">累計BET額</th>
                <th scope="col">最終状態</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([owner, player]) => {
                const winner = winners.includes(owner);
                const lastRound = statistics?.series[owner]?.at(-1)?.round;
                return (
                  <tr key={owner}>
                    <th scope="row">
                      <i style={{ background: CHIP_OWNERS[owner].color }} />
                      {playerLabel(owner, match.npcs?.[owner])}
                    </th>
                    <td className={winner ? "match-winner" : undefined}>
                      {winner ? (draw ? "DRAW" : "WINNER") : "LOSER"}
                    </td>
                    <td>{format.format(player.assets)}</td>
                    <td>{format.format(player.totalBet)}</td>
                    <td>
                      {player.eliminated
                        ? lastRound
                          ? `ラウンド ${lastRound} で脱落`
                          : "脱落"
                        : "生存"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {statistics && (
            <AssetHistory statistics={statistics} rounds={match.roundNumber} npcs={match.npcs} />
          )}
        </>
      )}
    </MatchResultsShell>
  );
}
