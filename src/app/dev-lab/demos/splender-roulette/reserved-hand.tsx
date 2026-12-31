import { useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import {
  splenderDiscountUpgrade,
  splenderReservedHand,
} from "../../../../games/splender-roulette/splender-hand-model.ts";
import { SplenderReservedHand } from "../../../../games/splender-roulette/splender-reserved-hand.tsx";
import { sampleHandState } from "./hand-sample.ts";
import "../../../../styles/splender-ui.css";

/** 「予約カードの欄」の確認画面。本番と同じ部品を、予約の枚数を変えて表示する。 */
export default function ReservedHandDemo() {
  const [count, setCount] = useState(3);
  const [opened, setOpened] = useState("");
  const state = sampleHandState(count);
  return (
    <>
      <LabControls>
        {[0, 1, 2, 3].map((value) => (
          <button key={value} type="button" onClick={() => setCount(value)}>
            予約 {value}枚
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
        <SplenderReservedHand
          hand={splenderReservedHand(state, false)!}
          upgrade={splenderDiscountUpgrade(state.players[0])}
          onOpenCard={(id) => setOpened(`予約カード ${id} を開く`)}
          onOpenUpgrade={() => setOpened("割引強化を開く")}
        />
        <p role="status" style={{ color: "#efddb6", padding: 24 }}>
          {opened}
        </p>
      </main>
    </>
  );
}
