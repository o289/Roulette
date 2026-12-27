import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { PlacedBetChip } from "./state/board-bets.ts";
import { type ChipDenomination, type ChipOwner } from "./state/chip-model.ts";
import { ChipExchangeDialog } from "./presentation/chip-exchange-dialog.tsx";
import { chipValue } from "./state/chip-exchange.ts";
import { BetAmountControls } from "./presentation/bet-amount-controls.tsx";
import { playerLabel, SpectatorPanel } from "./presentation/deathmatch/elimination.tsx";
import { MatchOutcome } from "./presentation/deathmatch/match-results.tsx";
import { withPayoutSummary } from "./presentation/payout-summary/payout-summary-flow.ts";
import {
  roulettePayoutRows,
  showsPayoutSummary,
} from "./presentation/payout-summary/payout-summary-model.ts";
import { PayoutSummaryPresentation } from "./presentation/payout-summary/payout-summary-presentation.tsx";
import { usePayoutSummary } from "./presentation/payout-summary/use-payout-summary.ts";
import { MATCH_CHIP_LIMIT } from "../../shared/chip-limits.ts";
import { ChipLimitNotice } from "./presentation/chip-limit-notice/chip-limit-notice.tsx";
import { BetOutcomePanel } from "./presentation/bet-outcome/bet-outcome-panel.tsx";
import { BetGuide } from "./presentation/bet-guide.tsx";
import { BetStackTooltip, type BetStackHover } from "./presentation/bet-stack-tooltip.tsx";
import type { SettlementStage } from "./scene/chip-settlement-scene.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
  updatePlayerRound,
} from "./state/player-chip-wallet.ts";

import { DEFAULT_ROULETTE_VARIANT, pocketLabel } from "../../shared/roulette.ts";
import { getGameMode } from "../../shared/game-modes/settings.ts";
import { settlementStep } from "./presentation/settlement-report.ts";
import { serverNow } from "../network/server-clock.ts";
import { waitingRoomProps } from "./casino-game-room.ts";
import type { GameViewProps } from "./game-client.ts";
import { RoomFeedback } from "./room-feedback.tsx";
import { RouletteRoom } from "./roulette-room.tsx";
import { ModeOverlays, PracticePanel } from "./roulette/mode-overlays.tsx";
import { RoundEffects } from "./roulette/round-effects.tsx";
import { useTableDebug } from "./roulette/use-table-debug.ts";
import { useGameAudio } from "./roulette/use-game-audio.ts";
import { useTableScene, useTableSceneState } from "./roulette/use-table-stage.ts";
import { useCameraByPhase, useTableCamera } from "./roulette/use-table-camera.ts";
import { useTableSync } from "./roulette/use-table-sync.ts";

const EMPTY_BETS: readonly PlacedBetChip[] = [];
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

