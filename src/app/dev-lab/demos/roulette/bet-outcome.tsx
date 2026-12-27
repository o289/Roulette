import { useState } from "react";
import { BetOutcomePanel } from "../../../../games/common/presentation/bet-outcome/bet-outcome-panel.tsx";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import type { PlacedBetChip } from "../../../../../shared/games/common/state/board-bets.ts";
import type { RouletteVariant } from "../../../../../shared/games/common/roulette.ts";

const sample: PlacedBetChip[] = [
  ["outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36", 500],
  ["dozen:13-14-15-16-17-18-19-20-21-22-23-24", 200],
  ["straight:17", 100],
].flatMap(([betId, total]) =>
  Array.from({ length: Number(total) / 100 }, (_, index) => ({
    id: `${betId}-${index}`,
    batchId: "sample",
    owner: "red" as const,
    betId: String(betId),
    amount: 100 as const,
  })),
);

const VARIANTS: ReadonlyArray<readonly [RouletteVariant, string]> = [
  ["european", "ヨーロピアン"],
  ["american", "アメリカン"],
  ["jewelry", "ジュエリー"],
];

/** 「bet-outcome」の確認画面。本番の一覧を、見本のBETで表示する。 */
export default function BetOutcomeDemo() {
  const [variant, setVariant] = useState<RouletteVariant>("european");
  return (
    <>
      <LabControls>
        {VARIANTS.map(([id, label]) => (
          <button key={id} type="button" data-lab-play onClick={() => setVariant(id)}>
            {label}
          </button>
        ))}
      </LabControls>
      <main className="integrated-demo">
        <BetOutcomePanel bets={sample} owner="red" variant={variant} />
      </main>
    </>
  );
}
