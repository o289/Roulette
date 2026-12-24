import type { NpcRoster } from "../../shared/game-modes/npc.ts";
import {
  TargetAssets,
  showTargetAssets,
} from "./presentation/target-race/target-race-presentation.tsx";
import { BluffPresentation } from "./presentation/bluff/bluff-presentation.tsx";
import { secretPocket } from "./state/secret-pocket.ts";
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
import type { PlacedBetChip } from "./state/board-bets.ts";
import { CHIP_PLAYER_NUMBERS, type ChipDenomination, type ChipOwner } from "./state/chip-model.ts";
import type { RouletteBet } from "./board/board-model.ts";
import { bootScene, nextFloorAttempt } from "./scene/scene-boot.ts";
import { watchContextLoss } from "./scene/webgl-support.ts";
import { WebglErrorScreen } from "./presentation/webgl-error/webgl-error.tsx";
import { IntegratedTableScene, type TableFocus } from "./scene/integrated-scene.ts";
import { ResultReveal, unlockResultAudio } from "./presentation/result-reveal.tsx";
import { NoMoreBets, unlockBetCloseAudio } from "./presentation/no-more-bets.tsx";
import { ChipExchangeDialog } from "./presentation/chip-exchange-dialog.tsx";
import { chipValue } from "./state/chip-exchange.ts";
import { BetAmountControls } from "./presentation/bet-amount-controls.tsx";
import {
  EliminationOverlay,
  playerLabel,
  SpectatorPanel,
} from "./presentation/deathmatch/elimination.tsx";
import { createReturnGate } from "./presentation/match-result-actions-model.ts";
import { MatchOutcome, type MatchPresentation } from "./presentation/deathmatch/match-results.tsx";
import { withPayoutSummary } from "./presentation/payout-summary/payout-summary-flow.ts";
import {
  roulettePayoutRows,
  showsPayoutSummary,
} from "./presentation/payout-summary/payout-summary-model.ts";
import { PayoutSummaryPresentation } from "./presentation/payout-summary/payout-summary-presentation.tsx";
import { usePayoutSummary } from "./presentation/payout-summary/use-payout-summary.ts";
import { JewelCounter, JewelReveal } from "./presentation/jewel-race/jewel-presentation.tsx";
import {
  FinalRoundBanner,
  RankedLeaderboard,
} from "./presentation/standings/ranked-presentation.tsx";
import { MatchControls } from "./presentation/deathmatch/match-controls.tsx";
import { MATCH_CHIP_LIMIT } from "../../shared/chip-limits.ts";
import {
  ChipLimitNotice,
  PracticeChipCount,
} from "./presentation/chip-limit-notice/chip-limit-notice.tsx";
import { BetOutcomePanel } from "./presentation/bet-outcome/bet-outcome-panel.tsx";
import { hidesMatchControls } from "./presentation/bet-outcome/bet-outcome-layout.ts";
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
import { ConnectionReplacedNotice } from "./presentation/connection-replaced/connection-replaced.tsx";
import { createTableDebugStore, type TableDebugApi } from "./table-debug.ts";
import { settlementStep } from "./presentation/settlement-report.ts";
import { serverNow } from "../network/server-clock.ts";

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
  feedback: string;
  sceneReady: boolean;
  sceneFailure: boolean;
  saveSettings(settings: GameSettings): Promise<boolean>;
  send(command: RoomCommand): boolean;
};

