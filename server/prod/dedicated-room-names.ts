import type { DedicatedGameId } from "../core/casino-games/registry.ts";

/** 専用の部屋を持つゲームの、保存先の binding 名(wrangler.jsonc)。 */
export const DEDICATED_ROOM_BINDINGS = {
  "splender-roulette": "SPLENDER_ROOMS",
} as const satisfies Record<DedicatedGameId, string>;
