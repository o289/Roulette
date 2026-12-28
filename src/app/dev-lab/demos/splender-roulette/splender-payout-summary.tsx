import { useRef } from "react";
import { gemAssetImage } from "../../../../games/splender-roulette/payout-rows.ts";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import type { PayoutSummaryRow } from "../../../../games/common/presentation/payout-summary/payout-summary-model.ts";
import { PayoutSummaryPresentation } from "../../../../games/common/presentation/payout-summary/payout-summary-presentation.tsx";
import { usePayoutSummary } from "../../../../games/common/presentation/payout-summary/use-payout-summary.ts";

const ROWS: PayoutSummaryRow[] = [
  {
    owner: "red",
    name: "PLAYER 01",
    self: true,
    asset: "coin",
    bet: 200,
    back: 3600,
    change: 3400,
    holding: 15800,
  },
  {
    owner: "blue",
    name: "ゆうと",
    self: false,
    asset: "coin",
    bet: 300,
    back: 0,
    change: -300,
    holding: 8200,
  },
  {
    owner: "green",
    name: "さくら",
    self: false,
    asset: "ruby",
    bet: 4,
    back: 12,
    change: 8,
    holding: 20,
  },
  {
    owner: "black",
    name: "はる",
    self: false,
    asset: "coin",
    bet: 100,
    back: 200,
    change: 100,
    holding: 10100,
  },
  {
    owner: "gold",
    name: "みお",
    self: false,
    asset: "coin",
    bet: null,
    back: null,
    change: null,
    holding: 10000,
  },
  {
    owner: "purple",
    name: "れん",
    self: false,
    asset: "ruby",
    bet: 2,
    back: 0,
    change: -2,
    holding: 14,
  },
];

/** 「精算表」の確認画面。本番と同じ部品を、何度でも再生できる。 */
export default function SplenderPayoutSummaryDemo() {
  const summary = usePayoutSummary();
  const count = useRef(0);
  return (
    <>
      <LabControls>
        <button
          type="button"
          data-lab-play
          onClick={() =>
            void summary.show({ id: String((count.current += 1)), pocket: "17", rows: ROWS })
          }
        >
          精算表を再生
        </button>
      </LabControls>
      <main style={{ height: "100dvh", background: "#1f4d33" }}>
        <PayoutSummaryPresentation data={summary.data} gemImage={gemAssetImage} />
      </main>
    </>
  );
}
