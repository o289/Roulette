import { PRACTICE_CHIP_LIMIT } from "../../../../../shared/games/roulette/modes/practice.ts";
import "../../../../styles/chip-limit-notice.css";

/** チップの上限を超える操作をした時の表示。 */
export function ChipLimitNotice({ limit = PRACTICE_CHIP_LIMIT }: { limit?: number }) {
  return (
    <div className="chip-limit-notice" role="alert">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 2 20h20L12 3Z" />
        <path d="M12 10v4" />
        <path d="M12 17.2v.1" />
      </svg>
      <div>
        <strong>盤に置けるチップは{limit}枚までです</strong>
        <p>今の操作は置かれていません。「1つ戻す」で減らすと、また置けます。</p>
      </div>
    </div>
  );
}

/** 練習パネルに出す、盤に置いた自分のチップの枚数。 */
export function PracticeChipCount({ count }: { count: number }) {
  return (
    <div className="practice-chip-count" data-full={count >= PRACTICE_CHIP_LIMIT || undefined}>
      <p>
        <span>盤に置いたチップ</span>
        <b>
          {count} / {PRACTICE_CHIP_LIMIT}枚
        </b>
      </p>
      <progress max={PRACTICE_CHIP_LIMIT} value={count} aria-label="盤に置いたチップの枚数" />
    </div>
  );
}
