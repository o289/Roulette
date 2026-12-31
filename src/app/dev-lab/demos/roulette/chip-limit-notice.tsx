import { useState } from "react";
import {
  ChipLimitNotice,
  PracticeChipCount,
} from "../../../../games/roulette/presentation/chip-limit-notice/chip-limit-notice.tsx";
import { MATCH_CHIP_LIMIT } from "../../../../../shared/games/roulette/chip-limits.ts";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { PRACTICE_CHIP_LIMIT } from "../../../../../shared/games/roulette/modes/practice.ts";

/** 「chip-limit-notice」の確認画面。本番の部品を、枚数を変えて表示する。 */
export default function ChipLimitNoticeDemo() {
  const [count, setCount] = useState(PRACTICE_CHIP_LIMIT);
  return (
    <>
      <LabControls>
        <label>
          盤のチップの枚数
          <input
            type="range"
            min={0}
            max={PRACTICE_CHIP_LIMIT}
            value={count}
            onChange={(event) => setCount(Number(event.target.value))}
          />
        </label>
      </LabControls>
      <main style={{ position: "relative", width: "100%", height: "100%", background: "#0c1a12" }}>
        <aside className="match-controls practice-controls">
          <PracticeChipCount count={count} />
        </aside>
        {count >= PRACTICE_CHIP_LIMIT && (
          <section className="integrated-controls">
            <div style={{ height: 180 }} />
            <ChipLimitNotice />
            <div style={{ height: 120 }} />
            <div style={{ position: "relative", height: 1 }}>
              <ChipLimitNotice limit={MATCH_CHIP_LIMIT} />
            </div>
          </section>
        )}
      </main>
    </>
  );
}
