import { useEffect, useState, useSyncExternalStore } from "react";
import { SpectatorPanel } from "../../games/roulette/presentation/deathmatch/elimination.tsx";
import { MatchControls } from "../../games/roulette/presentation/deathmatch/match-controls.tsx";
import { RouletteRoom } from "../../games/roulette/roulette-room.tsx";
import { createLocalRoom, type LocalRoom } from "../../network/local-room.ts";
import { DEATHMATCH } from "../../../shared/games/roulette/modes/deathmatch.ts";
import { selectGameMode, type GameSettings } from "../../../shared/games/roulette/settings.ts";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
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

/** 本番と同じコマンドで、ルール設定を変える。 */
const saveSettings = (room: LocalRoom, settings: GameSettings) =>
  room.send({ type: "updateSelectedGameSettings", gameId: "roulette", settings });

/** 本番と同じコマンドで、NPC 1人を加えてデスマッチを始める。 */
function startDeathmatch(room: LocalRoom) {
  saveSettings(room, selectGameMode(undefined, DEATHMATCH));
  room.send({ type: "addNpc" });
  room.send({ type: "startGame" });
}

function Screen({
  room,
  children,
}: {
  room: LocalRoom;
  children: (state: RouletteViewSnapshot) => React.ReactNode;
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
          saveSettings={async (settings) => saveSettings(room, settings)}
          send={room.send}
          onInvite={() => {}}
          onLeave={() => {}}
          feedback=""
          inviteUrl=""
          leaveError={false}
          reportScene={() => {}}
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
