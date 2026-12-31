import {
  canReturnFromPhase,
  type DedicatedRoom,
  type DedicatedRoomTransport,
} from "../core/casino-games/game-room.ts";
import { DEDICATED_ROOMS, type DedicatedRoomFactory } from "../core/casino-games/registry.ts";
import type { Scheduler } from "../core/ports/scheduler.ts";

/** 開発サーバーの専用の部屋を、部屋番号とゲームIDごとに、メモリ上で持つ。 */
export function createDevDedicatedRooms(
  scheduler: Scheduler,
  rooms: Readonly<Record<string, DedicatedRoomFactory>> = DEDICATED_ROOMS,
) {
  const active = new Map<string, Map<string, DedicatedRoom>>();
  const find = (gameId: string, roomId: string) => active.get(roomId)?.get(gameId);

  /** 共通の部屋が消える時に、その部屋番号の専用の部屋を全部片付ける。 */
  function discard(roomId: string) {
    for (const room of active.get(roomId)?.values() ?? []) room.dispose();
    active.delete(roomId);
  }

  function transport(
    gameId: string,
    create: DedicatedRoomFactory,
    roomId: string,
  ): DedicatedRoomTransport<unknown> {
    return {
      start(seed) {
        const room = create(seed as never, scheduler);
        if (!room.startFromCommon()) {
          room.dispose();
          throw new Error("専用の部屋の開始に失敗しました");
        }
        const games = active.get(roomId) ?? new Map<string, DedicatedRoom>();
        active.set(roomId, games.set(gameId, room));
      },
      reset() {
        find(gameId, roomId)?.dispose();
        active.get(roomId)?.delete(gameId);
      },
      canReturn: () => canReturnFromPhase(find(gameId, roomId)?.getPhase()),
    };
  }

  return {
    /** 共通の部屋へ渡す、ゲームごとの連絡先。 */
    bindings: (roomId: string) =>
      Object.fromEntries(
        Object.entries(rooms).map(([gameId, create]) => [
          gameId,
          transport(gameId, create, roomId),
        ]),
      ),
    find,
    discard,
    dispose() {
      for (const roomId of active.keys()) discard(roomId);
    },
  };
}
