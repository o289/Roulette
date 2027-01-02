import type { RoomCommand, RoomSnapshot } from "../../shared/protocol.ts";
import type { GameViewProps, SceneReport } from "./game-client.ts";

/** 待機画面が使うもの。 */
export type CasinoGameRoomProps<State extends RoomSnapshot = RoomSnapshot> = {
  state: State;
  pending: boolean;
  feedback: string;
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
export function waitingRoomProps<State extends RoomSnapshot>(
  { session, lobby, reportScene }: GameViewProps,
  state: State,
): CasinoGameRoomProps<State> | null {
  if (!lobby || !state.role) return null;
  return {
    state,
    pending: session.roomPending,
    feedback: session.roomStatus,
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
