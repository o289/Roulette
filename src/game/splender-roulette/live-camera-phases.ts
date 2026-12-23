import type { SplenderPhase } from "../../../shared/splender-roulette.ts";
import type { TablePreviewPhase } from "./table-camera.ts";

export const LIVE_CAMERA_PHASES = {
  waiting: "waiting",
  betting: "betting",
  locked: "noMoreBet",
  spinning: "spinning",
  result: "result",
  payout: "payout",
  choosing: "choosing",
  choosingNoble: "choosing",
  takingGems: "takingGems",
  buying: "buying",
  reserving: "reserving",
  upgrading: "upgrading",
  takingNoble: "takingNoble",
  betweenRounds: "betweenRounds",
  finished: "waiting",
  invalid: "waiting",
} as const satisfies Record<SplenderPhase, TablePreviewPhase>;

/** 自分の手番だけ、段階の既定の視点(卓全体)の代わりに使う視点。ほかの場面は `null`。 */
export function ownTurnView(phase: SplenderPhase, myTurn: boolean) {
  return phase === "choosing" && myTurn ? "splender" : null;
}
