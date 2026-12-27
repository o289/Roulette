import type { SplenderPhase } from "../../../shared/games/splender-roulette/splender-roulette.ts";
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

/** 手番の人が行動や選択をしている間の段階。 */
const ACTION_PHASES: ReadonlySet<SplenderPhase> = new Set([
  "takingGems",
  "buying",
  "reserving",
  "takingNoble",
  "choosingNoble",
]);

/**
 * 段階の既定の視点の代わりに使う視点。`null` なら段階の既定を使う。
 * SPLENDERフェーズでは、自分の行動の時だけSPLENDERエリアから視点を動かす。
 */
export function ownTurnView(phase: SplenderPhase, myTurn: boolean) {
  if (phase === "choosing" || phase === "upgrading" || phase === "betweenRounds") return "splender";
  if (!ACTION_PHASES.has(phase)) return null;
  if (!myTurn) return "splender";
  return phase === "choosingNoble" ? "nobles" : null;
}
