import type { DedicatedGameId } from "../core/casino-games/registry.ts";

/** 専用の部屋を持つゲームの、保存先の binding 名(wrangler.jsonc)。 */
export const DEDICATED_ROOM_BINDINGS = {
  // `ROOMS` は共通の部屋(RouletteRoom)。こちらは ROULETTE の卓。
  roulette: "ROULETTE_ROOMS",
  "splender-roulette": "SPLENDER_ROOMS",
  "grand-seven": "GRAND_SEVEN_ROOMS",
  // scaffold:dedicated-room-bindings
} as const satisfies Record<DedicatedGameId, string>;
