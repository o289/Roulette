import type { SplenderPhase } from "../../../shared/splender-roulette.ts";
import type { TablePreviewPhase } from "./table-camera.ts";

export const LIVE_CAMERA_PHASES = {
  waiting: "waiting",
  betting: "betting",
  locked: "spinning",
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
