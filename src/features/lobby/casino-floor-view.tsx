import { useCallback, useEffect, useRef, useState } from "react";
import { CASINO_FLOOR_GAMES, type CasinoGameId } from "../../../shared/casino-games.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/game-modes/settings.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../game/state/chip-model.ts";
import { IntegratedTableDemo } from "../../game/GameView.tsx";
import { LabControls } from "../../game/presentation/lab-controls.tsx";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import type {
  FloorLocation,
  FloorNavigationAction,
  FloorSignBounds,
} from "./casino-floor-scene.ts";
import { CasinoFloorScene } from "./casino-floor-scene.ts";
import "../../styles/casino-floor.css";

const HALL: FloorLocation = { type: "hall", waypoint: 0 };

function navigationFor(location: FloorLocation): FloorNavigationAction[] {
  const actions: FloorNavigationAction[] = [];
  const add = (id: string, label: string, x: number, z: number, dx: number, dz: number) =>
    actions.push({ id, label, position: [x, z], direction: [dx, dz] });
  if (location.type === "hall") {
    const waypoint = location.waypoint;
    const baseZ = [7.5, 1.5, -4.5][waypoint];
    const left = CASINO_FLOOR_GAMES.find(
      (game) => game.placement.side === "left" && game.placement.order === waypoint,
    )!;
    const right = CASINO_FLOOR_GAMES.find(
      (game) => game.placement.side === "right" && game.placement.order === waypoint,
    )!;
    add(`game:${left.id}`, left.name, -1.55, baseZ - 4.4, -1, 0);
    add(`game:${right.id}`, right.name, 1.55, baseZ - 4.4, 1, 0);
    if (waypoint > 0) add(`hall:${waypoint - 1}`, "入口へ", -0.65, baseZ - 5.7, 0, 1);
    if (waypoint < 2) add(`hall:${waypoint + 1}`, "奥へ", 0.65, baseZ - 5.7, 0, -1);
  }
  return actions;
}

function playStepSound(context: AudioContext | null) {
  if (!context || context.state !== "running") return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 620;
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.08);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.085);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

