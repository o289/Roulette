import type { CSSProperties, ReactNode } from "react";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  type ChipDenomination,
  type ChipOwner,
} from "../state/chip-model.ts";
import { countChips, type ChipCounts } from "../state/player-chip-wallet.ts";

type Props = {
  owner: ChipOwner;
  held: ChipCounts;
  unlimited?: boolean;
  selection: readonly ChipDenomination[];
  locked: boolean;
  dragging: boolean;
  canUndo: boolean;
  debugControls?: ReactNode;
  onAdd: (value: ChipDenomination) => void;
  onUndo: () => void;
  onClear: () => void;
  onGuide: () => void;
  onExchange?: () => void;
};

const format = new Intl.NumberFormat("ja-JP");
export function BetAmountControls({
  owner,
  held,
  unlimited = false,
  selection,
  locked,
  dragging,
  canUndo,
  debugControls,
  onAdd,
  onUndo,
  onClear,
  onGuide,
  onExchange,
}: Props) {
  const count = countChips(selection);
  const sum = selection.reduce((total, value) => total + value, 0);
  const disabled = locked || dragging;
  return (
    <div
      className="bet-amount-controls"
      style={{ "--chip-color": CHIP_OWNERS[owner].color } as CSSProperties}
    >
      <div role="group" aria-label="額面を選択" className="bet-denominations">
        {CHIP_DENOMINATIONS.map((denomination) => (
          <button
            type="button"
            key={denomination}
            disabled={disabled || (!unlimited && count[denomination] >= held[denomination])}
            onClick={() => onAdd(denomination)}
            aria-label={`${format.format(denomination)}のコインを追加`}
            aria-describedby={`bet-counts-${denomination}`}
          >
            <span className="bet-value-chip">{format.format(denomination)}</span>
            <span className="bet-chip-counts" id={`bet-counts-${denomination}`}>
              <span>保有：{unlimited ? "∞" : format.format(held[denomination]) + "枚"}</span>
              <span>選択：{format.format(count[denomination])}枚</span>
            </span>
          </button>
        ))}
      </div>
      <div className="bet-amount-total">
        <span>BET予定金額</span>
        <output aria-label="BET予定金額">{format.format(sum)}</output>
      </div>
      {debugControls}
      <div className="bet-amount-actions">
        {onExchange && (
          <button type="button" disabled={disabled} aria-haspopup="dialog" onClick={onExchange}>
            両替
          </button>
        )}
        <button type="button" disabled={disabled || !canUndo} onClick={onUndo}>
          1つ戻す
        </button>
        <button type="button" disabled={disabled || !selection.length} onClick={onClear}>
          クリア
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          onClick={(event) => {
            event.currentTarget.focus();
            onGuide();
          }}
        >
          BETガイド
        </button>
      </div>
    </div>
  );
}
