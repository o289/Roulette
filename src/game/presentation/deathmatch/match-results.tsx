import { useEffect, useRef, useState } from "react";
import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../shared/public-room-state.ts";
import { MATCH_OUTCOME_MS, MATCH_RESULTS_MS } from "../../../../shared/round-timing.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../state/chip-model.ts";
import { playerLabel } from "./elimination.tsx";
import { RankedResultDetails } from "../standings/ranked-presentation.tsx";
import { AssetHistory } from "./asset-history.tsx";
import { playMatchOutcome } from "./match-outcome-audio.ts";
import "../../../styles/match-results.css";

const format = new Intl.NumberFormat("ja-JP");
function Trophy() {
  return (
    <span className="match-trophy" aria-hidden="true">
      <i />
    </span>
  );
}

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
  onVictory,
}: MatchPresentation & {
  onVictory(elapsed: number): (() => void) | undefined;
}) {
  const [finishedAt] = useState(() => match.finishedAt ?? Date.now());
  const [showComplete, setShowComplete] = useState(
    () => match.result?.kind === "draw" || Date.now() >= finishedAt + MATCH_OUTCOME_MS,
  );
  const winners = match.result?.winners ?? [];
  const win = match.result?.kind === "win" && winners.includes(owner);
  const presentationMs = match.result?.kind === "draw" ? 0 : MATCH_OUTCOME_MS;
  const resultsAt = finishedAt + presentationMs;

  useEffect(() => {
    if (showComplete) return;
    const elapsed = Math.max(0, Date.now() - finishedAt);
    const stopCoins = win ? onVictory(elapsed) : undefined;
    let stopAudio: (() => void) | undefined;
    try {
      if (audio && !document.hidden) stopAudio = playMatchOutcome(audio, win, elapsed, volume);
    } catch {
      /* 音声の有無にかかわらず結果表示を進める。 */
    }
    const timer = window.setTimeout(
      () => setShowComplete(true),
      Math.max(0, resultsAt - Date.now()),
    );
    const muteWhenHidden = () => {
      if (document.hidden) stopAudio?.();
    };
    document.addEventListener("visibilitychange", muteWhenHidden);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", muteWhenHidden);
      stopAudio?.();
      stopCoins?.();
    };
  }, [showComplete, finishedAt, resultsAt, win, audio, volume, onVictory]);

  if (!showComplete)
    return (
      <section
        className={`match-outcome ${win ? "match-outcome-win" : "match-outcome-loss"}`}
        role="status"
        aria-label={win ? "YOU WIN" : "YOU LOSE"}
      >
        <div className="match-outcome-card">
          <p>{modeName}</p>
          {!win && (
            <span className="match-loss-mark" aria-hidden="true">
              ×
            </span>
          )}
          <h2>{win ? "YOU WIN" : "YOU LOSE"}</h2>
          <p>
            {win
              ? playerLabel(owner, match.npcs?.[owner])
              : `勝者 · ${winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}`}
          </p>
          <strong>{win ? "CHAMPION" : "GAME OVER"}</strong>
        </div>
      </section>
    );

  return (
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
    />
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
}) {
  const remaining = () =>
    Math.max(0, Math.ceil((resultsAt + MATCH_RESULTS_MS - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  const exit = useRef(onReturnToWaiting);
  exit.current = onReturnToWaiting;
  const results = useRef<HTMLElement>(null);
  const draw = match.result?.kind === "draw";
  const winners = match.result?.winners ?? [];
  const rows = Object.entries(match.players) as [
    ChipOwner,
    NonNullable<DeathmatchState["players"][ChipOwner]>,
  ][];
  const totalStake = rows.reduce((total, [, player]) => total + player.totalBet, 0);

  useEffect(() => {
    results.current?.focus();
    const deadline = resultsAt + MATCH_RESULTS_MS;
    const countdown = window.setInterval(() => setSeconds(remaining()), 200);
    const automaticExit = window.setTimeout(
      () => exit.current(),
      Math.max(0, deadline - Date.now()),
    );
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(automaticExit);
    };
  }, [resultsAt]);

  return (
    <section
      className={match.competition ? "match-results ranked-results" : "match-results"}
      aria-label="最終結果"
      tabIndex={-1}
      ref={results}
    >
      <div className="match-results-content">
        <header className="match-results-header">
          <p>{modeName}</p>
          <h2>最終結果</h2>
          <strong>
            {!draw && <Trophy />}
            {draw ? "引き分け" : "勝者"} ·{" "}
            {winners.map((seat) => playerLabel(seat, match.npcs?.[seat])).join(" / ")}
          </strong>
        </header>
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
        <footer className="match-results-footer">
          <span role="timer" aria-label="ロビーに戻るまでの残り時間">
            ロビーに戻るまで {seconds} 秒
          </span>
          <progress
            aria-label="ロビーに戻るまでの残り時間"
            value={seconds}
            max={MATCH_RESULTS_MS / 1000}
          />
          {returnStatus && <span role="status">{returnStatus}</span>}
          {onRematch && (
            <button type="button" disabled={rematchDisabled || seconds === 0} onClick={onRematch}>
              再対戦
            </button>
          )}
          <button type="button" disabled={returnPending} onClick={onReturnToWaiting}>
            ロビーへ戻る
          </button>
        </footer>
      </div>
    </section>
  );
}
