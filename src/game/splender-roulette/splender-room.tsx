import { useCallback, useState } from "react";
import { readRoomToken } from "../../network/room-client.ts";
import type { CasinoGameRoomProps } from "../casino-game-room.ts";
import { SplenderRoomGame } from "./splender-live.tsx";

export function SplenderRoom({
  state,
  pending,
  feedback,
  send,
  roomId,
  host,
  onInvite,
  onLeave,
  inviteStatus,
  inviteUrl,
  leaveError,
  renderFloor,
}: CasinoGameRoomProps) {
  const [sceneStatus, setSceneStatus] = useState<"loading" | "ready" | "error">("loading");
  const onSceneStatus = useCallback((status: "ready" | "error") => setSceneStatus(status), []);
  const transitionId = state.floor?.transitionId ?? 0;
  const target = state.floor?.targetGameId;
  const leave = () => onLeave(state.round.id);
  const onReturn = () => {
    if (state.floor) send({ type: "returnToFloor", transitionId: state.floor.transitionId });
  };

  return (
    <>
      {state.floor?.phase !== "game" &&
        renderFloor(sceneStatus === "ready", sceneStatus === "error", leave)}
      <div
        className={`splender-room-mount${state.floor?.phase === "game" ? " is-visible" : ""}`}
        data-splender-transition={transitionId}
        data-splender-game={target ?? ""}
      >
        <SplenderRoomGame
          key={roomId}
          roomId={roomId}
          owner={state.owner}
          host={host}
          token={readRoomToken(roomId)}
          onInvite={onInvite}
          onLeave={leave}
          onReturn={onReturn}
          onSceneStatus={onSceneStatus}
          commonRoom={state}
          commonPending={pending}
          commonFeedback={feedback}
          sendCommon={send}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl}
          leaveError={leaveError}
        />
      </div>
    </>
  );
}
