import { useCallback, useEffect, useRef, useState } from "react";
import type { PayoutSummaryRow } from "./payout-summary-model.ts";

/** 中央の表を見せる時間。最後の0.5秒で、薄くなって消える(payout-summary.css)。 */
export const PAYOUT_SUMMARY_MS = 4000;

export type PayoutSummaryData = {
  id: string;
  /** 当選番号の丸い札に出す文字。 */
  pocket: string;
  rows: PayoutSummaryRow[];
};

/** 表示中の精算表を持つ。見せ終わると、内容を捨てる。 */
export function usePayoutSummary() {
  const [data, setData] = useState<PayoutSummaryData | null>(null);
  const running = useRef<{ timer: ReturnType<typeof setTimeout>; done: () => void } | null>(null);

  /** 表を閉じる。 */
  const stop = useCallback(() => {
    const current = running.current;
    if (!current) return;
    running.current = null;
    clearTimeout(current.timer);
    setData(null);
    current.done();
  }, []);
  const show = useCallback(
    (next: PayoutSummaryData) => {
      stop();
      setData(next);
      return new Promise<void>((done) => {
        running.current = { timer: setTimeout(stop, PAYOUT_SUMMARY_MS), done };
      });
    },
    [stop],
  );
  useEffect(() => stop, [stop]);
  return { data, show, stop };
}
