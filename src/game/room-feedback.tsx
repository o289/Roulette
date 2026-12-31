import { ROOM_ID } from "../../shared/protocol.ts";
// ROULETTE は共通の画面で動くため、ここから段階の表示を読む(読み込みのテストの例外)。
import { rouletteRoundStatus } from "../games/roulette/roulette-round-status.ts";
import { CHIP_PLAYER_NUMBERS } from "../../shared/games/common/state/chip-model.ts";
import type { RoomSession } from "./use-room-session.ts";

/** 画面の下の、卓と接続の状況。 */
export function RoomFeedback({ session, detail }: { session: RoomSession; detail?: string }) {
  const { entry, room, roomStatus } = session;
  const owner = room?.owner ?? "red";
  return (
    <div className="integrated-feedback" role="status">
      卓 {entry?.roomId ?? ROOM_ID} ·{" "}
      {roomStatus || `接続済み · Player ${CHIP_PLAYER_NUMBERS[owner]}`}
      {room && room.room?.phase !== "waiting" && rouletteRoundStatus(room)}
      {detail}
    </div>
  );
}
