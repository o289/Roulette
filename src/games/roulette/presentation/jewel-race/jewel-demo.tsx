import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../../common/presentation/lab-controls.tsx";
import { JEWEL_POCKETS, type JewelPocket } from "../../../../../shared/games/common/roulette.ts";
import type { JewelRaceProgress } from "../../../../../shared/games/roulette/modes/jewel-race.ts";
import { JewelCounter, JewelReveal } from "./jewel-presentation.tsx";

export default function JewelDemo() {
  const [pocket, setPocket] = useState<JewelPocket>(JEWEL_POCKETS[0]);
  const [level, setLevel] = useState(1);
  const [progress, setProgress] = useState<JewelRaceProgress>({ count: 0, target: 3 });
  const audio = useRef<AudioContext | null>(null);
  useEffect(
    () => () => {
      void audio.current?.close().catch(() => {});
    },
    [],
  );
  function play() {
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => {});
    } catch {
      /* 音声は任意機能 */
    }
    const time = Date.now();
    setProgress({
      count: level,
      target: 3,
      reveal: { roundId: time, startsAt: time, pocket: pocket.id },
    });
  }
  return (
    <main className="integrated-stage">
      <LabControls>
        <nav className="match-demo-tools jewel-demo-tools" aria-label="宝石演出デモ">
          <label>
            宝石
            <select
              value={pocket.id}
              onChange={(event) => {
                const chosen = JEWEL_POCKETS.find(
                  (jewel) => jewel.id === Number(event.target.value),
                );
                if (chosen) setPocket(chosen);
              }}
            >
              {JEWEL_POCKETS.map((jewel) => (
                <option key={jewel.id} value={jewel.id}>
                  {jewel.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            演出段階
            <select value={level} onChange={(event) => setLevel(Number(event.target.value))}>
              <option value={1}>通常</option>
              <option value={2}>残り1回</option>
              <option value={3}>FINAL JEWEL</option>
            </select>
          </label>
          <button data-lab-play type="button" onClick={play}>
            宝石演出を再生
          </button>
        </nav>
      </LabControls>
      <JewelCounter
        key={"count-" + (progress.reveal?.roundId ?? "total")}
        progress={progress}
        revealing={Boolean(progress.reveal)}
      />
      {progress.reveal && (
        <JewelReveal
          key={progress.reveal.roundId}
          audio={audio.current}
          progress={progress}
          onComplete={() => setProgress(({ count, target }) => ({ count, target }))}
        />
      )}
    </main>
  );
}
