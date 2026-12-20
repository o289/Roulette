import {
  TargetAssets,
  showTargetAssets,
} from "./presentation/target-race/target-race-presentation.tsx";
import { BluffPresentation } from "./presentation/bluff/bluff-presentation.tsx";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { addBetBatch, type PlacedBetChip } from "./state/board-bets.ts";
import {
  CHIP_OWNERS,
  CHIP_PLAYER_NUMBERS,
  type ChipDenomination,
  type ChipOwner,
} from "./state/chip-model.ts";
import { BOARD_BETS, type RouletteBet } from "./board/board-model.ts";
import { IntegratedTableScene, type TableFocus } from "./scene/integrated-scene.ts";
import { ResultReveal, unlockResultAudio } from "./presentation/result-reveal.tsx";
import { NoMoreBets, unlockBetCloseAudio } from "./presentation/no-more-bets.tsx";
import { ChipExchangeDialog } from "./presentation/chip-exchange-dialog.tsx";
import { chipValue } from "./state/chip-exchange.ts";
import { BetAmountControls } from "./presentation/bet-amount-controls.tsx";
import { EliminationOverlay, SpectatorPanel } from "./presentation/deathmatch/elimination.tsx";
import { MatchOutcome, type MatchPresentation } from "./presentation/deathmatch/match-results.tsx";
import { JewelCounter, JewelReveal } from "./presentation/jewel-race/jewel-presentation.tsx";
import {
  FinalRoundBanner,
  RankedLeaderboard,
} from "./presentation/standings/ranked-presentation.tsx";
import { MatchControls } from "./presentation/deathmatch/match-controls.tsx";
import { BetGuide } from "./presentation/bet-guide.tsx";
import { BetStackTooltip, type BetStackHover } from "./presentation/bet-stack-tooltip.tsx";
import type { SettlementStage } from "./scene/chip-settlement-scene.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
  updatePlayerRound,
} from "./state/player-chip-wallet.ts";

import { DEFAULT_ROULETTE_VARIANT, pocketLabel } from "../../shared/roulette.ts";
import { getGameMode, type GameSettings } from "../../shared/game-modes/settings.ts";
import {
  ROOM_ID,
  type RoomCommand,
  type RoomMessage,
  type RoomRound,
  type RoomSnapshot,
} from "../../shared/protocol.ts";
import { connectRoom, type EnteredRoom } from "../network/room-client.ts";

const ROUND_STATUS: Record<RoomRound["phase"], string> = {
  bluffPreparing: "回転を準備中",
  bluffRole: "役職通知",
  bluffDiscussion: "推理フェーズ",
  bluffVoting: "投票受付中",
  bluffVotes: "投票結果",
  bluffIdentity: "正体発表",
  open: "BET受付中",
  closed: "BET締切",
  spinning: "回転中",
  result: "結果発表",
  settling: "精算中",
  elimination: "脱落発表",
  presentation: "順位発表",
  retry: "回転をやり直せます",
  finished: "ゲーム終了",
};
const EMPTY_BETS: readonly PlacedBetChip[] = [];
const EMPTY_SELECTION: readonly ChipDenomination[] = [];
const BET_TAP_SLOP_PX = 8;
type BetTap = { x: number; y: number; betId: string };
type BetPointer = {
  id: number;
  owner: ChipOwner;
  target: HTMLElement;
  denominations: readonly ChipDenomination[];
  tap?: BetTap;
};

function movedBeyondTap(tap: BetTap, event: PointerEvent) {
  return Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > BET_TAP_SLOP_PX;
}

type BetPhase = "open" | "focusing" | "presenting" | "closed";
const SETTLEMENT_STATUS: Record<SettlementStage, string> = {
  "place-dolly": "ドリー設置中",
  collect: "コイン回収中",
  "pay-outside": "OUTSIDE BET 配当中",
  "pay-inside": "INSIDE BET 配当中",
  "remove-dolly": "ドリー撤去中",
  return: "コイン返却中",
  tidy: "ディーラー在庫整理中",
};

export type WaitingTableProps = {
  state: RoomSnapshot;
  pending: boolean;
  sceneReady: boolean;
  sceneFailure: boolean;
  start(): boolean;
  saveSettings(settings: GameSettings): Promise<boolean>;
  send(command: RoomCommand): boolean;
};

