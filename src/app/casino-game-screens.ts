import type { GameClient, GameClients } from "../game/game-client.ts";
import { RouletteGame } from "../games/roulette/roulette-game.tsx";
import { SplenderGame } from "../games/splender-roulette/splender-game.tsx";
import { GrandSevenGame as view_grand_seven } from "../games/grand-seven/room.tsx";
// scaffold:game-screen-imports

/** ゲームのIDと、画面の対応表。 */
export const GAME_CLIENTS = {
  roulette: { View: RouletteGame },
  "splender-roulette": { View: SplenderGame },
  "grand-seven": { View: view_grand_seven },
  // scaffold:game-screens
} satisfies GameClients;

export function gameClient(id: keyof GameClients): GameClient | undefined {
  return (GAME_CLIENTS as GameClients)[id as keyof typeof GAME_CLIENTS];
}
