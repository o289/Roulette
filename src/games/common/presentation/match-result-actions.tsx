import { useEffect, useRef, useState } from "react";
import { MATCH_RESULTS_MS } from "../../../../shared/round-timing.ts";
import { scheduleAutoReturn } from "./match-result-actions-model.ts";
import { serverNow } from "../../../network/server-clock.ts";

export type MatchResultActionsProps = {
  /** 部屋のホストだけが、ロビーへ戻す・再対戦・設定へ戻る操作をできる。 */
  isHost: boolean;
  resultsAt: number;
  onReturnToWaiting(): void;
  returnStatus?: string;
  returnPending?: boolean;
  onRematch?: () => void;
  rematchDisabled?: boolean;
  /** 渡したときだけ「ゲーム設定へ戻る」を出す。 */
  onReturnToSettings?: () => void;
};

/** 最終結果の下の帯。ホストには操作と残り秒数を、ゲストには待っていることだけを出す。 */
export function MatchResultActions({
  isHost,
  resultsAt,
  onReturnToWaiting,
  returnStatus,
  returnPending,
  onRematch,
  rematchDisabled,
  onReturnToSettings,
}: MatchResultActionsProps) {
  const remaining = () =>
    Math.max(0, Math.ceil((resultsAt + MATCH_RESULTS_MS - serverNow()) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  const exit = useRef(onReturnToWaiting);
  exit.current = onReturnToWaiting;

  useEffect(() => {
    if (!isHost) return;
    setSeconds(remaining());
    const countdown = window.setInterval(() => setSeconds(remaining()), 200);
    const cancelExit = scheduleAutoReturn(isHost, resultsAt + MATCH_RESULTS_MS, () =>
      exit.current(),
    );
    return () => {
      window.clearInterval(countdown);
      cancelExit();
    };
  }, [isHost, resultsAt]);

  if (!isHost)
    return (
      <footer className="match-results-footer">
        <span role="status">ホストの操作を待っています</span>
        {returnStatus && <span role="status">{returnStatus}</span>}
      </footer>
    );

  return (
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
      {onReturnToSettings && (
        <button
          type="button"
          disabled={returnPending || seconds === 0}
          onClick={onReturnToSettings}
        >
          ゲーム設定へ戻る
        </button>
      )}
      <button type="button" disabled={returnPending} onClick={onReturnToWaiting}>
        ロビーへ戻る
      </button>
    </footer>
  );
}
