import type { ReactNode } from "react";
import type { WaitingTableProps } from "./GameView.tsx";

export type CasinoGameRoomProps = WaitingTableProps & {
  roomId: string;
  host: boolean;
  onInvite(): void;
  onLeave(roundId?: number): void;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  leaveError: boolean;
  renderFloor(sceneReady: boolean, sceneFailure: boolean, onLeave?: () => void): ReactNode;
};
