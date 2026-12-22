import { useCallback, useEffect, useRef, useState } from "react";
import type { CasinoGameId } from "../../../shared/casino-games.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/game-modes/settings.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import { CasinoFloorView } from "../../features/lobby/casino-floor-view.tsx";
import { LabControls } from "../../game/presentation/lab-controls.tsx";
import { LocalIntegratedTable } from "./local-table.tsx";

/** カジノフロアの開発用の画面。ゲームの卓は、ブラウザの中だけで動く卓につないで開く。 */
export default function CasinoFloorDemo() {
  const [hostRole, setHostRole] = useState(true);
  const [floor, setFloor] = useState<NonNullable<RoomSnapshot["floor"]>>({
    phase: "floor",
    transitionId: 0,
    targetGameId: null,
    status: "idle",
    required: [],
    ready: [],
  });
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailure, setSceneFailure] = useState(false);
  const [previewMounted, setPreviewMounted] = useState(false);
  const [previewGeneration, setPreviewGeneration] = useState(0);
  const [inviteStatus, setInviteStatus] = useState<"copied" | "manual">();
  const lastGame = useRef<CasinoGameId | undefined>(undefined);
  const returnTimer = useRef<number | undefined>(undefined);
  if (floor.targetGameId) lastGame.current = floor.targetGameId;
  const onSceneReady = useCallback(() => setSceneReady(true), []);
  const onSceneFailure = useCallback(() => setSceneFailure(true), []);
  const send = useCallback(
    (command: RoomCommand) => {
      if (command.type === "enterGame" && hostRole && floor.phase === "floor") {
        window.clearTimeout(returnTimer.current);
        setSceneFailure(false);
        setSceneReady(false);
        setPreviewGeneration((generation) => generation + 1);
        setPreviewMounted(true);
        setFloor({
          phase: "transitioning",
          transitionId: command.transitionId,
          targetGameId: command.gameId,
          status: "loading",
          required: ["red", "blue"],
          ready: [],
        });
        return true;
      }
      if (
        (command.type === "gameReady" || command.type === "gameFailed") &&
        floor.phase === "transitioning" &&
        command.transitionId === floor.transitionId
      ) {
        setFloor({
          ...floor,
          phase: command.type === "gameReady" ? "game" : "floor",
          status: command.type === "gameReady" ? "ready" : "failed",
          ready: command.type === "gameReady" ? ["red", "blue"] : [],
        });
        return true;
      }
      if (command.type === "returnToFloor" && floor.phase === "game") {
        setFloor({ ...floor, phase: "floor", status: "idle", required: [], ready: [] });
        returnTimer.current = window.setTimeout(() => {
          setPreviewMounted(false);
          setSceneReady(false);
        }, 600);
        return true;
      }
      return false;
    },
    [floor, hostRole],
  );
  useEffect(() => () => window.clearTimeout(returnTimer.current), []);
  const state = {
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: {},
    floor,
    room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
    players: ["red", "blue"],
    role: hostRole ? "host" : "guest",
  } as unknown as RoomSnapshot;
  return (
    <main className="casino-floor-demo">
      {previewMounted && (
        <div className={`casino-floor-demo-table${floor.phase === "game" ? " is-visible" : ""}`}>
          <LocalIntegratedTable
            key={previewGeneration}
            onSceneReady={onSceneReady}
            onSceneFailure={onSceneFailure}
          />
        </div>
      )}
      <div className={`casino-floor-demo-map${floor.phase === "game" ? " is-hidden" : ""}`}>
        <CasinoFloorView
          state={state}
          pending={false}
          sceneReady={sceneReady}
          sceneFailure={sceneFailure}
          send={send}
          roomId="DEMO42"
          host={hostRole}
          onInvite={() => setInviteStatus("copied")}
          onLeave={() => {}}
          leaveError={false}
          inviteStatus={inviteStatus}
          inviteUrl="https://example.invalid/?room=DEMO42"
          returnFrom={lastGame.current}
        />
      </div>
      {floor.phase !== "game" && (
        <LabControls>
          <div className="casino-floor-demo-role">
            <span>{hostRole ? "ホスト" : "ゲスト"}モード</span>
            <button
              onClick={() => setHostRole((current) => !current)}
              disabled={floor.phase !== "floor"}
            >
              {hostRole ? "ゲストとして表示" : "ホストとして表示"}
            </button>
          </div>
        </LabControls>
      )}
      {floor.phase === "game" && (
        <LabControls>
          <button
            data-lab-play
            type="button"
            className="casino-floor-demo-return"
            onClick={() => send({ type: "returnToFloor", transitionId: floor.transitionId })}
          >
            ゲーム選択へ戻る
          </button>
        </LabControls>
      )}
    </main>
  );
}
