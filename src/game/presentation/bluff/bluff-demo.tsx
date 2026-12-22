import { useEffect, useRef, useState } from "react";
import { LabControls } from "../lab-controls.tsx";
import type { BluffView } from "../../../../shared/game-modes/bluff.ts";
import { BluffPresentation } from "./bluff-presentation.tsx";

export default function BluffDemo() {
  const [view, setView] = useState<BluffView>();
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
    },
    [],
  );
  function show(next: BluffView) {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    } catch {
      /* 音声は任意 */
    }
    setView(next);
  }
  const display = [
    ["通常プレイヤー", () => show({ stage: "role", since: Date.now(), role: "innocent" })],
    ["うそつきの役職", () => show({ stage: "role", since: Date.now(), role: "liar", pocket: 17 })],
    ["投票開始演出", () => show({ stage: "discussion", since: Date.now() })],
    [
      "投票結果",
      () =>
        show({
          stage: "votes",
          since: Date.now(),
          votes: [
            { owner: "red", choice: "blue" },
            { owner: "blue", choice: null },
            { owner: "green", choice: "blue" },
          ],
        }),
    ],
    [
      "うそつきあり",
      () =>
        show({
          stage: "identity",
          since: Date.now(),
          liar: "blue",
          correct: ["red"],
          wrong: ["green"],
        }),
    ],
    [
      "うそつきなし",
      () =>
        show({
          stage: "identity",
          since: Date.now(),
          liar: null,
          correct: ["red", "blue"],
          wrong: ["green"],
        }),
    ],
  ] as const;
  return (
    <main className="integrated-stage">
      <LabControls>
        <nav className="match-demo-tools bluff-demo-tools" aria-label="BLUFFのデモ">
          {display.map(([label, action]) => (
            <button data-lab-play key={label} type="button" onClick={action}>
              {label}
            </button>
          ))}
          {view && (
            <button type="button" onClick={() => setView(undefined)}>
              演出を閉じる
            </button>
          )}
        </nav>
      </LabControls>
      {view && (
        <BluffPresentation
          key={view.stage + Number("since" in view && view.since)}
          view={view}
          round={1}
          owner="red"
          audio={audio.current}
        />
      )}
    </main>
  );
}
