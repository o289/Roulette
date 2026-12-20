import { generateRoomId, ROOM_ID_ATTEMPTS } from '../core/room/room-id.ts';
import { createRoom } from '../core/room/room-service.ts';
import { createRoomState, createWaitingRoomState, type RoomState } from '../core/room/room-state.ts';
import type { RoomStore } from '../core/ports/room-store.ts';
import { createWheelRuntime } from '../core/room/wheel-runtime.ts';
import { nodeScheduler } from './runtime.ts';
import type { SplenderRoomSeed } from '../../shared/splender-roulette.ts';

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

export function createRoomRegistry(logger: Parameters<typeof createWheelRuntime>[1], store = createMemoryRoomStore(),
  hooks: { enterSplender?(roomId: string, seed: SplenderRoomSeed): void | Promise<void>; startSplender?(roomId: string, seed: SplenderRoomSeed): void | Promise<void>; returnFromSplender?(roomId: string): void | Promise<void>;
    canReturnFromSplender?(roomId: string): boolean | Promise<boolean>; deleteSplender?(roomId: string): void } = {}) {
  const activeRooms = new Map<string, ActiveRoom>();
  return {
    create() {
      const token = crypto.randomUUID();
      for (let attempt = 0; attempt < ROOM_ID_ATTEMPTS; attempt++) {
        const roomId = generateRoomId();
        if (activeRooms.has(roomId)) continue;
        const state = createWaitingRoomState(token);
        if (store.getOrCreate(roomId, () => state) !== state) continue;
        const room = createRoom(state, undefined, { onEnterSplender: (seed) => hooks.enterSplender?.(roomId, seed),
          onStartSplender: (seed) => hooks.startSplender?.(roomId, seed),
          onReturnFromSplender: () => hooks.returnFromSplender?.(roomId), canReturnFromSplender: () => hooks.canReturnFromSplender?.(roomId) ?? false, onDelete() {
          hooks.deleteSplender?.(roomId);
          activeRooms.get(roomId)?.runtime.dispose();
          activeRooms.delete(roomId);
          store.delete(roomId);
        } });
        activeRooms.set(roomId, { room, runtime: createWheelRuntime(room, logger, nodeScheduler) });
        return { roomId, token };
      }
      return null;
    },
    get(id: string) { return activeRooms.get(id); },
    getOrCreate(id: string): ActiveRoom {
      const existing = activeRooms.get(id);
      if (existing) return existing;

      const room = createRoom(store.getOrCreate(id, createRoomState), undefined, {
        onEnterSplender: (seed) => hooks.enterSplender?.(id, seed),
        onStartSplender: (seed) => hooks.startSplender?.(id, seed),
        onReturnFromSplender: () => hooks.returnFromSplender?.(id),
        canReturnFromSplender: () => hooks.canReturnFromSplender?.(id) ?? false,
        onDelete: () => hooks.deleteSplender?.(id),
      });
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
