import type { BluffView } from "../../../../shared/games/roulette/modes/bluff.ts";

/** 盤で光らせる当選番号。サーバーが番号を送るのは、BET受付中のうそつきだけ。 */
export function secretPocket(view: BluffView | undefined): number | null {
  return view?.stage === "betting" ? view.pocket : null;
}
