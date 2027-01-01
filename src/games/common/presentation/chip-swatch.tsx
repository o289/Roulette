import type { CSSProperties } from "react";
import {
  CHIP_DENOMINATION_COLORS,
  CHIP_DENOMINATION_TEXT_COLORS,
  type ChipDenomination,
} from "../../../../shared/games/common/state/chip-model.ts";

const format = new Intl.NumberFormat("ja-JP");

/** 画面の丸いチップの見本。色は金額で決まり、中央に金額を書く(額面ボタンと両替で使う)。 */
export function ChipSwatch({ value }: { value: ChipDenomination }) {
  return (
    <span
      className="bet-value-chip bet-money-chip"
      data-long={value >= 1000 || undefined}
      style={
        {
          "--chip-color": CHIP_DENOMINATION_COLORS[value],
          "--chip-text": CHIP_DENOMINATION_TEXT_COLORS[value],
        } as CSSProperties
      }
    >
      {format.format(value)}
    </span>
  );
}
