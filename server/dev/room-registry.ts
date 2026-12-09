import { createRoom } from '../core/room/room-service.ts';
import { createRoomState, createWaitingRoomState, type RoomState } from '../core/room/room-state.ts';
import type { RoomStore } from '../core/ports/room-store.ts';
import { createWheelRuntime } from '../core/room/wheel-runtime.ts';
import { nodeScheduler } from './runtime.ts';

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

type ActiveRoom = {
  room: ReturnType<typeof createRoom>;
  runtime: ReturnType<typeof createWheelRuntime>;
};

export function createRoomRegistry(logger: Parameters<typeof createWheelRuntime>[1], store = createMemoryRoomStore()) {
  const activeRooms = new Map<string, ActiveRoom>();
  return {
    create() {
      const roomId = crypto.randomUUID();
      const token = crypto.randomUUID();
      const room = createRoom(store.getOrCreate(roomId, () => createWaitingRoomState(token)));
      activeRooms.set(roomId, { room, runtime: createWheelRuntime(room, logger, nodeScheduler) });
      return { roomId, token };
    },
    get(id: string) { return activeRooms.get(id); },
    getOrCreate(id: string): ActiveRoom {
      const existing = activeRooms.get(id);
      if (existing) return existing;

      const room = createRoom(store.getOrCreate(id, createRoomState));
      const active = { room, runtime: createWheelRuntime(room, logger, nodeScheduler) };
      activeRooms.set(id, active);
      return active;
    },
    dispose() {
      for (const [id, { runtime }] of activeRooms) {
        runtime.dispose();
        store.delete(id);
      }
      activeRooms.clear();
    },
  };
}
