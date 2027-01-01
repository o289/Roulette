import { useCallback, useEffect, useRef, useState } from "react";
import { gameClient } from "../app/casino-game-screens.ts";
import type { EnteredRoom } from "../network/room-client.ts";
import type { GameViewProps, Lobby, SceneReport } from "./game-client.ts";
import { ConnectionReplacedNotice } from "./presentation/connection-replaced/connection-replaced.tsx";
import { WebglErrorScreen } from "./presentation/webgl-error/webgl-error.tsx";
import { RoomFeedback } from "./room-feedback.tsx";
import { nextFloorAttempt } from "../games/common/scene/scene-boot.ts";
import { selectGameId } from "./select-game.ts";
import { useRoomSession } from "./use-room-session.ts";

const NOT_READY: SceneReport = { ready: false, failed: false };

type ShellProps = Partial<Pick<GameViewProps, "onSceneReady" | "onSceneFailure">> & {
  entry?: EnteredRoom;
  onLeave?: () => void;
  lobby?: Lobby;
  /** ゲームの画面だけが使う値。枠は中身を見ずに、そのまま渡す。 */
  gameProps?: object;
};

/** 全ゲーム共通の枠。部屋へつなぎ、ゲームの画面かカジノフロアを描く。 */
export function IntegratedTableDemo({
  entry,
  onLeave,
  lobby,
  gameProps,
  ...props
}: ShellProps = {}) {
  const session = useRoomSession({ entry, onLeave });
  const { room } = session;
  const [scene, setScene] = useState(NOT_READY);
  // 部屋に入った時刻は、この枠を開いた時に1回だけ残す。
  const [memory] = useState<GameViewProps["memory"]>(() => ({ enteredAt: Date.now() }));
  const attempt = useRef<number | undefined>(undefined);
  const gameId = selectGameId(room, Boolean(lobby));
  const View = gameId && gameClient(gameId)?.View;
  const reportScene = useCallback((report: SceneReport) => setScene(report), []);
  // 画面を閉じた後も、3D の失敗の案内は、次に入り直すまで残す。
  const [shownGame, setShownGame] = useState(gameId);
  if (shownGame !== gameId) {
    setShownGame(gameId);
    if (!gameId)
      setScene((current) => ({ ...current, ready: false, failed: false, leaveFloor: undefined }));
  }
  useEffect(() => {
    const next = nextFloorAttempt(attempt.current, room?.floor);
    if (next === null) return;
    attempt.current = next;
    setScene(NOT_READY);
  }, [room?.floor]);
  const floorShown = lobby && room?.room && room.role && room.floor && room.floor.phase !== "game";

  return (
    <main className="integrated-demo">
      {View && (
        <View
          {...gameProps}
          {...props}
          session={session}
          lobby={lobby}
          reportScene={reportScene}
          memory={memory}
        />
      )}
      {!gameId && <RoomFeedback session={session} />}
      {floorShown && lobby.renderFloor(room, session, scene)}
      {session.replaced && <ConnectionReplacedNotice />}
      {scene.errorScreen && <WebglErrorScreen key={scene.errorScreen} kind={scene.errorScreen} />}
    </main>
  );
}
