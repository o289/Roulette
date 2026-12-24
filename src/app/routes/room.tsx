import { useCallback, useRef, useState } from "react";
import type { CasinoGameId } from "../../../shared/casino-games.ts";
import { CasinoFloorView } from "../../features/lobby/casino-floor-view.tsx";
import { IntegratedTableDemo } from "../../game/GameView.tsx";
import type { Lobby } from "../../game/game-client.ts";
import type { EnteredRoom } from "../../network/room-client.ts";
import "../../styles/room.css";

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [leaveError, setLeaveError] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<"copied" | "manual">();
  const lastGame = useRef<CasinoGameId | undefined>(undefined);
  const url = new URL("/", window.location.origin);
  url.searchParams.set("room", entry.roomId);
  const inviteUrl = url.href;

  const onInvite = useCallback(() => {
    void navigator.clipboard.writeText(inviteUrl).then(
      () => setInviteStatus("copied"),
      () => setInviteStatus("manual"),
    );
  }, [inviteUrl]);
  const leave = useCallback(
    (roundId?: number) => setLeaveError(!entry.connection.leave(roundId)),
    [entry],
  );

  const lobby: Lobby = {
    roomId: entry.roomId,
    inviteUrl,
    inviteStatus,
    leaveError,
    onInvite,
    onLeave: leave,
    renderFloor(state, session, scene) {
      if (state.floor?.targetGameId) lastGame.current = state.floor.targetGameId;
      return (
        <CasinoFloorView
          state={state}
          pending={session.roomPending}
          sceneReady={scene.ready}
          sceneFailure={scene.failed}
          send={session.send}
          roomId={entry.roomId}
          host={state.role === "host"}
          onInvite={onInvite}
          onLeave={scene.leaveFloor ?? (() => leave())}
          leaveError={leaveError}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl}
          returnFrom={lastGame.current}
        />
      );
    },
  };

  return <IntegratedTableDemo entry={entry} onLeave={onLeave} lobby={lobby} />;
}
