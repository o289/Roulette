import type { CasinoGameRoom, DedicatedRoomTransport } from "../../casino-games/game-room.ts";
import type { GrandSevenSeed } from "./room.ts";

export function createGrandSevenGameRoom(
  transport: DedicatedRoomTransport<GrandSevenSeed>,
): CasinoGameRoom {
  return {
    tracksExternalMatch: true,
    start() {
      // 公開前に、共通ルームで確定した参加者と設定を使う試合開始処理を実装する。
      return false;
    },
    canReturn: () => transport.canReturn(),
    reset: () => transport.reset(),
  };
}
