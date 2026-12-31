import { BET_DURATION } from "../../common/bet-duration.ts";
import type { SplenderSettings } from "../splender-roulette.ts";

/** SPLENDER ROULETTE の SIMPLE モードの、設定の選択肢。 */
export const SPLENDER_PRESETS = {
  initialCoins: [5000, 10000, 20000, 50000, 100000],
  target: [10, 15, 20, 25, 30],
  actions: [30, 60, 90, 120],
  bets: BET_DURATION.options,
} as const;

/** 部屋を作った時の設定。 */
export const defaultSplenderSettings = (): SplenderSettings => ({
  initialCoins: 10000,
  target: 15,
  actionSeconds: 90,
  betSeconds: BET_DURATION.defaultValue,
  npcPreferences: [],
});
