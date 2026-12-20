import type { ComponentType } from "react";
import type { CasinoGameId } from "../../shared/casino-games.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { CasinoGameRoomProps } from "../game/casino-game-room.ts";
import { RouletteRoom } from "../game/roulette-room.tsx";
import { SplenderRoom } from "../game/splender-roulette/splender-room.tsx";
// scaffold:game-screen-imports

type CasinoGameScreen = {
  Screen: ComponentType<CasinoGameRoomProps>;
  replacesTable?: boolean;
};

const CASINO_GAME_SCREENS: Readonly<Partial<Record<CasinoGameId, CasinoGameScreen>>> = {
  roulette: { Screen: RouletteRoom },
  "splender-roulette": { Screen: SplenderRoom, replacesTable: true },
  // scaffold:game-screens
};

export function casinoGameScreen(state: RoomSnapshot): CasinoGameScreen | undefined {
  const floor = state.floor;
  if (!floor?.targetGameId || floor.phase === "floor") return undefined;
  const screen = CASINO_GAME_SCREENS[floor.targetGameId];
  if (floor.phase === "game" || screen?.replacesTable) return screen;
}
