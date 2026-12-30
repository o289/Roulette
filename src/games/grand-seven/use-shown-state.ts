import { useEffect, useState } from "react";
import { grandSevenEffectMs } from "../../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenPublicState } from "../../../shared/games/grand-seven/protocol.ts";
import { serverNow } from "../../network/server-clock.ts";

/** サーバーの時刻が `at` になったか。まだの場合は、その時刻に描き直す。 */
export function useReached(at: number) {
  const [, redraw] = useState(0);
  const reached = serverNow() >= at;
  useEffect(() => {
    if (reached) return;
    const timer = window.setTimeout(
      () => redraw((count) => count + 1),
      Math.max(0, at - serverNow()),
    );
    return () => window.clearTimeout(timer);
  });
  return reached;
}

/** 画面に出す状態。演出の間は前の状態を出し、先に結果を見せない。 */
export function useShownState(state: GrandSevenPublicState, before: GrandSevenPublicState | null) {
  const { step } = state;
  const played = useReached(step ? step.startedAt + grandSevenEffectMs(step.event) : 0);
  const hold = !played && state.phase !== "finished" && before?.gameId === state.gameId;
  return hold ? before : state;
}
