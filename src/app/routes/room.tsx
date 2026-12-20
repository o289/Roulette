import { useRef, useState } from "react";
import type { CasinoGameId } from "../../../shared/casino-games.ts";
import { CasinoFloorView } from "../../features/lobby/casino-floor-view.tsx";
import { IntegratedTableDemo, type WaitingTableProps } from "../../game/GameView.tsx";
import type { EnteredRoom } from "../../network/room-client.ts";
import { casinoGameScreen } from "../casino-game-screens.ts";
import "../../styles/room.css";

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [leaveError, setLeaveError] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<"copied" | "manual">();
  const lastGame = useRef<CasinoGameId | undefined>(undefined);
  const inviteUrl = new URL("/", window.location.origin);
  inviteUrl.searchParams.set("room", entry.roomId);

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl.href);
      setInviteStatus("copied");
    } catch {
      setInviteStatus("manual");
    }
  }

  function renderWaiting(props: WaitingTableProps) {
    const { state, pending, sceneReady, sceneFailure, send } = props;
    if (!state.room || !state.role) return null;
    const host = state.role === "host";
    if (state.floor?.targetGameId) lastGame.current = state.floor.targetGameId;
    const leave = (roundId?: number) => setLeaveError(!entry.connection.leave(roundId));
    const onInvite = () => void copyInvite();
    const renderFloor = (ready: boolean, failed: boolean, leaveFloor = () => leave()) => (
      <CasinoFloorView
        state={state}
        pending={pending}
        sceneReady={ready}
        sceneFailure={failed}
        send={send}
        roomId={entry.roomId}
        host={host}
        onInvite={onInvite}
        onLeave={leaveFloor}
        leaveError={leaveError}
        inviteStatus={inviteStatus}
        inviteUrl={inviteUrl.href}
        returnFrom={lastGame.current}
      />
    );
    const Screen = casinoGameScreen(state)?.Screen;
    return Screen ? (
      <Screen
        key={state.floor?.transitionId}
        {...props}
        roomId={entry.roomId}
        host={host}
        onInvite={onInvite}
        onLeave={leave}
        leaveError={leaveError}
        inviteStatus={inviteStatus}
        inviteUrl={inviteUrl.href}
        renderFloor={renderFloor}
      />
    ) : (
      renderFloor(sceneReady, sceneFailure)
    );
  }

  return (
    <IntegratedTableDemo
      online
      entry={entry}
      renderWaiting={renderWaiting}
      replaceTable={(state) => casinoGameScreen(state)?.replacesTable === true}
      onLeave={onLeave}
    />
  );
}
