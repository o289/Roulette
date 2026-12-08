import type { CSSProperties } from 'react';
import { CHIP_DENOMINATIONS, CHIP_OWNERS, type ChipDenomination, type ChipOwner } from './chip-model.ts';

type Props = {
  owner: ChipOwner;
  selection: readonly ChipDenomination[];
  locked: boolean;
  dragging: boolean;
  canUndo: boolean;
  onAdd: (value: ChipDenomination) => void;
  onUndo: () => void;
  onClear: () => void;
};

const format = new Intl.NumberFormat('ja-JP');
export function BetAmountControls({ owner, selection, locked, dragging, canUndo, onAdd, onUndo, onClear }: Props) {
  const count = { 1: 0, 10: 0, 100: 0, 1000: 0 };
  let sum = 0;
  for (const value of selection) {
    count[value]++;
    sum += value;
  }
  const disabled = locked || dragging;
  return <div className="bet-amount-controls" style={{ '--chip-color': CHIP_OWNERS[owner].color } as CSSProperties}>
    <div role="group" aria-label="額面を選択" className="bet-denominations">
      {CHIP_DENOMINATIONS.map((denomination) => (
        <button type="button" key={denomination} disabled={disabled} onClick={() => onAdd(denomination)} aria-label={`${format.format(denomination)}のコインを追加`}>
          <span className="bet-value-chip">{format.format(denomination)}</span>
          <span aria-label={`${count[denomination]}枚`}>×{count[denomination]}</span>
        </button>
      ))}
    </div>
    <div className="bet-amount-total">
      <span>BET予定金額</span>
      <output aria-label="BET予定金額">{format.format(sum)}</output>
    </div>
    <div className="bet-amount-actions">
      <button type="button" disabled={disabled || !canUndo} onClick={onUndo}>1つ戻す</button>
      <button type="button" disabled={disabled || !selection.length} onClick={onClear}>クリア</button>
    </div>
  </div>;
}
