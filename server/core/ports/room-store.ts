import type { RoomState } from "../room/room-state.ts";

/** 実行中の部屋状態を管理する登録簿。サーバー内では各IDを1つの処理だけが所有する。 */
export interface RoomStore {
  getOrCreate(id: string, initialize: () => RoomState): RoomState;
  delete(id: string): void;
}
