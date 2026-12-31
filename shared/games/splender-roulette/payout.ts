import { boardBets, getBoardBet, type RouletteBet } from "../common/board/board-model.ts";
import { jewelryBetCategory } from "../common/roulette-rules.ts";

/** SPLENDER ROULETTE の利益の倍率。ここにない賭け先は、共通の盤の倍率を使う。 */
const ALL_JEWELS_PROFIT = 5;
const SINGLE_JEWEL_PROFIT = 35;

const OVERRIDES: ReadonlyMap<string, RouletteBet> = new Map(
  boardBets("jewelry").flatMap((bet) => {
    const category = jewelryBetCategory(bet.id);
    if (category === "regular") return [];
    const multiplier = category === "all-jewels" ? ALL_JEWELS_PROFIT : SINGLE_JEWEL_PROFIT;
    return [[bet.id, Object.freeze({ ...bet, multiplier })] as const];
  }),
);

/** 共通の盤の賭け先を、SPLENDER の倍率にしたもの。同じ賭け先には、同じオブジェクトを返す。 */
export const withSplenderMultiplier = (bet: RouletteBet): RouletteBet =>
  OVERRIDES.get(bet.id) ?? bet;

/** SPLENDER の盤の賭け先。サーバーの精算と画面の表示で使う。 */
export function splenderBoardBet(betId: string): RouletteBet | null {
  const bet = getBoardBet(betId, "jewelry");
  return bet && withSplenderMultiplier(bet);
}
