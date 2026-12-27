import { getGameMode } from "../../../shared/games/roulette/settings.ts";
import type { RoomSession } from "../../game/use-room-session.ts";
import type { MatchPresentation } from "./presentation/deathmatch/match-results.tsx";

/**
 * 試合結果の画面に渡す値を作る。試合が終わっていなければ undefined。
 *
 * 使う部品:
 * - getGameMode: ゲームモードの名前を調べる
 */
export function matchOutcome(
  preview: MatchPresentation | undefined,
  session: Pick<
    RoomSession,
    "room" | "roomStatus" | "setRoomStatus" | "roomPending" | "returnGate" | "send"
  >,
  audio: AudioContext | null,
) {
  const { room, roomStatus, setRoomStatus, roomPending, returnGate, send } = session;
  const match = room?.deathmatch;
  const ranked = match?.competition;
  return (
    preview ??
    (room && match?.result && room.round.phase === "finished"
      ? {
          match,
          modeName: room.room && getGameMode(room.room.settings.mode).name,
          owner: room.owner,
          statistics: room.statistics,
          audio,
          isHost: room.role === "host",
          onReturnToWaiting: () => {
            if (roomPending) return;
            returnGate.request(() => {
              const sent = send({
                type: "returnToFloor",
                transitionId: room.floor?.transitionId ?? 0,
              });
              if (!sent) setRoomStatus("再接続してから待機画面へ戻ってください");
              return sent;
            });
          },
          returnStatus: roomStatus,
          returnPending: roomPending,
          onRematch: ranked && room.role === "host" ? () => send({ type: "rematch" }) : undefined,
          onReturnToSettings:
            room.role === "host" && room.floor?.phase === "game"
              ? () => send({ type: "returnToSettings" })
              : undefined,
          rematchDisabled:
            roomPending ||
            (room.players?.length ?? 0) < (room.room?.settings.mode === "bluff" ? 3 : 2),
        }
      : undefined)
  );
}
