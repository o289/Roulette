import { useEffect, useRef, useState, type ReactNode } from "react";
import { MATCH_OUTCOME_MS } from "../../../shared/round-timing.ts";
import { playMatchOutcome } from "../../games/common/presentation/match-outcome-audio.ts";
import { MatchResultActions, type MatchResultActionsProps } from "./match-result-actions.tsx";
import "../../styles/match-results.css";
import { serverNow } from "../../network/server-clock.ts";

/** 試合結果の表示の共通部分。ゲームの状態には依存せず、表示に必要な値だけを引数で受け取る。 */

export function Trophy() {
  return (
    <span className="match-trophy" aria-hidden="true">
      <i />
    </span>
  );
}

/**
 * 勝敗の演出(YOU WIN / YOU LOSE)を出し、終わったら最終結果へ進める流れ。
 * 効果音とコイン演出の再生、終了時刻からの経過の引き継ぎ、非表示のときの停止を担当する。
 */
export function MatchOutcomeFlow({
  modeName,
  win,
  subtitle,
  finishedAt: finishedAtInput,
  skipOutcome,
  audio,
  volume,
  onVictory,
  children,
}: {
  modeName: string;
  win: boolean;
  /** 見出しの下の一行(勝者なら自分の名前、敗者なら勝者の名前)。 */
  subtitle: string;
  /** 試合が終わった時刻。ない場合は、最初に表示した時刻を使う。 */
  finishedAt?: number;
  /** 勝敗の演出を省いて、すぐ最終結果を出す(引き分けなど)。 */
  skipOutcome: boolean;
  audio?: AudioContext | null;
  volume?: number;
  onVictory(elapsed: number): (() => void) | undefined;
  /** 最終結果。演出が終わる時刻(`resultsAt`)を受け取る。 */
  children(resultsAt: number): ReactNode;
}) {
  const [finishedAt] = useState(() => finishedAtInput ?? serverNow());
  const [showComplete, setShowComplete] = useState(
    () => skipOutcome || serverNow() >= finishedAt + MATCH_OUTCOME_MS,
  );
  const presentationMs = skipOutcome ? 0 : MATCH_OUTCOME_MS;
  const resultsAt = finishedAt + presentationMs;

  useEffect(() => {
    if (showComplete) return;
    const elapsed = Math.max(0, serverNow() - finishedAt);
    const stopCoins = win ? onVictory(elapsed) : undefined;
    let stopAudio: (() => void) | undefined;
    try {
      if (audio && !document.hidden) stopAudio = playMatchOutcome(audio, win, elapsed, volume);
    } catch {
      /* 音声の有無にかかわらず結果表示を進める。 */
    }
    const timer = window.setTimeout(
      () => setShowComplete(true),
      Math.max(0, resultsAt - serverNow()),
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
          <p>{subtitle}</p>
          <strong>{win ? "CHAMPION" : "GAME OVER"}</strong>
        </div>
      </section>
    );

  return <>{children(resultsAt)}</>;
}

/**
 * 最終結果の外枠: 見出し(勝者)、結果の中身、下の帯(`MatchResultActions`)。
 * 結果の中身(表など)は、ゲームごとに `children` で渡す。
 */
export function MatchResultsShell({
  className,
  modeName,
  draw,
  winnerText,
  children,
  ...actions
}: MatchResultActionsProps & {
  className: string;
  modeName: string;
  draw: boolean;
  /** 勝者の名前(複数のときは「 / 」で区切った文字列)。 */
  winnerText: string;
  children: ReactNode;
}) {
  const results = useRef<HTMLElement>(null);

  useEffect(() => {
    results.current?.focus();
  }, [actions.resultsAt]);

  return (
    <section className={className} aria-label="最終結果" tabIndex={-1} ref={results}>
      <div className="match-results-content">
        <header className="match-results-header">
          <p>{modeName}</p>
          <h2>最終結果</h2>
          <strong>
            {!draw && <Trophy />}
            {draw ? "引き分け" : "勝者"} · {winnerText}
          </strong>
        </header>
        {children}
        <MatchResultActions {...actions} />
      </div>
    </section>
  );
}
