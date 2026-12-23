import { useCallback, useEffect, useRef, useState } from "react";
import type { PayoutSummaryRow } from "./payout-summary-model.ts";

/** 中央の表を見せる時間。最後の0.5秒で、右下の札へたたむ(payout-summary.css)。 */
export const PAYOUT_SUMMARY_MS = 4000;

export type PayoutSummaryData = {
  id: string;
  /** 当選番号の丸い札に出す文字。 */
  pocket: string;
  rows: PayoutSummaryRow[];
};

/** playing は精算の直後の演出、opened は札から開き直した表。 */
export type PayoutSummaryViewState = "closed" | "playing" | "opened";

/** 精算表の内容と、出し方を持つ。内容は画面の中だけで覚え、再読み込みすると消える。 */
export function usePayoutSummary() {
  const [data, setData] = useState<PayoutSummaryData | null>(null);
  const [view, setView] = useState<PayoutSummaryViewState>("closed");
  const running = useRef<{ timer: ReturnType<typeof setTimeout>; done: () => void } | null>(null);

  /** 演出中の表を閉じる。札と、開き直した表はそのまま。 */
  const stop = useCallback(() => {
    const current = running.current;
    if (!current) return;
    running.current = null;
    clearTimeout(current.timer);
    setView("closed");
    current.done();
  }, []);
  /** 表を出さずに、札から開けるようにする(裏のタブにいた時)。 */
  const remember = useCallback(
    (next: PayoutSummaryData) => {
      stop();
      setData(next);
    },
    [stop],
  );
  const show = useCallback(
    (next: PayoutSummaryData) => {
      remember(next);
      setView("playing");
      return new Promise<void>((done) => {
        running.current = { timer: setTimeout(stop, PAYOUT_SUMMARY_MS), done };
      });
    },
    [remember, stop],
  );
  const forget = useCallback(() => {
    stop();
    setData(null);
    setView("closed");
  }, [stop]);
  const toggle = useCallback(
    () => setView((current) => (current === "opened" ? "closed" : "opened")),
    [],
  );
  useEffect(() => stop, [stop]);
  return { data, view, show, stop, remember, forget, toggle };
}
