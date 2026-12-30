import type { SplenderBalance } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardGemKind } from "../../../shared/games/splender-roulette/card-face.ts";
import { GEM_TAKE_COUNTS } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { GEM_CHIP_ORDER } from "../../../shared/games/splender-roulette/gem-kinds.ts";
import {
  SplenderActionPanel,
  SplenderBalanceLine,
  SplenderGemMark,
  costLabel,
} from "./splender-action-panel.tsx";
import { gemTakeQuote, type GemTakeMode, type GemTakeSelection } from "./splender-gem-selection.ts";

export function SplenderGemPanel({
  selection,
  balance,
  onMode,
  onColor,
  onReturn,
  onTake,
  freeLimit = 0,
}: {
  selection: GemTakeSelection;
  balance: SplenderBalance;
  onMode(mode: GemTakeMode): void;
  onColor(color: CardGemKind): void;
  onReturn(): void;
  onTake(): void;
  freeLimit?: number;
}) {
  const { mode, colors } = selection;
  const quote = gemTakeQuote(selection, balance, freeLimit);
  const { 1: same, 3: each } = GEM_TAKE_COUNTS;
  return (
    <SplenderActionPanel
      name="gems"
      title="宝石獲得"
      subtitle="宝石トレイと同じ並びで選びます"
      onReturn={onReturn}
    >
      <SplenderBalanceLine balance={balance} />
      <div className="splender-ui-segments" aria-label="獲得方法">
        <button
          type="button"
          className="splender-ui-button"
          aria-pressed={mode === 3}
          onClick={() => onMode(3)}
        >
          異なる3色を各{each}個
        </button>
        <button
          type="button"
          className="splender-ui-button"
          aria-pressed={mode === 1}
          onClick={() => onMode(1)}
        >
          同じ色を{same}個
        </button>
      </div>
      <div className="splender-ui-choice-list" aria-label="宝石の色">
        {GEM_CHIP_ORDER.filter((kind) => kind !== "wild").map((kind) => {
          const index = colors.indexOf(kind);
          return (
            <button
              key={kind}
              type="button"
              className="splender-ui-button splender-ui-choice"
              aria-pressed={index >= 0}
              aria-label={GEM_CHIP_KINDS[kind].label}
              disabled={mode === 3 && index < 0 && colors.length === 3}
              onClick={() => onColor(kind)}
            >
              <SplenderGemMark kind={kind} />
              {GEM_CHIP_KINDS[kind].label}
              <span>
                {index >= 0 ? (mode === 3 ? `×${each}・${index + 1}色目` : `×${same}`) : "選ぶ"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="splender-ui-panel-note">
        <p>
          {mode === 3 || colors.length === 0 ? `${colors.length}/${mode}色` : `${colors.length}色`}{" "}
          選択
          {colors.length === mode ? "済み" : "中"}
          {colors.length > 0 &&
            `:${colors.map((kind) => GEM_CHIP_KINDS[kind].label).join("・")} ${
              mode === 3
                ? `を各${quote.count}個(合計${colors.length * quote.count}個)`
                : `を${quote.count}個`
            }`}
        </p>
        <p>
          費用 <b>{costLabel(quote.cost)}</b> ・ 獲得後の残高{" "}
          {quote.coinsAfter?.toLocaleString("ja-JP") ?? "—"}
        </p>
      </div>
      <button
        className="splender-ui-button splender-ui-primary"
        type="button"
        disabled={!!quote.reason}
        aria-describedby={quote.reason ? "splender-gem-reason" : undefined}
        onClick={onTake}
      >
        {quote.cost === 0 ? "無料" : `${quote.cost}コイン`}で獲得する
      </button>
      {quote.reason && (
        <p className="splender-ui-reason" id="splender-gem-reason" role="status">
          {quote.reason}
        </p>
      )}
    </SplenderActionPanel>
  );
}
