import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ROOM_ID } from "../../shared/protocol.ts";
import {
  clearActiveRoom,
  readActiveRoom,
  restoreRoom,
  RoomAdmissionError,
  type EnteredRoom,
} from "../network/room-client.ts";

const IntegratedTableDemo = lazy(() =>
  import("../game/GameView.tsx").then((module) => ({ default: module.IntegratedTableDemo })),
);
const Room = lazy(() => import("./routes/room.tsx").then((module) => ({ default: module.Room })));
import { WebglGate } from "../game/presentation/webgl-error/webgl-error.tsx";
import { canUseWebgl } from "../game/scene/webgl-support.ts";

const Lobby = lazy(() =>
  import("./routes/lobby.tsx").then((module) => ({ default: module.Lobby })),
);
const DevLab = import.meta.env.DEV ? lazy(() => import("./routes/dev-lab.tsx")) : null;

export function App() {
  const query = new URLSearchParams(window.location.search);
  const roomId = query.get("room");
  // 3D画面を作れない端末では、入口も再接続も始めない。
  const production = (
    <WebglGate check={canUseWebgl}>
      <ProductionFlow invitedRoomId={roomId} />
    </WebglGate>
  );

  return (
    <Suspense fallback={null}>
      {import.meta.env.PROD || query.get("demo") === "prod" ? (
        production
      ) : roomId === ROOM_ID ? (
        <IntegratedTableDemo />
      ) : roomId ? (
        production
      ) : (
        DevLab && <DevLab demo={query.get("demo")} />
      )}
    </Suspense>
  );
}

function ProductionFlow({ invitedRoomId }: { invitedRoomId: string | null }) {
  const [entered, setEntered] = useState<EnteredRoom>();
  const [previousRoom] = useState(readActiveRoom);
  const [restoring, setRestoring] = useState(Boolean(previousRoom));
  useEffect(() => {
    if (!previousRoom) return;
    const controller = new AbortController();
    void restoreRoom(previousRoom, controller.signal)
      .then((room) => {
        if (controller.signal.aborted) room.connection.close();
        else setEntered(room);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && error instanceof RoomAdmissionError && error.code)
          clearActiveRoom();
      })
      .finally(() => {
        if (!controller.signal.aborted) setRestoring(false);
      });
    return () => controller.abort();
  }, [previousRoom]);
  useEffect(() => () => entered?.connection.close(), [entered]);
  const leave = useCallback(() => {
    clearActiveRoom();
    setEntered(undefined);
  }, []);

  // 部屋モジュールの読み込み中も接続の所有者をマウントしたままにする。
  if (entered)
    return (
      <Suspense fallback={null}>
        <Room key={entered.roomId} entry={entered} onLeave={leave} />
      </Suspense>
    );
  if (restoring)
    return (
      <p className="integrated-feedback" role="status">
        部屋に再接続しています
      </p>
    );
  return <Lobby onEnter={setEntered} invitedRoomId={invitedRoomId} />;
}
