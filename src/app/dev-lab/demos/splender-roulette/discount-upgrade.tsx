import { useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { SplenderDiscountUpgradePanel } from "../../../../games/splender-roulette/splender-discount-upgrade-panel.tsx";
import { splenderDiscountUpgrade } from "../../../../games/splender-roulette/splender-hand-model.ts";
import { sampleHandState } from "./hand-sample.ts";
import "../../../../styles/splender-ui.css";

/** 「割引強化」の確認画面。本番と同じパネルを、段階を変えて表示する。 */
export default function DiscountUpgradeDemo() {
  const [stage, setStage] = useState(1);
  const [result, setResult] = useState("");
  const me = { ...sampleHandState(3).players[0], discountStage: stage };
  return (
    <>
      <LabControls>
        {[0, 1, 2, 3, 4].map((value) => (
          <button key={value} type="button" onClick={() => setStage(value)}>
            {value}段階
          </button>
        ))}
      </LabControls>
      <main
        className="splender-table-stage-wrap splender-ui"
        data-density="regular"
        style={
          {
            position: "relative",
            height: "100dvh",
            background: "#3a2a20",
            "--splender-ui-unit": "calc(100vw / 1920)",
          } as React.CSSProperties
        }
      >
        <SplenderDiscountUpgradePanel
          upgrade={splenderDiscountUpgrade(me)}
          player={me}
          onUpgrade={() => setResult("強化の命令を送ります")}
          onReturn={() => setResult("手元にもどります")}
        />
        <p role="status" style={{ color: "#efddb6", padding: 24 }}>
          {result}
        </p>
      </main>
    </>
  );
}
