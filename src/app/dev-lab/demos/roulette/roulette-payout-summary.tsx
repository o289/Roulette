import { useRef } from "react";
import { LabControls } from "../../../../game/presentation/lab-controls.tsx";
import type { PayoutSummaryRow } from "../../../../game/presentation/payout-summary/payout-summary-model.ts";
import { PayoutSummaryPresentation } from "../../../../game/presentation/payout-summary/payout-summary-presentation.tsx";
import { usePayoutSummary } from "../../../../game/presentation/payout-summary/use-payout-summary.ts";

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
    asset: "coin",
    bet: 500,
    back: 1000,
    change: 500,
    holding: 9700,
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
    asset: "coin",
    bet: 200,
    back: 0,
    change: -200,
    holding: 6300,
  },
];

/** 「精算表」の確認画面。本番と同じ部品を、何度でも再生できる。 */
export default function RoulettePayoutSummaryDemo() {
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
        <PayoutSummaryPresentation
          data={summary.data}
          view={summary.view}
          onToggle={summary.toggle}
        />
      </main>
    </>
  );
}
