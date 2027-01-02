import { useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import {
  SPLENDER_AREAS,
  splenderAreaAt,
  type SplenderArea,
} from "../../../../games/splender-roulette/splender-area.ts";
import SplenderTableDemo from "../../../../games/splender-roulette/table-demo.tsx";

/** 「シルクロードの商店街」の確認画面。本番と同じ専用室を、景色を選んで開く。 */
export default function SilkRoadMarketDemo() {
  const [area, setArea] = useState(() => splenderAreaAt(new Date()));
  return (
    <>
      <LabControls>
        <div role="group" aria-label="部屋の景色">
          {(Object.keys(SPLENDER_AREAS) as SplenderArea[]).map((id) => (
            <button key={id} type="button" aria-pressed={id === area} onClick={() => setArea(id)}>
              {SPLENDER_AREAS[id].label}
            </button>
          ))}
        </div>
      </LabControls>
      <SplenderTableDemo room area={area} />
    </>
  );
}
