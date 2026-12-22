import { useEffect, useState, useSyncExternalStore } from "react";
import { SpectatorPanel } from "../../game/presentation/deathmatch/elimination.tsx";
import { MatchControls } from "../../game/presentation/deathmatch/match-controls.tsx";
import { RouletteRoom } from "../../game/roulette-room.tsx";
import { createLocalRoom, type LocalRoom } from "../../network/local-room.ts";
import { DEATHMATCH } from "../../../shared/game-modes/deathmatch.ts";
import { selectGameMode } from "../../../shared/game-modes/settings.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import "../../styles/room.css";
import "../../styles/elimination.css";

/**
 * ROULETTE の、卓の外の画面(待機、観戦、試合の操作)。
 * 本番と同じ部品を、ブラウザの中で動くサーバーコア(`createLocalRoom`)の状態で表示する。
 */
function useHostedRoom(setUp?: (room: LocalRoom) => void) {
  const [room, setRoom] = useState<LocalRoom | null>(null);
  useEffect(() => {
    const created = createLocalRoom(undefined, { hosted: true });
    setUp?.(created);
    setRoom(created);
    return () => created.dispose();
  }, [setUp]);
  return room;
}

/** 本番と同じコマンドで、NPC 1人を加えてデスマッチを始める。 */
function startDeathmatch(room: LocalRoom) {
  room.send({ type: "updateSettings", settings: selectGameMode(undefined, DEATHMATCH) });
  room.send({ type: "addNpc" });
  room.send({ type: "startGame" });
}

function Screen({
  room,
  children,
}: {
  room: LocalRoom;
  children: (state: RoomSnapshot) => React.ReactNode;
}) {
  const state = useSyncExternalStore(room.subscribeState, room.state);
  return state ? <main className="roulette-screen-lab">{children(state)}</main> : null;
}

export function WaitingRoomLab() {
  const room = useHostedRoom();
  if (!room) return null;
  return (
    <Screen room={room}>
      {(state) => (
        <RouletteRoom
          state={state}
          roomId="LOCAL"
          host={state.role === "host"}
          pending={false}
          saveSettings={async (settings) => room.send({ type: "updateSettings", settings })}
          send={room.send}
          onInvite={() => {}}
          onLeave={() => {}}
          feedback=""
          sceneReady
          sceneFailure={false}
          inviteUrl=""
          leaveError={false}
          renderFloor={() => null}
        />
      )}
    </Screen>
  );
}

export function SpectatorLab() {
  const room = useHostedRoom(startDeathmatch);
  if (!room) return null;
  return (
    <Screen room={room}>
      {(state) => state.deathmatch && <SpectatorPanel match={state.deathmatch} />}
    </Screen>
  );
}

export function MatchControlsLab() {
  const room = useHostedRoom(startDeathmatch);
  if (!room) return null;
  return (
    <Screen room={room}>
      {(state) => <MatchControls state={state} canBet send={room.send} />}
    </Screen>
  );
}