/** ROULETTE の卓の画面。3D、BET、精算、結果と、各モードの表示を持つ。 */
export function RouletteGame(props: GameViewProps) {
  const { session, reportScene, memory, outcomePreview, onDebugApi } = props;
  const { onSceneReady, onSceneFailure } = props;
  const {
    entry,
    room,
    roomStatus,
    setRoomStatus,
    roomPending,
    chipLimited,
    returnGate,
    connection: roomConnection,
    lastWheelFrame,
    listen,
    send: sendRoomCommand,
  } = session;
  const table = useTableSceneState(session.room?.floor);
  const { host, scene, hover, sceneReady, sceneFailure, sceneInterrupted } = table;
  const { betCloseAudio, enableBetCloseAudio, enableGameAudio, closeBetCloseAudio } =
    useGameAudio(scene);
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
  const variant = room?.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT;
  const awaitingRoom = Boolean(entry && !room);
  const bets = room?.bets ?? EMPTY_BETS;
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const settlementPlan = room?.settlement;
  const settlementNumber = room?.round.phase === "settling" ? room.round.number : undefined;
  const presentedSettlement = useRef<number | undefined>(undefined);
  const [revealedRound, setRevealedRound] = useState<number>();
  const roomResult = room?.round.phase === "result" ? room.round.number : null;
  const showRoomResult = roomResult !== null && revealedRound !== roomRoundId;
  const waiting = room?.room?.phase === "waiting" || awaitingRoom;
  const floorIdle = room?.floor?.phase === "floor";
  useEffect(
    () =>
      listen({
        wheel: (frame) => scene.current?.wheelFlow.receive(frame),
        state: (update) => {
          const { state } = update;
          if (state.wheel) scene.current?.wheelFlow.show(state.wheel);
          if (update.betting) {
            presentedSettlement.current = undefined;
            setRevealedRound(undefined);
            setSettlementError("");
          } else {
            cancelBetPointer();
            closeGuide();
          }
          if (update.clearSelection) updateRound({ type: "clear", owner: state.owner });
        },
        disconnect: () => {
          scene.current?.wheelFlow.pause();
          cancelBetPointer();
        },
      }),
    [listen, cancelBetPointer, closeGuide],
  );
  const practice = room?.practice;
  const practicing = Boolean(practice);
  const practiceConfirmed = Boolean(room && practice?.confirmed.includes(room.owner));
  const match = room?.deathmatch;
  const matchPlayer = room && match?.players[room.owner];
  const ranked = match?.competition;
  const bluffView = room?.bluff;
  const bluffOverlay = Boolean(bluffView && bluffView.stage !== "betting");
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
  const clearChipHover = useCallback(() => setChipHover(null), []);
  const camera = useTableCamera({
    scene,
    memory,
    clearChipHover,
    closeGuide,
    cancelBetPointer,
  });
  const {
    focus,
    hideBetControls,
    selectedFocus,
    betControlsBlockedByCamera,
    chooseFocus,
    selectFocus,
  } = camera;
  const hoveredBetId = chipHover?.bet.id;
  const hoveredChips = useMemo(
    () => (hoveredBetId ? bets.filter((chip) => chip.betId === hoveredBetId) : []),
    [bets, hoveredBetId],
  );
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
  useTableScene({
    table,
    awaitingRoom,
    floorIdle,
    variant,
    lastWheelFrame,
    onSceneReady,
    onSceneFailure,
    closeAudio: closeBetCloseAudio,
  });
  useCameraByPhase({ camera, roomPhase, roomRoundId, waiting, sceneReady, variant });
  useTableSync({
    scene,
    room,
    variant,
    sceneReady,
    settling,
    presentedSettlement,
    bets,
    owner,
    selection,
    open,
    practiceConfirmed,
    waiting,
    betCloseAudio,
    closeAudio: closeBetCloseAudio,
  });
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
    enableBetCloseAudio();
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
  useTableDebug({
    scene,
    bets,
    onDebugApi,
    actions: { previewBetClose, unlockAudio: enableGameAudio, selectFocus },
    snapshot: { ready: sceneReady, hidden: Boolean(outcome), open, closing, focus },
  });
  // ホストとゲストがそろって卓に着いた後は、卓の上に待機画面を重ねる。
  const waitingProps =
    room && waiting && room.floor?.phase === "game" && room.floor.targetGameId === "roulette"
      ? waitingRoomProps(props, room)
      : null;
  // 3D の準備の状況を、枠(フロアとエラーの案内)へ知らせる。
  useEffect(() => {
    reportScene({
      ready: sceneReady,
      failed: sceneFailure,
      errorScreen: sceneFailure ? "unavailable" : sceneInterrupted ? "interrupted" : undefined,
    });
  }, [reportScene, sceneReady, sceneFailure, sceneInterrupted]);

  return (
    <div className="integrated-table" onPointerDown={room?.room ? enableGameAudio : undefined}>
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
                  enableBetCloseAudio();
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
                      enableGameAudio();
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
          <SpectatorPanel match={match} />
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
      {waitingProps && <RouletteRoom key={room?.floor?.transitionId} {...waitingProps} />}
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
        <PracticePanel
          practice={practice}
          bets={bets}
          owner={owner}
          betting={roomPhase === "open"}
          confirmed={practiceConfirmed}
          confirmDisabled={!betInputReady || dragging || !open || hideBetControls}
          onConfirm={() => {
            enableGameAudio();
            sendRoomCommand({ type: "confirmBet" });
          }}
          endButton={endPracticeButton}
        />
      )}
      <ModeOverlays
        session={session}
        owner={owner}
        bets={bets}
        audio={betCloseAudio.current}
        bluffOverlay={bluffOverlay}
        outcomeShown={outcomeShown}
        resultShown={Boolean(outcome)}
        canBet={betInputReady && !dragging}
      />
      {guideOpen && betInputReady && open && !hideBetControls && !settling && (
        <BetGuide
          key={variant}
          variant={variant}
          onClose={closeGuide}
          actions={endPracticeButton}
        />
      )}
      {!outcome && (
        <RoomFeedback
          session={session}
          detail={`${
            room && "number" in room.round && room.round.number !== undefined
              ? ` · 当選 ${pocketLabel(room.round.number)}`
              : ""
          }${settlementError || settlementStatus ? ` · ${settlementError || settlementStatus}` : ""}`}
        />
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
      <RoundEffects
        room={room}
        owner={owner}
        audio={betCloseAudio.current}
        previewingBetClose={betPhase === "presenting"}
        onBetCloseComplete={handleBetClosePresentationComplete}
        resultNumber={showRoomResult ? roomResult : null}
        onRevealed={() => setRevealedRound(roomRoundId)}
      />
    </div>
  );
}
function isUiAt(x: number, y: number) {
  return !!document
    .elementFromPoint(x, y)
    ?.closest(
      ".integrated-focus,.integrated-controls,.match-controls,.integrated-debug,.casino-background-panel",
    );
}
