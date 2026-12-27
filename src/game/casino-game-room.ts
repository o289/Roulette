import type { RoomCommand, RoomSnapshot } from "../../shared/protocol.ts";
import type { GameViewProps, SceneReport } from "./game-client.ts";
import type { RoomSession } from "./use-room-session.ts";

/** 待機画面が使うもの。 */
export type CasinoGameRoomProps = {
  state: RoomSnapshot;
  pending: boolean;
  feedback: string;
  saveSettings: RoomSession["saveSettings"];
  send(command: RoomCommand): boolean;
  roomId: string;
  host: boolean;
  onInvite(): void;
  onLeave(roundId?: number): void;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  leaveError: boolean;
  reportScene(report: SceneReport): void;
};

/** 画面の枠から渡るものを、待機画面の形にまとめる。 */
export function waitingRoomProps(
  { session, lobby, reportScene }: Pick<GameViewProps, "session" | "lobby" | "reportScene">,
  state: RoomSnapshot,
): CasinoGameRoomProps | null {
  if (!lobby || !state.room || !state.role) return null;
  return {
    state,
    pending: session.roomPending,
    feedback: session.roomStatus,
    saveSettings: session.saveSettings,
    send: session.send,
    roomId: lobby.roomId,
    host: state.role === "host",
    onInvite: lobby.onInvite,
    onLeave: lobby.onLeave,
    inviteStatus: lobby.inviteStatus,
    inviteUrl: lobby.inviteUrl,
    leaveError: lobby.leaveError,
    reportScene,
  };
}
