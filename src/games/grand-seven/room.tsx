import { useCallback, useEffect, useState } from "react";
import { waitingRoomProps, type CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import { GrandSevenPlayScreen } from "./play-screen.tsx";
import { useRoomAudio } from "./sound/use-room-audio.ts";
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
  const [prepared, setPrepared] = useState(false);
  // 待機画面の操作でも使えるようになり、再戦でも使い回す。
  const audio = useRoomAudio();
  const roundId = common.round.id;
  // 枠は、移動を始めた時の effect で準備の状況を消す。子の effect はその前に動くので、
  // 準備の完了は、次の描画で知らせる。待機中は3Dを描かないので、待つものはない。
  useEffect(() => setPrepared(true), []);
  useEffect(() => {
    reportScene({
      ready: prepared && !sceneFailed,
      failed: sceneFailed,
      errorScreen: sceneFailed ? "unavailable" : undefined,
      leaveFloor: () => onLeave(roundId),
    });
  }, [reportScene, prepared, sceneFailed, onLeave, roundId]);
  const onSceneReady = useCallback(() => setSceneFailed(false), []);
  const onSceneFailure = useCallback(() => setSceneFailed(true), []);
  const onReturn = () => {
    if (floor) send({ type: "returnToFloor", transitionId: floor.transitionId });
  };

  if (floor?.phase !== "game") return null;
  if (started && match.state)
    return (
      <GrandSevenPlayScreen
        key={match.state.gameId}
        state={match.state}
        before={match.before}
        audio={audio}
        connected={match.connected}
        problem={match.problem}
        send={match.send}
        onReturn={onReturn}
        returnStatus={props.feedback || match.rejected}
        returnPending={props.pending}
        onSceneReady={onSceneReady}
        onSceneFailure={onSceneFailure}
      />
    );
  return (
    <div className="gs-screen">
      {started ? (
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
