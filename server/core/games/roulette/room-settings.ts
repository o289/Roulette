import { readGameSettings } from "../../../../shared/games/roulette/settings.ts";
import type {
  PublicRoomSettings,
  RoomRole,
} from "../../../../shared/games/roulette/public-room-state.ts";

// 部屋サービスから接続席の役割と現在の状態を受け取る。
export function confirmRoomSettings(
  room: PublicRoomSettings,
  role: RoomRole,
  candidate: unknown,
): PublicRoomSettings | null {
  if (role !== "host" || room.phase !== "waiting") return null;
  const settings = readGameSettings(candidate);
  return settings ? { ...room, settings } : null;
}
