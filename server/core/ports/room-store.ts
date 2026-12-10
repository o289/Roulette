import type { RoomState } from '../room/room-state.ts';

/** Registry of live, mutable room state. Each ID has one owner in the running server. */
export interface RoomStore {
  getOrCreate(id: string, initialize: () => RoomState): RoomState;
  delete(id: string): void;
}
