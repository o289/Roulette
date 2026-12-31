import type { CasinoGameId } from "../../shared/casino-games.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";

/** 描くゲームの画面を選ぶ。カジノフロアにいる時は、画面を出さない。 */
export function selectGameId(
  room: RoomSnapshot | undefined,
  hasFloor: boolean,
): CasinoGameId | undefined {
  // フロアのない開発用の卓と、状態が届く前(接続中・再接続中)は、ROULETTE の卓を出す。
  if (!hasFloor || !room?.floor) return "roulette";
  if (room.floor.phase === "floor") return undefined;
  return room.floor.targetGameId ?? "roulette";
}
