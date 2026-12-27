import { ROOM_ID } from "../../shared/protocol.ts";
import type { RoomRound } from "../../shared/roulette-protocol.ts";
import { CHIP_PLAYER_NUMBERS } from "./state/chip-model.ts";
import type { RoomSession } from "./use-room-session.ts";

const ROUND_STATUS: Record<RoomRound["phase"], string> = {
  bluffPreparing: "回転を準備中",
  bluffRole: "役職通知",
  bluffDiscussion: "推理フェーズ",
  bluffVoting: "投票受付中",
  bluffVotes: "投票結果",
  bluffIdentity: "正体発表",
  open: "BET受付中",
  closed: "BET締切",
  spinning: "回転中",
  result: "結果発表",
  settling: "精算中",
  elimination: "脱落発表",
  presentation: "順位発表",
  retry: "回転をやり直せます",
  finished: "ゲーム終了",
};

/** 画面の下の、卓と接続の状況。 */
export function RoomFeedback({ session, detail }: { session: RoomSession; detail?: string }) {
  const { entry, room, roomStatus } = session;
  const owner = room?.owner ?? "red";
  return (
    <div className="integrated-feedback" role="status">
      卓 {entry?.roomId ?? ROOM_ID} ·{" "}
      {roomStatus || `接続済み · Player ${CHIP_PLAYER_NUMBERS[owner]}`}
      {room &&
        room.room?.phase !== "waiting" &&
        ` · ラウンド ${room.deathmatch?.roundNumber ?? room.practice?.roundNumber ?? room.round.id} · ${
          room.round.phase === "spinning" && room.wheel?.finished
            ? "着地済み・結果待ち"
            : ROUND_STATUS[room.round.phase]
        }`}
      {detail}
    </div>
  );
}
