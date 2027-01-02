import { CHIP_PLAYER_NUMBERS } from "../../shared/games/common/state/chip-model.ts";
import type { RoomSession } from "./use-room-session.ts";

/** 画面の下の、部屋と接続の状況。`detail` は、ゲームの画面が続けて出す内容。 */
export function RoomFeedback({
  session,
  detail,
}: {
  session: Pick<RoomSession, "entry" | "room" | "roomStatus">;
  detail?: string;
}) {
  const { entry, room, roomStatus } = session;
  const owner = room?.owner ?? "red";
  return (
    <div className="integrated-feedback" role="status">
      卓 {entry.roomId} · {roomStatus || `接続済み · Player ${CHIP_PLAYER_NUMBERS[owner]}`}
      {detail}
    </div>
  );
}
