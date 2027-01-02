import { generateRoomId, ROOM_ID_ATTEMPTS } from "../core/room/room-id.ts";
import { createRoom } from "../core/room/room-service.ts";
import { createWaitingRoomState, type RoomState } from "../core/room/room-state.ts";
import type { RoomStore } from "../core/ports/room-store.ts";
import { nodeScheduler } from "./runtime.ts";
import type { CasinoGameBindings } from "../core/casino-games/registry.ts";

function createMemoryRoomStore(): RoomStore {
  const states = new Map<string, RoomState>();
  return {
    getOrCreate(id, initialize) {
      const existing = states.get(id);
      if (existing) return existing;
      const state = initialize();
      states.set(id, state);
      return state;
    },
    delete(id) {
      states.delete(id);
    },
  };
}

type ActiveRoom = { room: ReturnType<typeof createRoom> };

export function createRoomRegistry(
  /** 呼び出しの形を保つための記録先。部屋の記録は、今はここでは出さない。 */
  _logger: Pick<Console, "error">,
  store = createMemoryRoomStore(),
  hooks: {
    games?(roomId: string): CasinoGameBindings;
    onDelete?(roomId: string): void;
  } = {},
) {
  const activeRooms = new Map<string, ActiveRoom>();
  return {
    create() {
      const token = crypto.randomUUID();
      for (let attempt = 0; attempt < ROOM_ID_ATTEMPTS; attempt++) {
        const roomId = generateRoomId();
        if (activeRooms.has(roomId)) continue;
        const state = createWaitingRoomState(token);
        if (store.getOrCreate(roomId, () => state) !== state) continue;
        const room = createRoom(state, undefined, {
          casinoGames: hooks.games?.(roomId),
          after: nodeScheduler.after,
          onDelete() {
            hooks.onDelete?.(roomId);
            activeRooms.delete(roomId);
            store.delete(roomId);
          },
        });
        activeRooms.set(roomId, { room });
        return { roomId, token };
      }
      return null;
    },
    get(id: string) {
      return activeRooms.get(id);
    },
    dispose() {
      for (const id of activeRooms.keys()) store.delete(id);
      activeRooms.clear();
    },
  };
}
