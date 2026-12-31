import { useState } from "react";
import { LabControls } from "../../../common/presentation/lab-controls.tsx";
import { TARGET_RACE } from "../../../../../shared/games/roulette/modes/target-race.ts";
import { TargetAssets } from "./target-race-presentation.tsx";

export default function TargetRaceDemo() {
  const [goal, setGoal] = useState<number>(TARGET_RACE.presets.targetAssets.defaultValue);
  const [round, setRound] = useState(1);
  return (
    <main className="integrated-stage">
      <LabControls>
        <nav className="match-demo-tools" aria-label="TARGET RACEのデモ">
          <label>
            目標資産額
            <select value={goal} onChange={(event) => setGoal(Number(event.currentTarget.value))}>
              {TARGET_RACE.presets.targetAssets.options.map((asset) => (
                <option key={asset} value={asset}>
                  {asset.toLocaleString("ja-JP")}
                </option>
              ))}
            </select>
          </label>
          <button data-lab-play type="button" onClick={() => setRound((value) => value + 1)}>
            次のラウンド
          </button>
          <button type="button" onClick={() => setRound(1)}>
            ラウンドをリセット
          </button>
        </nav>
      </LabControls>
      <TargetAssets amount={goal} round={round} />
    </main>
  );
}
