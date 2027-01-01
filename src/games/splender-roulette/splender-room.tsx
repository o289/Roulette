import { useCallback, useEffect, useState } from "react";
import { readRoomToken } from "../../network/room-client.ts";
import type { CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import { SplenderRoomGame } from "./splender-live.tsx";
import type { SplenderArea } from "./splender-area.ts";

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
  reportScene,
  area,
}: CasinoGameRoomProps & { area?: SplenderArea }) {
  const [sceneStatus, setSceneStatus] = useState<"loading" | "ready" | "error">("loading");
  const onSceneStatus = useCallback((status: "ready" | "error") => setSceneStatus(status), []);
  const transitionId = state.floor?.transitionId ?? 0;
  const target = state.floor?.targetGameId;
  const leave = () => onLeave(state.round.id);
  const roundId = state.round.id;
  // 準備の状況を枠へ知らせる。フロアは枠が表示する。
  useEffect(() => {
    reportScene({
      ready: sceneStatus === "ready",
      failed: sceneStatus === "error",
      leaveFloor: () => onLeave(roundId),
    });
  }, [reportScene, sceneStatus, onLeave, roundId]);
  const onReturn = () => {
    if (state.floor) send({ type: "returnToFloor", transitionId: state.floor.transitionId });
  };

  return (
    <>
      <div
        className={`splender-room-mount${state.floor?.phase === "game" ? " is-visible" : ""}`}
        data-splender-transition={transitionId}
        data-splender-game={target ?? ""}
      >
        <SplenderRoomGame
          key={roomId}
          area={area}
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
