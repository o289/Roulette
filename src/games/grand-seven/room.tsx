import { useCallback, useEffect, useState } from "react";
import { waitingRoomProps, type CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import { GrandSevenPlayScreen } from "./play-screen.tsx";
import { GrandSevenStage, type GrandSevenSeatAnchors } from "./presentation/grand-seven-stage.tsx";
import { useRoomAudio } from "./sound/use-room-audio.ts";
import { useGrandSevenRoom } from "./use-grand-seven-room.ts";
import { GrandSevenWaitingPanel } from "./waiting-panel.tsx";
import "../../styles/grand-seven.css";

/**
 * 3D画面を持ち、その上に待機か試合中の部品を重ねる。準備中から再戦まで、3D画面は作り直さない。
 * 試合が始まったら、専用の部屋へつなぐ。
 */
function GrandSevenRoom(props: CasinoGameRoomProps) {
  const { state: common, roomId, send, onLeave, reportScene } = props;
  const floor = common.floor;
  const started = floor?.phase === "game" && floor.started === true;
  const match = useGrandSevenRoom(roomId, common.owner, started);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const [anchors, setAnchors] = useState<GrandSevenSeatAnchors>({});
  // 待機画面の操作でも使えるようになり、再戦でも使い回す。
  const audio = useRoomAudio();
  const roundId = common.round.id;
  useEffect(() => {
    reportScene({
      ready: prepared && !sceneFailed,
      failed: sceneFailed,
      errorScreen: sceneFailed ? "unavailable" : undefined,
      leaveFloor: () => onLeave(roundId),
    });
  }, [reportScene, prepared, sceneFailed, onLeave, roundId]);
  const onSceneReady = useCallback(() => {
    setSceneFailed(false);
    setPrepared(true);
  }, []);
  const onSceneFailure = useCallback(() => setSceneFailed(true), []);
  const onReturn = () => {
    if (floor) send({ type: "returnToFloor", transitionId: floor.transitionId });
  };

  if (floor?.phase !== "game" && floor?.phase !== "transitioning") return null;
  const state = started ? match.state : null;
  return (
    <div className="gs-screen">
      <GrandSevenStage
        state={state}
        audio={audio}
        onSeatAnchors={setAnchors}
        onReady={onSceneReady}
        onFailure={onSceneFailure}
      />
      {floor.phase !== "game" ? null : state ? (
        <GrandSevenPlayScreen
          key={state.gameId}
          state={state}
          before={match.before}
          anchors={anchors}
          audio={audio}
          connected={match.connected}
          problem={match.problem}
          send={match.send}
          onReturn={onReturn}
          returnStatus={props.feedback || match.rejected}
          returnPending={props.pending}
        />
      ) : started ? (
        <div className="gs-notice">
          <p role={match.problem ? "alert" : "status"}>
            {match.problem || "GRAND SEVENに接続しています。"}
          </p>
          {match.problem && props.host && (
            <button type="button" disabled={props.pending} onClick={onReturn}>
              ゲーム選択へ戻る
            </button>
          )}
        </div>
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
