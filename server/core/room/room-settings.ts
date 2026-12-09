import { readGameSettings } from '../../../shared/game-modes/settings.ts';
import type { PublicRoomSettings, RoomRole } from '../../../shared/public-room-state.ts';

// The room service supplies the role of the connected seat and its current state.
export function confirmRoomSettings(
  room: PublicRoomSettings,
  role: RoomRole,
  candidate: unknown,
): PublicRoomSettings | null {
  if (role !== 'host' || room.phase !== 'waiting') return null;
  const settings = readGameSettings(candidate);
  return settings ? { ...room, settings } : null;
}
