import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
} from "../../../shared/games/roulette/settings.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";

/** 待機中のルール設定。フロアに ROULETTE の設定がなければ、既定の設定。 */
export function waitingSettings(floor: RoomSnapshot["floor"]) {
  return readGameSettings(floor?.settings) ?? DEFAULT_GAME_SETTINGS;
}