export function CasinoFloorView({
  state,
  pending,
  sceneReady,
  sceneFailure,
  send,
  roomId,
  host,
  onInvite,
  onLeave,
  leaveError,
  inviteStatus,
  inviteUrl,
  returnFrom,
}: {
  state: RoomSnapshot;
  pending: boolean;
  sceneReady: boolean;
  sceneFailure: boolean;
  send(command: RoomCommand): boolean;
  roomId: string;
  host: boolean;
  onInvite(): void;
  onLeave(): void;
  leaveError: boolean;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  returnFrom?: CasinoGameId;
}) {
  const floor = state.floor;
  const hostElement = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const sceneRef = useRef<CasinoFloorScene | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const movingRef = useRef(false);
  const locationRef = useRef<FloorLocation>(HALL);
  const floorPhaseRef = useRef(floor?.phase);
  const returnFromRef = useRef(returnFrom);
  const actionHandlerRef = useRef<(actionId: string) => void>(() => {});
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [moving, setMoving] = useState(false);
  const [location, setLocation] = useState<FloorLocation>(HALL);
  const [signBounds, setSignBounds] = useState<FloorSignBounds>();
  const signBoundsRef = useRef<FloorSignBounds | undefined>(undefined);
  const [dialog, setDialog] = useState<"room" | null>(null);
  const [zoomReady, setZoomReady] = useState(false);
  const previousFloorPhase = useRef(floor?.phase);
  const currentGame = floor?.targetGameId
    ? CASINO_FLOOR_GAMES.find((game) => game.id === floor.targetGameId)
    : undefined;
  const pendingFloor = floor?.phase === "transitioning";
  const hoveredGame =
    location.type === "game"
      ? CASINO_FLOOR_GAMES.find((game) => game.id === location.gameId)
      : undefined;
  movingRef.current = moving;
  locationRef.current = location;
  floorPhaseRef.current = floor?.phase;
  returnFromRef.current = returnFrom;

  const updateSignBounds = useCallback(() => {
    const current = locationRef.current;
    const next =
      current.type === "game" ? sceneRef.current?.projectSign(current.gameId) : undefined;
    setSignBoundsRefAndState(next);
  }, []);

  function setSignBoundsRefAndState(next: FloorSignBounds | undefined) {
    const previous = signBoundsRef.current;
    if (
      previous === next ||
      (previous &&
        next &&
        Math.abs(previous.left - next.left) < 0.25 &&
        Math.abs(previous.top - next.top) < 0.25 &&
        Math.abs(previous.width - next.width) < 0.25 &&
        Math.abs(previous.height - next.height) < 0.25)
    )
      return;
    signBoundsRef.current = next;
    setSignBounds(next);
  }

  const focusLocation = useCallback(async (next: FloorLocation, fromInterior = false) => {
    const scene = sceneRef.current;
    if (!scene || movingRef.current) return;
    movingRef.current = true;
    setMoving(true);
    try {
      await scene.moveTo(next, 900, fromInterior);
      if (!scene) return;
      scene.setLocation(next);
      scene.setNavigationActions(navigationFor(next));
      setLocation(next);
      setSignBoundsRefAndState(next.type === "game" ? scene.projectSign(next.gameId) : undefined);
    } finally {
      movingRef.current = false;
      setMoving(false);
    }
  }, []);

  const performAction = useCallback(
    (id: string) => {
      if (movingRef.current || floorPhaseRef.current !== "floor") return;
      const activeLocation = locationRef.current;
      if (id.startsWith("game:")) {
        const game = CASINO_FLOOR_GAMES.find((item) => item.id === id.slice(5));
        if (game) {
          playStepSound(audioRef.current);
          void focusLocation({
            type: "game",
            gameId: game.id,
            fromWaypoint:
              activeLocation.type === "hall"
                ? activeLocation.waypoint
                : activeLocation.fromWaypoint,
          });
        }
      } else if (id.startsWith("hall:")) {
        const waypoint = Number(id.slice(5));
        if (waypoint >= 0 && waypoint <= 2) {
          playStepSound(audioRef.current);
          void focusLocation({ type: "hall", waypoint: waypoint as 0 | 1 | 2 });
        }
      }
    },
    [focusLocation],
  );
  actionHandlerRef.current = performAction;

  const createScene = useCallback(() => {
    const hostNode = hostElement.current;
    if (!hostNode) return;
    sceneRef.current?.dispose();
    hostNode.replaceChildren();
    setLoaded(false);
    setLoadError(false);
    setSignBounds(undefined);
    let scene: CasinoFloorScene;
    try {
      scene = new CasinoFloorScene(
        hostNode,
        (actionId) => actionHandlerRef.current(actionId),
        (value) => {
          movingRef.current = value;
          setMoving(value);
        },
        updateSignBounds,
      );
    } catch {
      setLoadError(true);
      return;
    }
    sceneRef.current = scene;
    void scene
      .load()
      .then(async () => {
        if (sceneRef.current !== scene) return;
        const initialReturnFrom = CASINO_FLOOR_GAMES.find(
          (game) => game.id === returnFromRef.current,
        );
        const start: FloorLocation = initialReturnFrom
          ? {
              type: "game",
              gameId: initialReturnFrom.id,
              fromWaypoint: initialReturnFrom.placement.order,
            }
          : HALL;
        scene.setLocation(start);
        scene.setNavigationActions([]);
        if (initialReturnFrom) await scene.moveTo(start, 1, true);
        const homeWaypoint = initialReturnFrom?.placement.order ?? 0;
        const hall: FloorLocation = { type: "hall", waypoint: homeWaypoint };
        await scene.moveTo(hall, initialReturnFrom ? 700 : 1);
        if (sceneRef.current !== scene) return;
        scene.setLocation(hall);
        scene.setNavigationActions(navigationFor(hall));
        setLocation(hall);
        setLoaded(true);
      })
      .catch(() => {
        if (sceneRef.current === scene) setLoadError(true);
      });
  }, [updateSignBounds]);

  useEffect(() => {
    createScene();
    return () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [createScene]);
  useEffect(
    () => () => {
      void audioRef.current?.close();
      audioRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!loaded || moving || floor?.phase !== "floor") return;
    if (location.type === "game")
      setSignBoundsRefAndState(sceneRef.current?.projectSign(location.gameId));
    else setSignBoundsRefAndState(undefined);
  }, [loaded, floor?.phase, location, moving]);

  useEffect(() => {
    const previous = previousFloorPhase.current;
    previousFloorPhase.current = floor?.phase;
    if (!loaded) return;
    if (floor?.phase === "floor" && (previous === "game" || floor.status === "failed")) {
      setZoomReady(false);
      const home: FloorLocation = {
        type: "hall",
        waypoint: CASINO_FLOOR_GAMES.find((game) => game.id === returnFrom)?.placement.order ?? 0,
      };
      void focusLocation(home);
      return;
    }
    if (floor?.phase !== "transitioning" || !floor.targetGameId) {
      setZoomReady(false);
      return;
    }
    const game = CASINO_FLOOR_GAMES.find((entry) => entry.id === floor.targetGameId);
    if (!game) return;
    let active = true;
    const destination: FloorLocation = {
      type: "game",
      gameId: game.id,
      fromWaypoint: game.placement.order,
    };
    void focusLocation(destination).then(() => {
      if (active) setZoomReady(true);
    });
    return () => {
      active = false;
    };
  }, [floor?.phase, floor?.transitionId, floor?.targetGameId, loaded, focusLocation, returnFrom]);

  useEffect(() => {
    if (floor?.phase !== "transitioning" || !zoomReady || (!sceneReady && !sceneFailure)) return;
    send({ type: sceneFailure ? "gameFailed" : "gameReady", transitionId: floor.transitionId });
    // `floor` 全体を依存にすると、状態が届くたびに送り直し、全員へ状態が配信され続ける。
    // 遷移の番号と段階が変わったときだけ送る。
  }, [floor?.phase, floor?.transitionId, zoomReady, sceneReady, sceneFailure, send]);
  useEffect(() => {
    if (floor?.phase === "transitioning" && loadError)
      send({ type: "gameFailed", transitionId: floor.transitionId });
  }, [floor?.phase, floor?.transitionId, loadError, send]);

  useEffect(() => {
    if (!dialog) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = document.querySelector<HTMLElement>('.casino-modal[aria-modal="true"]');
    const focusable = () => [
      ...(container?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), [href], input:not(:disabled)",
      ) ?? []),
    ];
    focusable()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDialog(null);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0],
        last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("keydown", keydown);
      previousFocus.current?.focus();
    };
  }, [dialog]);

  const unlockSound = () => {
    if (!audioRef.current) audioRef.current = new AudioContext();
    if (audioRef.current.state === "suspended") void audioRef.current.resume();
  };

  return (
    <div
      className="casino-floor-view"
      data-floor-location={
        location.type === "hall" ? `hall:${location.waypoint}` : `game:${location.gameId}`
      }
      onPointerDownCapture={unlockSound}
    >
      <div ref={hostElement} className="casino-floor-canvas" aria-label="カジノフロア3D視点" />
      {hoveredGame && signBounds && location.type === "game" && (
        <aside
          className="casino-floor-sign"
          style={{
            left: signBounds.left,
            top: signBounds.top,
            width: signBounds.width,
            height: signBounds.height,
          }}
        >
          <p className="casino-floor-sign-kicker">CASINO TABLE</p>
          <h1>{hoveredGame.name}</h1>
          <p>{hoveredGame.summary}</p>
          <div className="casino-floor-sign-meta">
            <span>{hoveredGame.playerCount}</span>
            <span>{hoveredGame.enterable ? "PLAYABLE" : "COMING SOON"}</span>
          </div>
          <p className="casino-floor-sign-rules">{hoveredGame.basicRules}</p>
          {hoveredGame.enterable && host && (
            <button
              type="button"
              disabled={pending || moving || floor?.phase !== "floor"}
              onClick={() => {
                unlockSound();
                playStepSound(audioRef.current);
                const transitionId = (floor?.transitionId ?? 0) + 1;
                send({ type: "enterGame", gameId: hoveredGame.id, transitionId });
              }}
            >
              ゲームに入る
            </button>
          )}
          {!host && hoveredGame.enterable && (
            <span className="casino-floor-sign-guest">ホストの入室を待っています</span>
          )}
          {floor?.phase === "floor" && (
            <button
              type="button"
              className="casino-floor-return"
              disabled={moving}
              onClick={() => {
                unlockSound();
                playStepSound(audioRef.current);
                void focusLocation({ type: "hall", waypoint: location.fromWaypoint });
              }}
            >
              通路に戻る
            </button>
          )}
        </aside>
      )}
      {loaded && !moving && floor?.phase === "floor" && location.type === "hall" && (
        <p className="casino-floor-hint">床の金色の矢印を選んでフロアを移動</p>
      )}
      <nav className="casino-floor-toolbar" aria-label="ルーム操作">
        <button type="button" onClick={() => setDialog("room")}>
          ルーム情報
        </button>
        <button type="button" onClick={onLeave}>
          退出
        </button>
      </nav>
      {leaveError && (
        <p role="alert" className="casino-floor-alert">
          再接続してから退出してください
        </p>
      )}
      {!loaded && (
        <div className="casino-floor-loading" role={loadError ? "alert" : "status"}>
          <strong>
            {loadError ? "フロアを読み込めませんでした" : "カジノフロアを準備しています"}
          </strong>
          {loadError ? (
            <button type="button" onClick={createScene}>
              再読み込み
            </button>
          ) : (
            <i />
          )}
        </div>
      )}
      {pendingFloor && (
        <div className="casino-floor-loading" role="status">
          <strong>{currentGame?.name ?? "ROULETTE"}</strong>
          <span>テーブルを準備しています</span>
          <i />
        </div>
      )}
      {floor?.status === "failed" && (
        <div className="casino-floor-loading" role="alert">
          <strong>{currentGame?.name ?? "ROULETTE"}</strong>
          <span>テーブルの読み込みに失敗しました</span>
          {host && floor.targetGameId && (
            <button
              type="button"
              onClick={() =>
                send({
                  type: "enterGame",
                  gameId: floor.targetGameId!,
                  transitionId: floor.transitionId + 1,
                })
              }
            >
              再試行
            </button>
          )}
          {!host && <span>ホストの再試行を待っています</span>}
        </div>
      )}
      {dialog === "room" && (
        <div
          className="casino-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <section
            className="casino-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="casino-modal-title"
          >
            <h2 id="casino-modal-title">ルーム情報</h2>
            <dl>
              <dt>ルームID</dt>
              <dd>{roomId}</dd>
              <dt>参加人数</dt>
              <dd>{state.players?.length ?? 0} / 6</dd>
              <dt>場所</dt>
              <dd>{hoveredGame?.name ?? "カジノフロア"}</dd>
            </dl>
            <ul>
              {state.players?.map((owner: ChipOwner) => (
                <li key={owner}>
                  <i style={{ background: CHIP_OWNERS[owner].color }} />
                  {CHIP_OWNERS[owner].name}
                  {owner === state.owner && "（自分）"}
                  {owner === state.owner && state.role === "host" && " · HOST"}
                </li>
              ))}
            </ul>
            <button type="button" onClick={onInvite}>
              招待リンクをコピー
            </button>
            {inviteStatus === "copied" && <p role="status">招待URLをコピーしました</p>}
            {inviteStatus === "manual" && (
              <input
                aria-label="招待URL"
                value={inviteUrl}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
            <button autoFocus type="button" onClick={() => setDialog(null)}>
              閉じる
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export function CasinoFloorDemo() {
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
          <IntegratedTableDemo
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
