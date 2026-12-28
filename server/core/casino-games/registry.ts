import type { CasinoGameId, EnterableGameId } from "../../../shared/casino-games.ts";
import {
  createSplenderGameRoom,
  type SplenderRoomTransport,
} from "../games/splender-roulette/common-room.ts";
import { createRouletteGameRoom, type RouletteRoomBindings } from "../games/roulette/engine.ts";
import type { CasinoGameRoom } from "./game-room.ts";
// scaffold:game-engine-imports

export const DEFAULT_CASINO_GAME_ID = "roulette";

export type CasinoGameBindings = { splender?: SplenderRoomTransport };

export function createCasinoGameRooms(
  roulette: RouletteRoomBindings,
  { splender }: CasinoGameBindings,
): Readonly<
  Partial<Record<CasinoGameId, CasinoGameRoom>> &
    // 入れるゲームは必ず書く。実行環境にない場合は undefined。
    Record<EnterableGameId, CasinoGameRoom | undefined>
> {
  return {
    roulette: createRouletteGameRoom(roulette),
    "splender-roulette": splender && createSplenderGameRoom(splender),
    // scaffold:game-engines
  };
}
