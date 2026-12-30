import { useCallback, useEffect, useState } from "react";
import { waitingRoomProps, type CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import { GrandSevenPlayScreen } from "./play-screen.tsx";
import { useGrandSevenRoom } from "./use-grand-seven-room.ts";
import { GrandSevenWaitingPanel } from "./waiting-panel.tsx";
import "../../styles/grand-seven.css";

/** 待機か試合中かを選ぶ。試合が始まったら、専用の部屋へつなぐ。 */
function GrandSevenRoom(props: CasinoGameRoomProps) {
  const { state: common, roomId, send, onLeave, reportScene } = props;
  const floor = common.floor;
  const started = floor?.phase === "game" && floor.started === true;
  const match = useGrandSevenRoom(roomId, common.owner, started);
  const [sceneFailed, setSceneFailed] = useState(false);
  const roundId = common.round.id;
  // 待機中は3Dを描かないので、準備は済んでいる。失敗は、3Dの部品が知らせる。
  useEffect(() => {
    reportScene({
      ready: !sceneFailed,
      failed: sceneFailed,
      errorScreen: sceneFailed ? "unavailable" : undefined,
      leaveFloor: () => onLeave(roundId),
    });
  }, [reportScene, sceneFailed, onLeave, roundId]);
  const onSceneReady = useCallback(() => setSceneFailed(false), []);
  const onSceneFailure = useCallback(() => setSceneFailed(true), []);
  const onReturn = () => {
    if (floor) send({ type: "returnToFloor", transitionId: floor.transitionId });
  };

  if (floor?.phase !== "game") return null;
  if (started && match.state)
    return (
      <GrandSevenPlayScreen
        state={match.state}
        before={match.before}
        connected={match.connected}
        problem={match.problem}
        send={match.send}
        onReturn={onReturn}
        onSceneReady={onSceneReady}
        onSceneFailure={onSceneFailure}
      />
    );
  return (
    <div className="gs-screen">
      {started ? (
        <p className="gs-notice" role={match.problem ? "alert" : "status"}>
          {match.problem || "GRAND SEVENに接続しています。"}
        </p>
      ) : (
        <GrandSevenWaitingPanel {...props} onReturn={onReturn} />
      )}
    </div>
  );
}

export function GrandSevenGame(props: GameViewProps) {
  const room = props.session.room;
  const waiting = room && waitingRoomProps(props, room);
  return waiting && <GrandSevenRoom key={room.floor?.transitionId} {...waiting} />;
}
