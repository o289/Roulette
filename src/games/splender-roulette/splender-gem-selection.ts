import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import { actionCost } from "../../../shared/games/splender-roulette/free-action.ts";
import {
  GEM_TAKE_COUNTS,
  TAKE_GEMS_COINS,
  type SplenderBalance,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardGemKind } from "../../../shared/games/splender-roulette/card-face.ts";

export type GemTakeMode = 1 | 3;
export type GemTakeSelection = { mode: GemTakeMode; colors: readonly CardGemKind[] };
export const initialGemTakeSelection: GemTakeSelection = { mode: 3, colors: [] };

export function setGemTakeMode(selection: GemTakeSelection, mode: GemTakeMode): GemTakeSelection {
  return selection.mode === mode ? selection : { mode, colors: [] };
}

export function toggleGemTakeColor(
  selection: GemTakeSelection,
  color: CardGemKind,
): GemTakeSelection {
  const { mode, colors } = selection;
  if (colors.includes(color)) return { mode, colors: colors.filter((chosen) => chosen !== color) };
  if (mode === 1) return { mode, colors: [color] };
  return colors.length < mode ? { mode, colors: [...colors, color] } : selection;
}

export function gemTakeQuote(selection: GemTakeSelection, balance: SplenderBalance, freeLimit = 0) {
  const { mode, colors } = selection;
  const count = GEM_TAKE_COUNTS[mode];
  const funds = purseTotal(balance.coin);
  const cost = actionCost(TAKE_GEMS_COINS, freeLimit);
  const shortfall = cost - funds;
  const remaining = mode - colors.length;
  const reason =
    shortfall > 0
      ? `コインが足りません ― あと ${shortfall.toLocaleString("ja-JP")} コイン`
      : remaining > 0
        ? `あと${remaining}色を選んでください(${colors.length}/${mode}色)`
        : null;
  return {
    funds,
    cost,
    coinsAfter: shortfall > 0 ? null : funds - cost,
    count,
    gemsAfter: Object.fromEntries(colors.map((key) => [key, balance[key] + count])),
    reason,
  };
}
