import type { CSSProperties } from "react";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import {
  countChips,
  type ChipCounts,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";

/** 額面ボタンの後ろに足すボタン(SPLENDER ROULETTE の宝石チップなど)。 */
export type BetChipOption = {
  key: string;
  label: string;
  /** ボタンに添える名前(宝石の種類など)。 */
  name?: string;
  ariaLabel: string;
  /** 保有数。`null` は無制限。 */
  held: number | null;
  selected: number;
  disabled?: boolean;
  /** 丸いチップの見た目(色など)。 */
  chipStyle?: CSSProperties;
  onAdd: () => void;
};

type Props = {
  owner: ChipOwner;
  held: ChipCounts;
  unlimited?: boolean;
  selection: readonly ChipDenomination[];
  locked: boolean;
  dragging: boolean;
  canUndo: boolean;
  /** 表示する額面。省略すると全額面。 */
  denominations?: readonly ChipDenomination[];
  /** 額面ボタンの後ろに足すボタン。 */
  extraOptions?: readonly BetChipOption[];
  /** BET予定金額の表示を差し替える(宝石の個数など)。 */
  total?: { label: string; value: string };
  /** 額面以外(宝石など)も含めて、選択中のチップがあるか。省略すると額面の選択で判定する。 */
  hasSelection?: boolean;
  /** 額面ボタンをすべて押せなくする(選択中の資産がコインではないときなど)。 */
  denominationsDisabled?: boolean;
  onAdd: (value: ChipDenomination) => void;
  onUndo: () => void;
  onClear: () => void;
  onGuide?: () => void;
  onExchange?: () => void;
  /** 額面ごとの保有数を出すか。保有数がないゲームは false にする。 */
  showHeld?: boolean;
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
  denominations = CHIP_DENOMINATIONS,
  extraOptions,
  total,
  hasSelection,
  denominationsDisabled = false,
  onAdd,
  onUndo,
  onClear,
  onGuide,
  onExchange,
  showHeld = true,
}: Props) {
  const count = countChips(selection);
  const sum = selection.reduce((total, value) => total + value, 0);
  const disabled = locked || dragging;
  const buttonCount = denominations.length + (extraOptions?.length ?? 0);
  return (
    <div
      className="bet-amount-controls"
      style={{ "--chip-color": CHIP_OWNERS[owner].color } as CSSProperties}
    >
      <div
        role="group"
        aria-label="額面を選択"
        className="bet-denominations"
        style={
          extraOptions?.length ? ({ "--bet-columns": buttonCount } as CSSProperties) : undefined
        }
      >
        {denominations.map((denomination) => (
          <button
            type="button"
            key={denomination}
            disabled={
              disabled ||
              denominationsDisabled ||
              (!unlimited && count[denomination] >= held[denomination])
            }
            onClick={() => onAdd(denomination)}
            aria-label={`${format.format(denomination)}のコインを追加`}
            aria-describedby={`bet-counts-${denomination}`}
          >
            <span className="bet-value-chip">{format.format(denomination)}</span>
            <span className="bet-chip-counts" id={`bet-counts-${denomination}`}>
              {showHeld && (
                <span>保有：{unlimited ? "∞" : format.format(held[denomination]) + "枚"}</span>
              )}
              <span>選択：{format.format(count[denomination])}枚</span>
            </span>
          </button>
        ))}
        {extraOptions?.map((option) => (
          <button
            type="button"
            key={option.key}
            disabled={
              disabled ||
              option.disabled ||
              (option.held !== null && option.selected >= option.held)
            }
            onClick={option.onAdd}
            aria-label={option.ariaLabel}
            aria-describedby={`bet-counts-${option.key}`}
          >
            <span className="bet-value-chip" style={option.chipStyle}>
              {option.label}
            </span>
            {option.name && <span className="bet-chip-name">{option.name}</span>}
            <span className="bet-chip-counts" id={`bet-counts-${option.key}`}>
              <span>保有：{option.held === null ? "∞" : format.format(option.held) + "個"}</span>
              <span>選択：{format.format(option.selected)}個</span>
            </span>
          </button>
        ))}
      </div>
      <div className="bet-amount-total">
        <span>{total?.label ?? "BET予定金額"}</span>
        <output aria-label={total?.label ?? "BET予定金額"}>
          {total?.value ?? format.format(sum)}
        </output>
      </div>
      <div className="bet-amount-actions">
        {onExchange && (
          <button type="button" disabled={disabled} aria-haspopup="dialog" onClick={onExchange}>
            両替
          </button>
        )}
        <button type="button" disabled={disabled || !canUndo} onClick={onUndo}>
          1つ戻す
        </button>
        <button
          type="button"
          disabled={disabled || !(hasSelection ?? selection.length > 0)}
          onClick={onClear}
        >
          クリア
        </button>
        {onGuide && (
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
        )}
      </div>
    </div>
  );
}
