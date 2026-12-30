import { useEffect } from "react";
import type { GameViewProps } from "../../game/game-client.ts";

export function GrandSevenGame({ session, lobby, reportScene }: GameViewProps) {
  // 3Dの卓を作る場合は、準備ができてから ready にする。
  useEffect(() => reportScene({ ready: true, failed: false }), [reportScene]);
  const state = session.room;
  const floor = state?.floor;
  if (!lobby || !floor || floor.phase !== "game") return null;
  const host = state.role === "host";
  return (
    <aside className="room-waiting" aria-label="GRAND SEVENの開始待機">
      <h2>GRAND SEVEN</h2>
      <p role="status">
        {host ? "参加者を確認してゲームを開始してください" : "ホストのゲーム開始を待っています"}
      </p>
      <div className="room-waiting-actions">
        {host && (
          <button
            type="button"
            disabled={session.roomPending}
            onClick={() => session.send({ type: "startSelectedGame", gameId: "grand-seven" })}
          >
            ゲーム開始
          </button>
        )}
        <button type="button" onClick={lobby.onInvite}>
          部屋に招待
        </button>
        {host && (
          <button
            type="button"
            disabled={session.roomPending}
            onClick={() =>
              session.send({ type: "returnToFloor", transitionId: floor.transitionId })
            }
          >
            ゲーム選択へ戻る
          </button>
        )}
        <button type="button" onClick={() => lobby.onLeave()}>
          退出
        </button>
      </div>
    </aside>
  );
}
