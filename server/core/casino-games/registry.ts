import type { CasinoGameId } from "../../../shared/casino-games.ts";
import {
  createSplenderGameRoom,
  type SplenderRoomTransport,
} from "../splender-roulette/common-room.ts";
import type { CasinoGameRoom } from "./game-room.ts";

export type CasinoGameBindings = { splender?: SplenderRoomTransport };

export function createCasinoGameRooms({
  splender,
}: CasinoGameBindings): Readonly<Partial<Record<CasinoGameId, CasinoGameRoom>>> {
  return {
    "splender-roulette": splender && createSplenderGameRoom(splender),
    // scaffold:game-engines
  };
}