export function IntegratedTableDemo({
  entry,
  renderWaiting,
  replaceTable,
  onLeave,
  outcomePreview,
  onDebugApi,
  onSceneReady,
  onSceneFailure,
}: {
  /** devlab(開発パネル)だけが渡す。開発時のみ、シーンを操作する入口を受け取る。 */
  onDebugApi?: (api: TableDebugApi | null) => void;
  onSceneReady?: () => void;
  onSceneFailure?: () => void;
  entry?: EnteredRoom;
  onLeave?: () => void;
  outcomePreview?: MatchPresentation;
  renderWaiting?: (props: WaitingTableProps) => ReactNode;
  replaceTable?: (state: RoomSnapshot) => boolean;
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
  const [settling, setSettling] = useState(false);
  const [settlementStatus, setSettlementStatus] = useState("");
  const [settlementError, setSettlementError] = useState("");
  const phase = useRef<BetPhase>("open");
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
  const [chipLimited, setChipLimited] = useState(false);
  const [roomPending, setRoomPending] = useState(false);
  const settingsRequest = useRef<((saved: boolean) => void) | null>(null);
  const resolveSettings = useCallback((saved: boolean) => {
    settingsRequest.current?.(saved);
    settingsRequest.current = null;
  }, []);
  const roomConnection = useRef<ReturnType<typeof connectRoom> | null>(null);
  const [replaced, setReplaced] = useState(false);
  const readyFloorTransition = useRef<number | undefined>(undefined);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailure, setSceneFailure] = useState(false);
  const [sceneRetry, setSceneRetry] = useState(0);
  const [sceneInterrupted, setSceneInterrupted] = useState(false);
  const sceneRetryCount = useRef(0);
  const [returnGate] = useState(createReturnGate);
  const bets = room?.bets ?? EMPTY_BETS;
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const settlementPlan = room?.settlement;
  const settlementNumber = room?.round.phase === "settling" ? room.round.number : undefined;
  const presentedSettlement = useRef<number | undefined>(undefined);
  const [revealedRound, setRevealedRound] = useState<number>();
  const roomResult = room?.round.phase === "result" ? room.round.number : null;
  const showRoomResult = roomResult !== null && revealedRound !== roomRoundId;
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
    const attempt = nextFloorAttempt(readyFloorTransition.current, floor);
    if (attempt !== null) {
      readyFloorTransition.current = attempt;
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
  const tableReplaced = room && replaceTable?.(room);
  const floorIdle = room?.floor?.phase === "floor" || tableReplaced;
  useEffect(() => {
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
        scene.current?.wheelFlow.receive(message.frame);
        if (message.frame.finished) {
          setRoom((current) =>
            current?.round.id === message.roundId ? { ...current, wheel: message.frame } : current,
          );
        }
        return;
      }
      if (message.type === "error") {
        returnGate.reset();
        resolveSettings(false);
        setRoomPending(false);
        if (message.code === "replaced") {
          setReplaced(true);
          return;
        }
        if (message.code === "chip_limit") {
          setChipLimited(true);
          return;
        }
        setRoomStatus(message.code === "full" ? "満席です" : "操作を反映できませんでした");
        return;
      }
      lastWheelFrame.current = message.state.wheel;
      if (message.state.wheel) scene.current?.wheelFlow.show(message.state.wheel);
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
      if (message.type === "state") returnGate.settle(message.accepted);
      if (message.type === "joined" || message.accepted) {
        setRoomPending(false);
        setRoomStatus("");
        setChipLimited(false);
      }
    };
    const disconnect = () => {
      returnGate.reset();
      resolveSettings(false);
      scene.current?.wheelFlow.pause();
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
  }, [entry, cancelBetPointer, closeGuide, resolveSettings, onLeave]);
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
  const showJewel = showRoomResult && jewels?.reveal?.roundId === roomRoundId;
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
          isHost: room.role === "host",
          onReturnToWaiting: () => {
            if (roomPending) return;
            returnGate.request(() => {
              const sent = sendRoomCommand({
                type: "returnToFloor",
                transitionId: room.floor?.transitionId ?? 0,
              });
              if (!sent) setRoomStatus("再接続してから待機画面へ戻ってください");
              return sent;
            });
          },
          returnStatus: roomStatus,
          returnPending: roomPending,
          onRematch:
            ranked && room.role === "host" ? () => sendRoomCommand({ type: "rematch" }) : undefined,
          onReturnToSettings:
            room.role === "host" && room.floor?.phase === "game"
              ? () => sendRoomCommand({ type: "returnToSettings" })
              : undefined,
          rematchDisabled:
            roomPending ||
            (room.players?.length ?? 0) < (room.room?.settings.mode === "bluff" ? 3 : 2),
        }
      : undefined);
  const betInputReady =
    roomPhase === "open" &&
    !roomPending &&
    room?.room?.phase !== "waiting" &&
    !practiceConfirmed &&
    !matchPlayer?.confirmed &&
    !matchPlayer?.eliminated;
  const [focus, setFocus] = useState<TableFocus>("table");
  const selectedFocus = useRef<TableFocus>("board");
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
  const [hover, setHover] = useState<RouletteBet | null>(null);
  const owner: ChipOwner = room?.owner ?? "red";
  const outcomeShown = focus === "wheel" && !outcome && !waiting && !bluffOverlay;
  // チップの選択(BETを置く前の手元の状態)だけを、画面側で持つ。BETと所持コインは、サーバーの状態。
  const { selected: selection } = round.wallets[owner];
  const held = room?.held ?? EMPTY_CHIP_COUNTS;
  const exchangeAvailable =
    open &&
    !hideBetControls &&
    !settling &&
    roomPhase === "open" &&
    Boolean(matchPlayer && !matchPlayer.confirmed && !matchPlayer.eliminated);
  const exchangeDeadline = room?.deathmatch?.endsAt ?? undefined;
  useEffect(() => {
    if (!exchangeOpen) return;
    if (!exchangeAvailable) {
      closeExchange();
      return;
    }
    if (exchangeDeadline === undefined) return;
    const timer = window.setTimeout(closeExchange, Math.max(0, exchangeDeadline - serverNow()));
    return () => window.clearTimeout(timer);
  }, [exchangeOpen, exchangeAvailable, exchangeDeadline, closeExchange]);
  useEffect(() => {
    if (!host.current || awaitingRoom || floorIdle) return;
    let stale = false;
    setSceneReady(false);
    setSceneFailure(false);
    // ホイールは、サーバーが送るフレームを再生する(`remoteWheel`)。画面側では、出目を決めない。
    const element = host.current;
    const instance = bootScene(
      () => new IntegratedTableScene(element, () => {}, setHover, true, variant),
      {
        onReady: (booted) => {
          if (stale || scene.current !== booted) return;
          setSceneReady(true);
          onSceneReady?.();
        },
        onFailure: (booted) => {
          if (stale || (booted && scene.current !== booted)) return;
          if (booted && sceneRetryCount.current < 1) {
            sceneRetryCount.current++;
            setSceneRetry((retry) => retry + 1);
            return;
          }
          booted?.dispose();
          scene.current = null;
          setSceneFailure(true);
          onSceneFailure?.();
        },
      },
    );
    scene.current = instance;
    const stopWatching =
      instance && watchContextLoss(instance.renderer.domElement, setSceneInterrupted);
    if (lastWheelFrame.current) instance?.wheelFlow.show(lastWheelFrame.current);
    return () => {
      stale = true;
      stopWatching?.();
      setSceneInterrupted(false);
      if (instance && scene.current === instance) {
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
    else if (roomPhase === "open" && roomRoundId !== undefined) {
      // BET受付中は、BET盤に寄った視点にする(待機中は卓全体)。
      chooseFocus(waiting ? "table" : selectedFocus.current);
    }
  }, [roomPhase, roomRoundId, waiting, sceneReady, chooseFocus, variant]);
  const roomLifecycle = room?.room?.phase;
  useEffect(() => {
    if (roomLifecycle !== "waiting") return;
    scene.current?.reset();
    void betCloseAudio.current?.close().catch(() => {});
    betCloseAudio.current = null;
  }, [roomLifecycle, variant]);
  useEffect(() => {
    if (roomPhase === "open") scene.current?.clearBetHighlight();
  }, [roomPhase, roomRoundId]);
  useEffect(() => {
    if (startingRanked) scene.current?.reset();
  }, [startingRanked, roomRoundId, variant]);
  const liarPocket = secretPocket(room?.bluff);
  useEffect(() => {
    // 3Dの画面が作り直された時も、光らせ直す。
    scene.current?.setSecretPocket(liarPocket);
  }, [liarPocket, variant, sceneReady]);
  const playingRoomSettlement = settling;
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
      roomPhase === "open" &&
      !waiting;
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
    roomPhase,
    waiting,
    variant,
  ]);
  const payoutSummary = usePayoutSummary();
  /** 今回の精算表。出さないモードと、手持ちが届いていない時は null。 */
  const roundSummary = () => {
    const mode = room?.room?.settings.mode;
    if (
      !room?.holdings ||
      !settlementPlan ||
      settlementNumber === undefined ||
      !showsPayoutSummary({ mode, practicing })
    )
      return null;
    const npcs = room.npcs ?? room.deathmatch?.npcs;
    return {
      id: String(room.round.id),
      pocket: pocketLabel(settlementNumber),
      rows: roulettePayoutRows({
        plan: settlementPlan,
        players: room.players ?? [],
        self: room.owner,
        holdings: room.holdings,
        name: (seat) => playerLabel(seat, npcs?.[seat], false),
      }),
    };
  };
  const playRoomSettlement = useEffectEvent(() => {
    const current = scene.current;
    if (
      roomPhase !== "settling" ||
      roomRoundId === undefined ||
      settlementNumber === undefined ||
      !settlementPlan
    )
      return;
    const connection = roomConnection.current;
    const step = settlementStep({
      hasScene: Boolean(current),
      sceneFailed: sceneFailure,
      hidden: document.hidden,
      presented: presentedSettlement.current === roomRoundId,
    });
    if (step === "report") {
      // 裏のタブと3Dを表示できない画面では表を出さず、ほかの人を待たせない。
      connection?.completeSettlement(roomRoundId);
      return;
    }
    if (step === "wait" || !current) return;
    const summary = roundSummary();

    presentedSettlement.current = roomRoundId;
    const controller = new AbortController();
    const { signal } = controller;
    setSettling(true);
    setSettlementStatus("精算準備中");
    payoutSummary.stop();
    chooseFocus("board", () => {
      if (signal.aborted) return;
      void withPayoutSummary(
        () =>
          current.playSettlement(
            bets,
            settlementPlan,
            settlementNumber,
            betCloseAudio.current,
            (stage) => {
              setSettlementStatus(SETTLEMENT_STATUS[stage]);
            },
            practicing,
            signal,
          ),
        () => (signal.aborted || !summary ? Promise.resolve() : payoutSummary.show(summary)),
      )()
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
      payoutSummary.stop();
      setSettling(false);
      setSettlementStatus("");
    };
  });
  const hasSettlementPlan = settlementPlan !== null && settlementPlan !== undefined;
  useEffect(
    () => playRoomSettlement(),
    [
      roomPhase,
      roomRoundId,
      hasSettlementPlan,
      settlementNumber,
      practicing,
      variant,
      sceneFailure,
    ],
  );
  const waitingRoom = room?.room?.phase === "waiting";
  const { stop: stopSummary } = payoutSummary;
  useEffect(() => {
    if (waitingRoom) stopSummary();
  }, [waitingRoom, stopSummary]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const active = pointer.current;
      if (!active || active.id !== event.pointerId) return;
      if (
        !betInputReady ||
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
      sendRoomCommand({
        type: "place",
        betId: bet.id,
        values: active.denominations,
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
  }, [cancelBetPointer, sendRoomCommand, betInputReady]);
  /** 受付終了の演出だけを再生する(開発パネル用)。演出が終わったら、BET受付の状態と、元のカメラへ戻す。 */
  const previewBetClose = () => {
    const current = scene.current;
    if (phase.current !== "open" || !current || !sceneReady) return;
    setSettlementError("");
    changeBetPhase("focusing");
    updateRound({ type: "clearSelections" });
    setChipHover(null);
    cancelBetPointer();
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    chooseFocus("board", () => {
      if (phase.current === "focusing") changeBetPhase("presenting");
    });
  };
  const handleBetClosePresentationComplete = useCallback(() => {
    if (phase.current !== "presenting") return;
    changeBetPhase("closed");
    chooseFocus("wheel", () => {
      changeBetPhase("open");
      chooseFocus(selectedFocus.current);
    });
  }, [changeBetPhase, chooseFocus]);
  const startBetPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      !betInputReady ||
      guideOpen ||
      exchangeOpen ||
      betControlsBlockedByCamera.current ||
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
    if (phase.current !== "open" || pointer.current) return;
    if (!betInputReady) return;
    if (!selection.length) sendRoomCommand({ type: "undo" });
    else updateRound({ type: "undo", owner });
  };
  const hoverChipStack = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || pointer.current || closing) return;
    const { clientX, clientY } = event;
    const bet = !isUiAt(clientX, clientY) && scene.current?.pickBetStack(clientX, clientY);
    setChipHover(bet ? { bet, x: clientX, y: clientY } : null);
  };
  const endPracticeButton = practice && room?.role === "host" && (
    <button type="button" onClick={() => roomConnection.current?.endPractice()}>
      練習を終了
    </button>
  );
  // devlab(開発パネル)へ渡す「デバッグ用の入口」。開発時だけ、`onDebugApi` を渡された場合に作る。
  // シーンの操作と状態の読み取りだけを持ち、結果(出目、勝敗、配当額)を指定する関数は持たない。
  const unlockGameAudio = () => {
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
    scene.current?.prepareSpinAudio();
    unlockResultAudio();
  };
  const debugStore = useMemo(createTableDebugStore, []);
  const debugActions = useRef<{
    previewBetClose(): void;
    previewNpcBet(): void;
    unlockAudio(): void;
    selectFocus(focus: TableFocus): void;
  } | null>(null);
  const npcPreview = useRef({ round: 0, timer: 0, bets });
  npcPreview.current.bets = bets;
  useEffect(() => () => window.clearTimeout(npcPreview.current.timer), []);
  /** NPC がチップを置く動きを、サンプルのチップで見せて、元の表示へ戻す。 */
  const previewNpcBet = () => {
    const preview = npcPreview.current;
    window.clearTimeout(preview.timer);
    // 本番のラウンド番号と重ならない番号を使い、毎回、置く前の状態から始める。
    const roster: NpcRoster = { blue: { number: 1, preference: "random" } };
    const round = { id: --preview.round, roster };
    const sample = [17, 0, 32].map((number) => ({
      id: `npc-preview-${-preview.round}-${number}`,
      batchId: `npc-preview-${-preview.round}`,
      owner: "blue" as const,
      betId: `straight:${number}`,
      amount: 100 as const,
    }));
    scene.current?.setBets([], round);
    scene.current?.setBets(sample, round);
    preview.timer = window.setTimeout(() => scene.current?.setBets(preview.bets), 2000);
  };
  debugActions.current = {
    previewBetClose,
    previewNpcBet,
    unlockAudio: unlockGameAudio,
    selectFocus,
  };
  useEffect(() => {
    if (!import.meta.env.DEV || !onDebugApi) return;
    const actions = () => debugActions.current;
    onDebugApi({
      subscribe: debugStore.subscribe,
      getSnapshot: debugStore.getSnapshot,
      getMetrics: () => scene.current?.getMetrics(),
      previewBetClose: () => actions()?.previewBetClose(),
      previewNpcBet: () => actions()?.previewNpcBet(),
      unlockAudio: () => actions()?.unlockAudio(),
      captureImage: () => scene.current?.captureImage(),
      setBoardOverlay: (enabled) => scene.current?.setBoardDebug(enabled),
      selectFocus: (next) => actions()?.selectFocus(next),
      environment: {
        setBackgroundVisible: (enabled) => scene.current?.setBackgroundVisible(enabled),
        setVipVisible: (enabled) => scene.current?.setVipVisible(enabled),
        setCasinoFloorVisible: (enabled) => scene.current?.setCasinoFloorVisible(enabled),
        setBackgroundLighting: (enabled, brightness) =>
          scene.current?.setBackgroundLighting(enabled, brightness),
        setTableLighting: (brightness) => scene.current?.setTableLighting(brightness),
        setBackgroundFog: (enabled, strength) => scene.current?.setBackgroundFog(enabled, strength),
        setBackgroundWireframe: (enabled) => scene.current?.setBackgroundWireframe(enabled),
      },
    });
    return () => onDebugApi(null);
  }, [onDebugApi, debugStore]);
  const hasOutcome = Boolean(outcome);
  useEffect(() => {
    debugStore.publish({
      ready: sceneReady,
      hidden: hasOutcome,
      open,
      closing,
      focus,
    });
  }, [debugStore, sceneReady, hasOutcome, open, closing, focus]);
  const roomView =
    room && (waiting || tableReplaced)
      ? renderWaiting?.({
          state: room,
          pending: roomPending,
          feedback: roomStatus,
          sceneReady,
          sceneFailure,
          saveSettings,
          send: sendRoomCommand,
        })
      : null;
  const replacedNotice = replaced && <ConnectionReplacedNotice />;
  const webglError = sceneFailure ? (
    <WebglErrorScreen key="unavailable" kind="unavailable" />
  ) : (
    sceneInterrupted && <WebglErrorScreen key="interrupted" kind="interrupted" />
  );
  if (tableReplaced)
    return (
      <main className="integrated-demo">
        {roomView}
        {replacedNotice}
        {webglError}
      </main>
    );

  return (
    <main className="integrated-demo" onPointerDown={room?.room ? unlockGameAudio : undefined}>
      <div
        className="integrated-game-layer"
        style={bluffOverlay ? { visibility: "hidden" } : undefined}
        inert={
          bluffOverlay ||
          Boolean(outcome) ||
          showRoomResult ||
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
            <button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button>
          </nav>
        )}
        {!outcome &&
          !hideBetControls &&
          !waiting &&
          !matchPlayer?.eliminated &&
          roomPhase !== "finished" && (
            <section className="integrated-controls">
              {chipLimited && open && (
                <ChipLimitNotice limit={practicing ? undefined : MATCH_CHIP_LIMIT} />
              )}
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
                  if (!betInputReady || phase.current !== "open" || pointer.current) return;
                  betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
                  scene.current?.prepareSpinAudio();
                  updateRound({
                    type: "select",
                    owner,
                    value,
                    held,
                    unlimited: practicing,
                  });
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
                    !betControlsBlockedByCamera.current
                  ) {
                    setChipHover(null);
                    setGuideOpen(true);
                  }
                }}
              />
              {(!room?.room || (roomPhase === "retry" && room.role === "host")) && (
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
          onExchange={(order) => sendRoomCommand({ type: "exchange", ...order })}
        />
      )}
      {roomView}
      {outcomeShown && (
        <BetOutcomePanel
          bets={bets}
          owner={owner}
          variant={variant}
          note={
            room?.room?.settings.mode === "bluff" ? "推理の投票による増減は含みません。" : undefined
          }
        />
      )}
      {practice && (
        <aside className="match-controls practice-controls" aria-label="プラクティスモード">
          <h2>PRACTICE MODE</h2>
          <p>プラクティスモード</p>
          <p>
            BET確定 {practice.confirmed.length} / {practice.playerCount}
          </p>
          <PracticeChipCount count={bets.filter((chip) => chip.owner === owner).length} />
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
      {room?.deathmatch &&
        !bluffOverlay &&
        !elimination &&
        !outcome &&
        !presentation &&
        !hidesMatchControls({ outcomeShown, ranked: Boolean(ranked), bets, owner }) && (
          <MatchControls state={room} canBet={betInputReady && !dragging} send={sendRoomCommand} />
        )}
      {guideOpen && betInputReady && open && !hideBetControls && !settling && (
        <BetGuide
          key={variant}
          variant={variant}
          onClose={closeGuide}
          actions={endPracticeButton}
        />
      )}
      {!outcome && (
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
      {chipHover && hoveredChips.length > 0 && !dragging && !closing && !settling && (
        <BetStackTooltip hover={chipHover} chips={hoveredChips} />
      )}
      {!outcome && !waitingRoom && <PayoutSummaryPresentation data={payoutSummary.data} />}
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
      {showRoomResult && !showJewel && (
        <ResultReveal
          key={roomRoundId}
          number={roomResult}
          onComplete={() => setRevealedRound(roomRoundId)}
        />
      )}
      {replacedNotice}
      {webglError}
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