export function IntegratedTableDemo({
  backgroundDebug = false,
  online = false,
  entry,
  renderWaiting,
  onLeave,
  outcomePreview,
  debugPreviews,
  onSceneReady,
  onSceneFailure,
}: {
  backgroundDebug?: boolean;
  debugPreviews?: ReactNode;
  onSceneReady?: () => void;
  onSceneFailure?: () => void;
  online?: boolean;
  entry?: EnteredRoom;
  onLeave?: () => void;
  outcomePreview?: MatchPresentation;
  renderWaiting?: (props: WaitingTableProps) => ReactNode;
} = {}) {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<IntegratedTableScene | null>(null);
  const pointer = useRef<BetPointer | null>(null);
  const showVictory = useCallback(
    (elapsed: number) => scene.current?.showVictoryCoins(elapsed),
    [],
  );
  const [dragging, setDragging] = useState(false);
  const [chipHover, setChipHover] = useState<BetStackHover | null>(null);
  const cancelBetPointer = useCallback(() => {
    const active = pointer.current;
    if (!active) return;
    pointer.current = null;
    if (active.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
    setDragging(false);
    scene.current?.cancelBoardDrag();
  }, []);
  const revealActive = useRef(false);
  const settlementActive = useRef(false);
  const [settling, setSettling] = useState(false);
  const [settlementStatus, setSettlementStatus] = useState("");
  const [settlementError, setSettlementError] = useState("");
  const phase = useRef<BetPhase>("open");
  const spinAfterClose = useRef(false);
  const betCloseAudio = useRef<AudioContext | null>(null);
  const [betPhase, setBetPhase] = useState<BetPhase>("open");
  const [guideOpen, setGuideOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const closeExchange = useCallback(() => setExchangeOpen(false), []);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const open = betPhase === "open";
  const closing = betPhase === "focusing" || betPhase === "presenting";
  const changeBetPhase = useCallback(
    (next: BetPhase) => {
      phase.current = next;
      if (next !== "open") closeGuide();
      setBetPhase(next);
    },
    [closeGuide],
  );
  const [round, updateRound] = useReducer(updatePlayerRound, undefined, createPlayerRound);
  const [room, setRoom] = useState<RoomSnapshot>();
  const variant = room?.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT;
  const awaitingRoom = Boolean(entry && !room);
  const lastWheelFrame = useRef<RoomSnapshot["wheel"]>(null);
  const [roomStatus, setRoomStatus] = useState("接続中");
  const [roomPending, setRoomPending] = useState(false);
  const settingsRequest = useRef<((saved: boolean) => void) | null>(null);
  const resolveSettings = useCallback((saved: boolean) => {
    settingsRequest.current?.(saved);
    settingsRequest.current = null;
  }, []);
  const roomConnection = useRef<ReturnType<typeof connectRoom> | null>(null);
  const readyFloorTransition = useRef<number | undefined>(undefined);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailure, setSceneFailure] = useState(false);
  const [sceneRetry, setSceneRetry] = useState(0);
  const sceneRetryCount = useRef(0);
  const returnToWaitingPending = useRef(false);
  const bets = online ? (room?.bets ?? EMPTY_BETS) : round.bets;
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const settlementPlan = room?.settlement;
  const settlementNumber = room?.round.phase === "settling" ? room.round.number : undefined;
  const presentedSettlement = useRef<number | undefined>(undefined);
  const [revealedRound, setRevealedRound] = useState<number>();
  const onlineResult = room?.round.phase === "result" ? room.round.number : null;
  const showOnlineResult = onlineResult !== null && revealedRound !== roomRoundId;
  const sendRoomCommand = useCallback(
    (command: RoomCommand) => {
      if (roomRoundId === undefined || !roomConnection.current?.send(command, roomRoundId))
        return false;
      setRoomStatus("");
      setRoomPending(true);
      return true;
    },
    [roomRoundId],
  );
  useEffect(() => {
    const floor = room?.floor;
    if (floor?.phase === "transitioning" && readyFloorTransition.current !== floor.transitionId) {
      readyFloorTransition.current = undefined;
      sceneRetryCount.current = 0;
      if (sceneFailure) setSceneRetry((retry) => retry + 1);
      setSceneFailure(false);
    }
  }, [room?.floor, sceneFailure]);
  const saveSettings = useCallback(
    (settings: GameSettings) => {
      if (!sendRoomCommand({ type: "updateSettings", settings })) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        settingsRequest.current = resolve;
      });
    },
    [sendRoomCommand],
  );
  const waiting = room?.room?.phase === "waiting" || awaitingRoom;
  const splenderRoomActive =
    online &&
    room?.floor?.targetGameId === "splender-roulette" &&
    (room.floor.phase === "transitioning" || room.floor.phase === "game");
  const floorIdle = online && (room?.floor?.phase === "floor" || splenderRoomActive);
  useEffect(() => {
    if (!online) return;
    if (import.meta.env.PROD && !import.meta.env.VITE_ROOM_WS_URL) {
      setRoomStatus("共有卓の接続先が設定されていません");
      return;
    }
    const receive = (message: RoomMessage) => {
      if (
        message.type === "roomClosed" ||
        message.type === "left" ||
        (entry && message.type === "error" && message.code === "not_found")
      ) {
        onLeave?.();
        return;
      }
      if (message.type === "wheel") {
        lastWheelFrame.current = message.frame;
        scene.current?.wheel.receiveRoomFrame(message.frame, message.frame.elapsed === 0);
        if (message.frame.finished) {
          setRoom((current) =>
            current?.round.id === message.roundId ? { ...current, wheel: message.frame } : current,
          );
        }
        return;
      }
      if (message.type === "error") {
        returnToWaitingPending.current = false;
        resolveSettings(false);
        setRoomPending(false);
        setRoomStatus(message.code === "full" ? "満席です" : "操作を反映できませんでした");
        return;
      }
      lastWheelFrame.current = message.state.wheel;
      if (message.state.wheel) scene.current?.wheel.receiveRoomFrame(message.state.wheel, true);
      setRoom((current) =>
        current && current.round.id > message.state.round.id ? current : message.state,
      );
      const matchPlayer = message.state.deathmatch?.players[message.state.owner];
      const practiceConfirmed = message.state.practice?.confirmed.includes(message.state.owner);
      if (
        message.state.round.phase === "open" &&
        message.state.room?.phase !== "waiting" &&
        !practiceConfirmed &&
        !matchPlayer?.confirmed &&
        !matchPlayer?.eliminated
      ) {
        presentedSettlement.current = undefined;
        setRevealedRound(undefined);
        setSettlementError("");
      } else {
        cancelBetPointer();
        closeGuide();
      }
      if (
        message.type === "joined" ||
        message.accepted === "place" ||
        message.accepted === "startGame" ||
        message.accepted === "rematch" ||
        message.state.room?.phase === "waiting" ||
        practiceConfirmed ||
        matchPlayer?.confirmed ||
        matchPlayer?.eliminated ||
        message.state.round.phase !== "open"
      ) {
        updateRound({ type: "clear", owner: message.state.owner });
      }
      if (message.type === "state" && message.accepted === "updateSettings") resolveSettings(true);
      if (message.type === "state" && message.accepted === "returnToWaiting")
        returnToWaitingPending.current = false;
      if (message.type === "joined" || message.accepted) {
        setRoomPending(false);
        setRoomStatus("");
      }
    };
    const disconnect = () => {
      returnToWaitingPending.current = false;
      resolveSettings(false);
      scene.current?.wheel.pauseRoomPlayback();
      setRoom((current) => (current?.round.phase === "finished" ? current : undefined));
      setRoomPending(false);
      setRoomStatus("再接続中");
      cancelBetPointer();
    };
    if (entry) {
      roomConnection.current = entry.connection;
      const unsubscribe = entry.subscribe(receive, disconnect);
      return () => {
        roomConnection.current = null;
        resolveSettings(false);
        unsubscribe();
      };
    }
    const connection = connectRoom(receive, disconnect);
    roomConnection.current = connection;
    return () => {
      roomConnection.current = null;
      connection.close();
    };
  }, [online, entry, cancelBetPointer, closeGuide, resolveSettings, onLeave]);
  const practice = room?.practice;
  const practicing = Boolean(practice);
  const practiceConfirmed = Boolean(room && practice?.confirmed.includes(room.owner));
  const match = room?.deathmatch;
  const matchPlayer = room && match?.players[room.owner];
  const elimination = match?.elimination;
  const ranked = match?.competition;
  const presentation = ranked?.presentation;
  const startingRanked = Boolean(
    ranked &&
    match?.roundNumber === 1 &&
    roomPhase === (room?.room?.settings.mode === "bluff" ? "bluffPreparing" : "open") &&
    !room?.wheel,
  );
  const bluffView = room?.bluff;
  const bluffOverlay = Boolean(bluffView && bluffView.stage !== "betting");
  const jewels = ranked?.jewels;
  const showJewel = showOnlineResult && jewels?.reveal?.roundId === roomRoundId;
  const showJewelCounter =
    jewels &&
    (roomPhase === "open" ||
      roomPhase === "spinning" ||
      showJewel ||
      presentation?.kind === "standings");
  const outcome =
    outcomePreview ??
    (room && match?.result && roomPhase === "finished"
      ? {
          match,
          modeName: room.room && getGameMode(room.room.settings.mode).name,
          owner: room.owner,
          statistics: room.statistics,
          audio: betCloseAudio.current,
          onReturnToWaiting: () => {
            if (roomPending || returnToWaitingPending.current) return;
            returnToWaitingPending.current = true;
            if (
              !sendRoomCommand({
                type: "returnToFloor",
                transitionId: room.floor?.transitionId ?? 0,
              })
            ) {
              returnToWaitingPending.current = false;
              setRoomStatus("再接続してから待機画面へ戻ってください");
            }
          },
          returnStatus: roomStatus,
          returnPending: roomPending,
          onRematch:
            ranked && room.role === "host" ? () => sendRoomCommand({ type: "rematch" }) : undefined,
          rematchDisabled:
            roomPending ||
            (room.players?.length ?? 0) < (room.room?.settings.mode === "bluff" ? 3 : 2),
        }
      : undefined);
  const betInputReady =
    !online ||
    (roomPhase === "open" &&
      !roomPending &&
      room?.room?.phase !== "waiting" &&
      !practiceConfirmed &&
      !matchPlayer?.confirmed &&
      !matchPlayer?.eliminated);
  const [focus, setFocus] = useState<TableFocus>("table");
  const selectedFocus = useRef<TableFocus>("table");
  const betControlsBlockedByCamera = useRef(false);
  const [hideBetControls, setHideBetControls] = useState(false);
  const chooseFocus = useCallback(
    (next: TableFocus, onComplete?: () => void) => {
      setChipHover(null);
      setFocus(next);
      const current = scene.current;
      if (next === "wheel") {
        betControlsBlockedByCamera.current = true;
        setHideBetControls(true);
        closeGuide();
        cancelBetPointer();
      }
      const finish =
        next !== "wheel" && betControlsBlockedByCamera.current
          ? () => {
              betControlsBlockedByCamera.current = false;
              setHideBetControls(false);
              onComplete?.();
            }
          : onComplete;
      if (current) current.setCameraFocus(next, finish);
      else finish?.();
    },
    [cancelBetPointer, closeGuide],
  );
  const selectFocus = (next: TableFocus) => {
    selectedFocus.current = next;
    chooseFocus(next);
  };
  const hoveredBetId = chipHover?.bet.id;
  const hoveredChips = useMemo(
    () => (hoveredBetId ? bets.filter((chip) => chip.betId === hoveredBetId) : []),
    [bets, hoveredBetId],
  );
  const [localOwner, setOwner] = useState<ChipOwner>("red"),
    [hover, setHover] = useState<RouletteBet | null>(null),
    [debugOverlay, setDebugOverlay] = useState(false);
  const owner = room?.owner ?? localOwner;
  const { selected: selection } = round.wallets[owner];
  const held = online ? (room?.held ?? EMPTY_CHIP_COUNTS) : round.wallets[owner].held;
  const [status, setStatus] = useState("読込中"),
    [result, setResult] = useState<number | null>(null),
    [metrics, setMetrics] = useState({
      cssWidth: 0,
      cssHeight: 0,
      pixelWidth: 0,
      pixelHeight: 0,
      dpr: 0,
      calls: 0,
      triangles: 0,
      fps: 0,
    });
  const [reveal, setReveal] = useState<number | null>(null),
    lastResult = useRef<number | null>(null);
  const [environmentVisible, setEnvironmentVisible] = useState(true),
    [vipVisible, setVipVisible] = useState(true),
    [farVisible, setFarVisible] = useState(true);
  const [backgroundLights, setBackgroundLights] = useState(true),
    [backgroundBrightness, setBackgroundBrightness] = useState(1),
    [tableBrightness, setTableBrightness] = useState(1);
  const [fogEnabled, setFogEnabled] = useState(false),
    [fogStrength, setFogStrength] = useState(0.04),
    [wireframe, setWireframe] = useState(false);
  const debug = import.meta.env.DEV && !online;
  const showMetrics = debug || backgroundDebug;
  const exchangeAvailable =
    open &&
    !hideBetControls &&
    reveal === null &&
    !settling &&
    (debug ||
      (roomPhase === "open" &&
        Boolean(matchPlayer && !matchPlayer.confirmed && !matchPlayer.eliminated)));
  const exchangeDeadline = room?.deathmatch?.endsAt ?? undefined;
  useEffect(() => {
    if (!exchangeOpen) return;
    if (!exchangeAvailable) {
      closeExchange();
      return;
    }
    if (exchangeDeadline === undefined) return;
    const timer = window.setTimeout(closeExchange, Math.max(0, exchangeDeadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [exchangeOpen, exchangeAvailable, exchangeDeadline, closeExchange]);
  useEffect(() => {
    if (!host.current || awaitingRoom || floorIdle) return;
    let stale = false;
    setSceneReady(false);
    setSceneFailure(false);
    const instance = new IntegratedTableScene(
      host.current,
      (snapshot) => {
        if (online) return;
        setStatus(snapshot.state);
        setResult(snapshot.result);
        if (
          snapshot.state === "結果" &&
          snapshot.result !== null &&
          lastResult.current !== snapshot.result
        ) {
          lastResult.current = snapshot.result;
          revealActive.current = true;
          cancelBetPointer();
          setReveal(snapshot.result);
          chooseFocus("result");
        }
        if (snapshot.result === null) lastResult.current = null;
      },
      setHover,
      online,
      variant,
    );
    scene.current = instance;
    void instance.ready
      .then(() => {
        if (!stale && scene.current === instance) {
          setSceneReady(true);
          onSceneReady?.();
        }
      })
      .catch(() => {
        if (!stale && scene.current === instance) {
          if (sceneRetryCount.current < 1) {
            sceneRetryCount.current++;
            setSceneRetry((retry) => retry + 1);
          } else {
            instance.dispose();
            scene.current = null;
            setSceneFailure(true);
            onSceneFailure?.();
          }
        }
      });
    if (lastWheelFrame.current) instance.wheel.receiveRoomFrame(lastWheelFrame.current, true);
    const resize = () => {
      if (showMetrics) setMetrics(instance.getMetrics());
    };
    window.addEventListener("resize", resize);
    const timer = showMetrics ? window.setInterval(resize, 500) : 0;
    return () => {
      stale = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("resize", resize);
      if (scene.current === instance) {
        instance.dispose();
        scene.current = null;
      }
      void betCloseAudio.current?.close().catch(() => {});
      betCloseAudio.current = null;
    };
  }, [
    awaitingRoom,
    floorIdle,
    variant,
    online,
    showMetrics,
    cancelBetPointer,
    chooseFocus,
    sceneRetry,
    onSceneReady,
    onSceneFailure,
  ]);
  useEffect(() => {
    if (roomPhase === "spinning") chooseFocus("wheel");
    else if (roomPhase === "result") chooseFocus("result");
    else if (roomPhase === "retry") chooseFocus("table");
    else if (roomPhase === "open" && roomRoundId !== undefined && roomRoundId > 1) {
      chooseFocus(waiting ? "table" : selectedFocus.current);
    }
  }, [roomPhase, roomRoundId, waiting, chooseFocus, variant]);
  const roomLifecycle = room?.room?.phase;
  useEffect(() => {
    if (roomLifecycle !== "waiting") return;
    scene.current?.reset();
    void betCloseAudio.current?.close().catch(() => {});
    betCloseAudio.current = null;
  }, [roomLifecycle, variant]);
  useEffect(() => {
    scene.current?.setBackgroundVisible(environmentVisible);
  }, [environmentVisible]);
  useEffect(() => {
    scene.current?.setVipVisible(vipVisible);
  }, [vipVisible]);
  useEffect(() => {
    scene.current?.setCasinoFloorVisible(farVisible);
  }, [farVisible]);
  useEffect(() => {
    scene.current?.setBackgroundLighting(backgroundLights, backgroundBrightness);
  }, [backgroundLights, backgroundBrightness]);
  useEffect(() => {
    scene.current?.setTableLighting(tableBrightness);
  }, [tableBrightness]);
  useEffect(() => {
    scene.current?.setBackgroundFog(fogEnabled, fogStrength);
  }, [fogEnabled, fogStrength]);
  useEffect(() => {
    scene.current?.setBackgroundWireframe(wireframe);
  }, [wireframe]);
  useEffect(() => {
    if (roomPhase === "open") scene.current?.clearBetHighlight();
  }, [roomPhase, roomRoundId]);
  useEffect(() => {
    if (startingRanked) scene.current?.reset();
  }, [startingRanked, roomRoundId, variant]);
  const playingRoomSettlement = online && settling;
  const npcRoster = room?.deathmatch?.npcs;
  useEffect(() => {
    if (
      !playingRoomSettlement &&
      !(roomPhase === "settling" && presentedSettlement.current === roomRoundId)
    ) {
      const animateNpc =
        npcRoster && roomRoundId !== undefined && (roomPhase === "open" || roomPhase === "closed");
      scene.current?.setBets(bets, animateNpc ? { id: roomRoundId, roster: npcRoster } : undefined);
    }
    scene.current?.setBetAvailability(owner, bets);
  }, [bets, npcRoster, owner, playingRoomSettlement, roomPhase, roomRoundId, variant]);
  useEffect(() => {
    const visible =
      open &&
      !practiceConfirmed &&
      !matchPlayer?.confirmed &&
      !matchPlayer?.eliminated &&
      (!online || (roomPhase === "open" && !waiting));
    scene.current?.showSelectedChips(
      owner,
      visible ? selection : EMPTY_SELECTION,
      betCloseAudio.current,
    );
  }, [
    owner,
    selection,
    open,
    practiceConfirmed,
    matchPlayer?.confirmed,
    matchPlayer?.eliminated,
    online,
    roomPhase,
    waiting,
    variant,
  ]);
  const playRoomSettlement = useEffectEvent(() => {
    const current = scene.current;
    if (
      roomPhase !== "settling" ||
      roomRoundId === undefined ||
      settlementNumber === undefined ||
      !settlementPlan ||
      !current
    )
      return;
    const connection = roomConnection.current;
    if (document.hidden || presentedSettlement.current === roomRoundId) {
      connection?.completeSettlement(roomRoundId);
      return;
    }

    presentedSettlement.current = roomRoundId;
    const controller = new AbortController();
    const { signal } = controller;
    setSettling(true);
    setSettlementStatus("精算準備中");
    chooseFocus("board", () => {
      if (signal.aborted) return;
      void current
        .playSettlement(
          bets,
          settlementPlan,
          settlementNumber,
          betCloseAudio.current,
          (stage) => {
            setSettlementStatus(SETTLEMENT_STATUS[stage]);
          },
          practicing,
          signal,
        )
        .catch((error: unknown) => {
          if (signal.aborted) return;
          console.error("Roulette settlement playback failed", error);
          setSettlementError("コイン演出を再生できませんでした");
        })
        .finally(() => {
          if (signal.aborted) return;
          setSettling(false);
          setSettlementStatus("");
          connection?.completeSettlement(roomRoundId);
        });
    });
    const stopWhenHidden = () => {
      if (!document.hidden) return;
      controller.abort();
      setSettling(false);
      setSettlementStatus("");
      connection?.completeSettlement(roomRoundId);
    };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      controller.abort();
      setSettling(false);
      setSettlementStatus("");
    };
  });
  const hasSettlementPlan = settlementPlan !== null && settlementPlan !== undefined;
  useEffect(
    () => playRoomSettlement(),
    [roomPhase, roomRoundId, hasSettlementPlan, settlementNumber, practicing, variant],
  );
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const active = pointer.current;
      if (!active || active.id !== event.pointerId) return;
      if (
        !betInputReady ||
        revealActive.current ||
        phase.current !== "open" ||
        (active.tap && movedBeyondTap(active.tap, event))
      ) {
        cancelBetPointer();
        return;
      }
      if (active.tap) return;
      scene.current?.previewBoardAt(
        event.clientX,
        event.clientY,
        isUiAt(event.clientX, event.clientY),
      );
    };
    const up = (event: PointerEvent) => {
      const active = pointer.current;
      if (!active || active.id !== event.pointerId) return;
      if (
        !betInputReady ||
        revealActive.current ||
        phase.current !== "open" ||
        (active.tap && movedBeyondTap(active.tap, event))
      ) {
        cancelBetPointer();
        return;
      }
      pointer.current = null;
      setDragging(false);
      const { clientX, clientY } = event;
      const onUi = isUiAt(clientX, clientY);
      const bet = active.tap
        ? onUi
          ? null
          : scene.current?.tapBoardAt(clientX, clientY, active.tap.betId)
        : scene.current?.dropBoardAt(clientX, clientY, !onUi);
      if (!bet) return;
      if (online) {
        sendRoomCommand({ type: "place", betId: bet.id, values: active.denominations });
        return;
      }
      const batchId = `table-bet-${crypto.randomUUID()}`;
      updateRound({
        type: "place",
        owner: active.owner,
        betId: bet.id,
        batchId,
        values: active.denominations,
        variant,
      });
    };
    const cancel = (event: PointerEvent) => {
      if (pointer.current?.id === event.pointerId) cancelBetPointer();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelBetPointer();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("lostpointercapture", cancel, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("lostpointercapture", cancel, true);
      window.removeEventListener("keydown", key);
    };
  }, [cancelBetPointer, online, sendRoomCommand, betInputReady]);
  const closeBets = (startSpin: boolean) => {
    const current = scene.current;
    if (settlementActive.current || phase.current !== "open" || !current?.snapshot.current) return;
    setSettlementError("");
    changeBetPhase("focusing");
    updateRound({ type: "clearSelections" });
    setChipHover(null);
    cancelBetPointer();
    spinAfterClose.current = startSpin;
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    if (startSpin) {
      current.prepareSpinAudio();
      unlockResultAudio();
    }
    chooseFocus("board", () => {
      if (phase.current === "focusing") changeBetPhase("presenting");
    });
  };
  const handleBetClosePresentationComplete = useCallback(() => {
    if (phase.current !== "presenting") return;
    changeBetPhase("closed");
    chooseFocus("wheel");
    if (spinAfterClose.current) {
      spinAfterClose.current = false;
      scene.current?.spin();
    }
  }, [changeBetPhase, chooseFocus]);
  const spin = () => {
    if (settlementActive.current) return;
    if (phase.current === "open") closeBets(true);
    else if (phase.current === "closed") {
      unlockResultAudio();
      chooseFocus("wheel");
      scene.current?.spin();
    }
  };
  const resetRound = () => {
    if (settlementActive.current || phase.current === "focusing" || phase.current === "presenting")
      return;
    scene.current?.reset();
    setSettlementError("");
    changeBetPhase("open");
  };
  const startSettlement = (number: number, chips: readonly PlacedBetChip[], demo = false) => {
    const current = scene.current;
    if (!current || settlementActive.current) return;
    settlementActive.current = true;
    revealActive.current = true;
    setReveal(null);
    setSettling(true);
    setSettlementStatus(demo ? "配当演出デモ" : "配当準備中");
    setSettlementError("");
    setChipHover(null);
    cancelBetPointer();
    if (demo) current.setBets(chips);
    chooseFocus("board", () => {
      void current
        .settleChips(
          chips,
          number,
          betCloseAudio.current,
          (stage: SettlementStage) => {
            setSettlementStatus(SETTLEMENT_STATUS[stage]);
          },
          demo,
        )
        .then((plan) => {
          if (!plan || scene.current !== current) return;
          if (!demo) updateRound({ type: "settle", bets: chips, winning: plan.winning });
          changeBetPhase("open");
        })
        .catch((error: unknown) => {
          if (scene.current !== current) return;
          console.error("Roulette settlement failed", error);
          current.setBets(demo ? [] : chips);
          setSettlementError("コイン処理を完了できませんでした");
        })
        .finally(() => {
          if (scene.current !== current) return;
          settlementActive.current = false;
          revealActive.current = false;
          setSettling(false);
          setSettlementStatus("");
          chooseFocus(selectedFocus.current);
        });
    });
  };
  const previewSettlement = (withChips = true) => {
    if (bets.length || !open || status !== "静かな卓" || pointer.current || selection.length)
      return;
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    const sample = addBetBatch(
      addBetBatch(
        addBetBatch(
          [],
          { playerId: "red", betId: "straight:15", batchId: "demo-red", denominations: [100] },
          true,
        ),
        { playerId: "blue", betId: "straight:15", batchId: "demo-blue", denominations: [10, 1] },
        true,
      ),
      { playerId: "green", betId: "straight:12", batchId: "demo-green", denominations: [10, 100] },
      true,
    );
    const outside = BOARD_BETS.find((bet) => bet.label === "BLACK" && bet.type === "outside");
    const mixed = outside
      ? addBetBatch(
          sample,
          {
            playerId: "red",
            betId: outside.id,
            batchId: "demo-outside",
            denominations: [100],
          },
          true,
        )
      : sample;
    startSettlement(15, withChips ? mixed : EMPTY_BETS, true);
  };
  const startBetPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      !betInputReady ||
      guideOpen ||
      exchangeOpen ||
      betControlsBlockedByCamera.current ||
      revealActive.current ||
      phase.current !== "open" ||
      !event.isPrimary ||
      event.button !== 0 ||
      pointer.current ||
      !selection.length
    )
      return;
    const current = scene.current;
    if (!current) return;
    const { clientX, clientY } = event;
    const fromSelection = current.beginSelectedChipDrag(clientX, clientY, owner);
    const bet = fromSelection ? null : current.pickBoardBet(clientX, clientY);
    if (!fromSelection && !bet) return;

    setChipHover(null);
    event.preventDefault();
    const target = event.currentTarget;
    pointer.current = {
      id: event.pointerId,
      owner,
      target,
      denominations: selection,
      tap: bet ? { x: clientX, y: clientY, betId: bet.id } : undefined,
    };
    target.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const undo = () => {
    if (phase.current !== "open" || revealActive.current || pointer.current) return;
    if (!betInputReady) return;
    if (online && !selection.length) sendRoomCommand({ type: "undo" });
    else updateRound({ type: "undo", owner });
  };
  const hoverChipStack = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || pointer.current || revealActive.current || closing) return;
    const { clientX, clientY } = event;
    const bet = !isUiAt(clientX, clientY) && scene.current?.pickBetStack(clientX, clientY);
    setChipHover(bet ? { bet, x: clientX, y: clientY } : null);
  };
  const endPracticeButton = practice && room?.role === "host" && (
    <button type="button" onClick={() => roomConnection.current?.endPractice()}>
      練習を終了
    </button>
  );
  const showCameraControls = debugPreviews !== undefined;
  const unlockGameAudio = () => {
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    scene.current?.prepareSpinAudio();
    unlockResultAudio();
  };
  const splenderRoomView =
    splenderRoomActive && room && waiting
      ? renderWaiting?.({
          state: room,
          pending: roomPending,
          sceneReady,
          sceneFailure,
          start: () => sendRoomCommand({ type: "startGame" }),
          saveSettings,
          send: sendRoomCommand,
        })
      : null;
  if (splenderRoomActive) return <main className="integrated-demo">{splenderRoomView}</main>;

  return (
    <main className="integrated-demo" onPointerDown={room?.room ? unlockGameAudio : undefined}>
      <div
        className="integrated-game-layer"
        style={bluffOverlay ? { visibility: "hidden" } : undefined}
        inert={
          bluffOverlay ||
          Boolean(outcome) ||
          reveal !== null ||
          showOnlineResult ||
          roomPhase === "closed" ||
          roomPhase === "settling" ||
          roomPhase === "elimination" ||
          roomPhase === "presentation" ||
          closing ||
          settling
        }
      >
        <div
          className="integrated-scene"
          ref={host}
          aria-label="ルーレットテーブル統合3Dシーン"
          onPointerDown={startBetPointer}
          onPointerMove={hoverChipStack}
          onPointerLeave={() => setChipHover(null)}
        />
        <div className="integrated-shade" />
        {!outcome && (
          <nav className="integrated-focus" aria-label="表示操作">
            {showCameraControls &&
              !waiting &&
              (
                [
                  ["table", "卓全体"],
                  ["wheel", "ルーレット"],
                  ["board", "ベット盤"],
                  ["result", "結果"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={focus === key ? "active" : ""}
                  onClick={() => selectFocus(key)}
                >
                  {label}
                </button>
              ))}
            <button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button>
          </nav>
        )}
        {!outcome &&
          !hideBetControls &&
          !waiting &&
          !matchPlayer?.eliminated &&
          roomPhase !== "finished" && (
            <section className="integrated-controls">
              {hover && (
                <div className="integrated-bet">
                  <b>{hover.label}</b>
                  <span>
                    {hover.numbers.length} numbers · {hover.multiplier}:1
                  </span>
                </div>
              )}
              <BetAmountControls
                owner={owner}
                held={held}
                unlimited={practicing}
                selection={selection}
                locked={!open || !betInputReady}
                dragging={dragging}
                canUndo={selection.length > 0 || bets.some((chip) => chip.owner === owner)}
                onAdd={(value) => {
                  if (
                    !betInputReady ||
                    phase.current !== "open" ||
                    revealActive.current ||
                    pointer.current
                  )
                    return;
                  betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
                  if (online) scene.current?.prepareSpinAudio();
                  updateRound({ type: "select", owner, value, held, unlimited: practicing });
                }}
                onUndo={undo}
                onClear={() => updateRound({ type: "clear", owner })}
                onExchange={
                  exchangeAvailable
                    ? () => {
                        if (!betInputReady || dragging) return;
                        setRoomStatus("");
                        setExchangeOpen(true);
                      }
                    : undefined
                }
                onGuide={() => {
                  if (
                    phase.current === "open" &&
                    !pointer.current &&
                    !revealActive.current &&
                    !betControlsBlockedByCamera.current
                  ) {
                    setChipHover(null);
                    setGuideOpen(true);
                  }
                }}
                debugControls={
                  debug && (
                    <div className="integrated-debug-controls">
                      <div className="integrated-colors">
                        <i
                          style={
                            { "--chip-color": CHIP_OWNERS[owner].color } as React.CSSProperties
                          }
                        />
                        <select
                          aria-label="プレイヤーのチップ色"
                          value={owner}
                          disabled={!open || dragging}
                          onChange={(event) => {
                            closeExchange();
                            setOwner(event.target.value as ChipOwner);
                          }}
                        >
                          {(Object.keys(CHIP_OWNERS) as ChipOwner[]).map((key) => (
                            <option key={key} value={key}>
                              Player {CHIP_PLAYER_NUMBERS[key]} · {CHIP_OWNERS[key].name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="integrated-actions">
                        <button
                          onClick={() => closeBets(false)}
                          className={open ? "" : "locked"}
                          disabled={!open}
                        >
                          {open ? "受付中" : "受付停止"}
                        </button>
                        <button onClick={spin} disabled={closing || status === "回転中"}>
                          回転
                        </button>
                        <button onClick={resetRound} disabled={closing}>
                          リセット
                        </button>
                      </div>
                    </div>
                  )
                }
              />
              {online && (!room?.room || (roomPhase === "retry" && room.role === "host")) && (
                <div className="integrated-actions">
                  <button
                    type="button"
                    disabled={
                      roomPending || dragging || (roomPhase !== "open" && roomPhase !== "retry")
                    }
                    onClick={() => {
                      unlockGameAudio();
                      sendRoomCommand({ type: "start" });
                    }}
                  >
                    {roomPhase === "retry" ? "もう一度回す" : "ルーレットを回す"}
                  </button>
                </div>
              )}
            </section>
          )}
        {!hideBetControls && matchPlayer?.eliminated && match && !match.result && (
          <SpectatorPanel
            match={match}
            onLeave={
              match.npcs &&
              Object.entries(match.players).every(
                ([seat, player]) => match.npcs?.[seat as ChipOwner] || player.eliminated,
              )
                ? () => {
                    if (!roomConnection.current?.leave())
                      setRoomStatus("再接続してから退出してください");
                  }
                : undefined
            }
          />
        )}
        {debug && !outcome && (
          <aside className="dev-panel integrated-debug">
            <div className="dev-title">
              <span className="dev-dot" /> INTEGRATED LAB · DEV
            </div>
            <div className="dev-readout">
              <span>CSS / px / DPR</span>
              <b>
                {metrics.cssWidth}×{metrics.cssHeight} / {metrics.pixelWidth}×{metrics.pixelHeight}{" "}
                / {Number(metrics.dpr.toFixed(2))}
              </b>
            </div>
            <div className="dev-readout">
              <span>draw calls / triangles / FPS</span>
              <b>
                {metrics.calls} / {metrics.triangles} / {metrics.fps}
              </b>
            </div>
            <div className="dev-readout">
              <span>committed chips</span>
              <b>{bets.length}</b>
            </div>
            <div className="dev-readout">
              <span>wheel / result</span>
              <b>
                {status} / {result ?? "—"}
              </b>
            </div>
            <label className="dev-readout">
              <span>bet overlay</span>
              <input
                type="checkbox"
                checked={debugOverlay}
                onChange={(e) => {
                  setDebugOverlay(e.target.checked);
                  scene.current?.setBoardDebug(e.target.checked);
                }}
              />
            </label>
            <button type="button" disabled={!open} onClick={() => closeBets(false)}>
              受付終了演出を試す
            </button>
            <button
              type="button"
              disabled={!open || !!bets.length || !!selection.length || status !== "静かな卓"}
              onClick={() => previewSettlement()}
            >
              配当演出を試す
            </button>
            <button
              type="button"
              disabled={!open || !!bets.length || !!selection.length || status !== "静かな卓"}
              onClick={() => previewSettlement(false)}
            >
              コインなしのドリーを試す
            </button>
            <button type="button" onClick={() => scene.current?.captureImage()}>
              描画を保存
            </button>
            {debugPreviews}
          </aside>
        )}
        {backgroundDebug && !outcome && (
          <aside className="casino-background-panel">
            <strong>CASINO ENVIRONMENT LAB</strong>
            <label>
              <input
                type="checkbox"
                checked={environmentVisible}
                onChange={(e) => setEnvironmentVisible(e.target.checked)}
              />{" "}
              背景ON
            </label>
            <label>
              <input
                type="checkbox"
                checked={vipVisible}
                onChange={(e) => setVipVisible(e.target.checked)}
              />{" "}
              VIPエリア
            </label>
            <label>
              <input
                type="checkbox"
                checked={farVisible}
                onChange={(e) => setFarVisible(e.target.checked)}
              />{" "}
              大型カジノ遠景
            </label>
            <label>
              <input
                type="checkbox"
                checked={backgroundLights}
                onChange={(e) => setBackgroundLights(e.target.checked)}
              />{" "}
              背景照明
            </label>
            <label>
              背景明るさ{" "}
              <input
                type="range"
                min="0"
                max="2"
                step=".1"
                value={backgroundBrightness}
                onChange={(e) => setBackgroundBrightness(Number(e.target.value))}
              />
            </label>
            <label>
              テーブル明るさ{" "}
              <input
                type="range"
                min=".4"
                max="1.5"
                step=".05"
                value={tableBrightness}
                onChange={(e) => setTableBrightness(Number(e.target.value))}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={fogEnabled}
                onChange={(e) => setFogEnabled(e.target.checked)}
              />{" "}
              Fog
            </label>
            <label>
              Fog濃度{" "}
              <input
                type="range"
                min=".005"
                max=".1"
                step=".005"
                value={fogStrength}
                onChange={(e) => setFogStrength(Number(e.target.value))}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={wireframe}
                onChange={(e) => setWireframe(e.target.checked)}
              />{" "}
              Wireframe
            </label>
            <div className="casino-camera-buttons">
              {(
                [
                  ["table", "通常"],
                  ["board", "BET"],
                  ["wheel", "ルーレット"],
                  ["result", "当選ポケット"],
                  ["background", "背景全体"],
                ] as const
              ).map(([mode, label]) => (
                <button key={mode} onClick={() => selectFocus(mode)}>
                  {label}
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>
      {exchangeOpen && exchangeAvailable && (
        <ChipExchangeDialog
          key={owner}
          owner={owner}
          held={held}
          selection={selection}
          assets={
            matchPlayer?.assets ??
            chipValue(held) +
              bets.reduce((total, chip) => total + (chip.owner === owner ? chip.amount : 0), 0)
          }
          endsAt={exchangeDeadline}
          pending={roomPending}
          serverError={roomStatus || undefined}
          onDismiss={closeExchange}
          onExchange={(order) => {
            if (online) return sendRoomCommand({ type: "exchange", ...order });
            updateRound({ type: "exchange", owner, ...order });
            return true;
          }}
        />
      )}
      {room &&
        waiting &&
        renderWaiting?.({
          state: room,
          pending: roomPending,
          sceneReady,
          sceneFailure,
          start: () => sendRoomCommand({ type: "startGame" }),
          saveSettings,
          send: sendRoomCommand,
        })}
      {practice && (
        <aside className="match-controls practice-controls" aria-label="プラクティスモード">
          <h2>PRACTICE MODE</h2>
          <p>プラクティスモード</p>
          <p>
            BET確定 {practice.confirmed.length} / {practice.playerCount}
          </p>
          {roomPhase === "open" && (
            <button
              className="match-confirm"
              type="button"
              disabled={!betInputReady || dragging || !open || hideBetControls}
              onClick={() => {
                unlockGameAudio();
                sendRoomCommand({ type: "confirmBet" });
              }}
            >
              {practiceConfirmed ? "BET確定済み" : "BETを確定"}
            </button>
          )}
          {endPracticeButton}
        </aside>
      )}
      {match &&
        ranked?.targetAssets !== undefined &&
        showTargetAssets(roomPhase, presentation?.kind === "standings") && (
          <TargetAssets amount={ranked.targetAssets} round={match.roundNumber} />
        )}
      {match && ranked && (
        <RankedLeaderboard
          owner={owner}
          match={match}
          visible={
            !outcome && !elimination && (roomPhase === "open" || presentation?.kind === "standings")
          }
          audio={betCloseAudio.current}
        />
      )}
      {presentation?.kind === "finalRound" && (
        <FinalRoundBanner
          key={presentation.id}
          event={presentation}
          audio={betCloseAudio.current}
        />
      )}
      {room && bluffView && (
        <BluffPresentation
          view={bluffView}
          owner={room.owner}
          npcs={room.npcs}
          round={match?.roundNumber ?? 1}
          pocket={"number" in room.round ? room.round.number : undefined}
          active={matchPlayer?.eliminated === false}
          host={room.role === "host"}
          pending={roomPending}
          error={roomStatus}
          send={sendRoomCommand}
          audio={betCloseAudio.current}
        />
      )}
      {room?.deathmatch && !bluffOverlay && !elimination && !outcome && !presentation && (
        <MatchControls state={room} canBet={betInputReady && !dragging} send={sendRoomCommand} />
      )}
      {guideOpen && betInputReady && open && !hideBetControls && !settling && reveal === null && (
        <BetGuide
          key={variant}
          variant={variant}
          onClose={closeGuide}
          actions={endPracticeButton}
        />
      )}
      {online && !outcome && (
        <div className="integrated-feedback" role="status">
          卓 {entry?.roomId ?? ROOM_ID} ·{" "}
          {roomStatus || `接続済み · Player ${CHIP_PLAYER_NUMBERS[owner]}`}
          {room &&
            room.room?.phase !== "waiting" &&
            ` · ラウンド ${room.deathmatch?.roundNumber ?? practice?.roundNumber ?? room.round.id} · ${
              room.round.phase === "spinning" && room.wheel?.finished
                ? "着地済み・結果待ち"
                : ROUND_STATUS[room.round.phase]
            }`}
          {room &&
            "number" in room.round &&
            room.round.number !== undefined &&
            ` · 当選 ${pocketLabel(room.round.number)}`}
          {(settlementError || settlementStatus) && ` · ${settlementError || settlementStatus}`}
        </div>
      )}
      {!online && (settlementStatus || settlementError) && (
        <div className="integrated-feedback" role="status">
          {settlementError || settlementStatus}
        </div>
      )}
      {chipHover &&
        hoveredChips.length > 0 &&
        !dragging &&
        !closing &&
        !settling &&
        reveal === null && <BetStackTooltip hover={chipHover} chips={hoveredChips} />}
      {outcome && (
        <MatchOutcome
          key={outcome.match.finishedAt ?? roomRoundId}
          {...outcome}
          onVictory={showVictory}
        />
      )}
      {room && match && elimination && (
        <EliminationOverlay
          key={elimination.id}
          match={match}
          event={elimination}
          owner={owner}
          audio={betCloseAudio.current}
        />
      )}
      {roomPhase === "closed" && <NoMoreBets context={betCloseAudio.current} />}
      {betPhase === "presenting" && (
        <NoMoreBets
          context={betCloseAudio.current}
          onComplete={handleBetClosePresentationComplete}
        />
      )}
      {showJewelCounter && (
        <JewelCounter
          key={"jewel-count-" + (showJewel ? roomRoundId : "total")}
          progress={jewels}
          revealing={showJewel}
        />
      )}
      {showJewel && jewels && (
        <JewelReveal
          key={roomRoundId}
          progress={jewels}
          audio={betCloseAudio.current}
          onComplete={() => setRevealedRound(roomRoundId)}
        />
      )}
      {showOnlineResult && !showJewel && (
        <ResultReveal
          key={roomRoundId}
          number={onlineResult}
          onComplete={() => setRevealedRound(roomRoundId)}
        />
      )}
      {reveal !== null && (
        <ResultReveal
          number={reveal}
          onComplete={() => startSettlement(reveal, bets)}
          onStop={() => startSettlement(reveal, bets)}
        />
      )}
    </main>
  );
}
function isUiAt(x: number, y: number) {
  return !!document
    .elementFromPoint(x, y)
    ?.closest(
      ".integrated-focus,.integrated-controls,.match-controls,.integrated-debug,.casino-background-panel",
    );
}
