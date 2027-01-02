import { useCallback, useEffect, useMemo } from "react";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { ChipExchangeDialog } from "../common/presentation/chip-exchange-dialog.tsx";
import { chipValue } from "../../../shared/games/common/state/chip-exchange.ts";
import { MatchOutcome } from "./presentation/deathmatch/match-results.tsx";
import { PayoutSummaryPresentation } from "../common/presentation/payout-summary/payout-summary-presentation.tsx";
import { BetOutcomePanel } from "../common/presentation/bet-outcome/bet-outcome-panel.tsx";
import { BetGuide } from "../common/presentation/bet-guide.tsx";
import { BetStackTooltip } from "../common/presentation/bet-stack-tooltip.tsx";
import { EMPTY_CHIP_COUNTS } from "../../../shared/games/common/state/player-chip-wallet.ts";

import { DEFAULT_ROULETTE_VARIANT, pocketLabel } from "../../../shared/games/common/roulette.ts";
import { waitingRoomProps } from "../../game/casino-game-room.ts";
import type { RouletteViewProps } from "./view-props.ts";
import { RoomFeedback } from "../../game/room-feedback.tsx";
import { rouletteRoundStatus } from "./roulette-round-status.ts";
import { RouletteRoom } from "./roulette-room.tsx";
import { ModeOverlays, PracticePanel } from "./mode-overlays.tsx";
import { RoundEffects } from "./round-effects.tsx";
import { useTableDebug } from "./use-table-debug.ts";
import { useGameAudio } from "./use-game-audio.ts";
import { useTableScene, useTableSceneState } from "./use-table-stage.ts";
import { useCameraByPhase, useTableCamera } from "./use-table-camera.ts";
import { useTableSync } from "./use-table-sync.ts";
import { useBetState, useExchangeAutoClose } from "./use-bet-state.ts";
import { useBetInput } from "./use-bet-input.ts";
import { useRouletteSession } from "./roulette-session.ts";
import { useRoundSettlement, useSettlementState } from "./use-round-settlement.ts";
import { matchOutcome } from "./match-outcome.ts";
import { TableControls } from "./table-controls.tsx";
import { waitingSettings } from "./waiting-settings.ts";

const EMPTY_BETS: readonly PlacedBetChip[] = [];

/** ROULETTE の卓の画面。下の部品を順に呼んでつなぐ。 */
export function RouletteGame(props: RouletteViewProps) {
  const { session, reportScene, memory, outcomePreview, onDebugApi } = props;
  const { onSceneReady, onSceneFailure } = props;
  const roulette = useRouletteSession(session);
  const {
    entry,
    room,
    roomStatus,
    roomPending,
    lastWheelFrame,
    listen,
    send: sendRoomCommand,
  } = roulette;
  const table = useTableSceneState(room?.floor);
  const { host, scene, hover, sceneReady, sceneFailure, sceneInterrupted } = table;
  const { betCloseAudio, enableBetCloseAudio, enableGameAudio, closeBetCloseAudio } =
    useGameAudio(scene);
  const showVictory = useCallback(
    (elapsed: number) => scene.current?.showVictoryCoins(elapsed),
    [],
  );
  const bet = useBetState(scene);
  const { dragging, chipHover, clearChipHover, cancelBetPointer, closeGuide, open, closing } = bet;
  const { betPhase, guideOpen, exchangeOpen, closeExchange, round, updateRound } = bet;
  const settings =
    room?.room?.phase === "waiting" ? waitingSettings(room.floor) : room?.room?.settings;
  const variant = settings?.variant ?? DEFAULT_ROULETTE_VARIANT;
  const awaitingRoom = Boolean(entry && !room);
  const bets = room?.bets ?? EMPTY_BETS;
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const waiting = room?.room?.phase === "waiting" || awaitingRoom;
  const floorIdle = room?.floor?.phase === "floor";
  const camera = useTableCamera({
    scene,
    memory,
    clearChipHover,
    closeGuide,
    cancelBetPointer,
  });
  const { focus, hideBetControls, selectFocus } = camera;
  const settlement = useSettlementState();
  const { settling, settlementStatus, settlementError, revealedRound } = settlement;
  const { presentedSettlement, setRevealedRound, setSettlementError } = settlement;
  const roomResult = room?.round.phase === "result" ? room.round.number : null;
  const showRoomResult = roomResult !== null && revealedRound !== roomRoundId;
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
  const bluffView = room?.bluff;
  const bluffOverlay = Boolean(bluffView && bluffView.stage !== "betting");
  const outcome = matchOutcome(outcomePreview, roulette, betCloseAudio.current);
  const betInputReady =
    roomPhase === "open" &&
    !roomPending &&
    room?.room?.phase !== "waiting" &&
    !practiceConfirmed &&
    !matchPlayer?.confirmed &&
    !matchPlayer?.eliminated;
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
  useExchangeAutoClose({ exchangeOpen, exchangeAvailable, exchangeDeadline, closeExchange });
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
  const { payoutData } = useRoundSettlement({
    settlement,
    table,
    camera,
    session: roulette,
    bets,
    variant,
    betCloseAudio,
  });
  const input = useBetInput({
    bet,
    table,
    camera,
    send: sendRoomCommand,
    owner,
    held,
    betInputReady,
    unlimited: practicing,
    enableBetCloseAudio,
    clearSettlementError: () => setSettlementError(""),
  });
  const endPracticeButton = practice && room?.role === "host" && (
    <button type="button" onClick={() => roulette.abortMatch()}>
      練習を終了
    </button>
  );
  useTableDebug({
    scene,
    bets,
    onDebugApi,
    actions: {
      previewBetClose: input.previewBetClose,
      unlockAudio: enableGameAudio,
      selectFocus,
    },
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
          onPointerDown={input.startPointer}
          onPointerMove={input.hoverChipStack}
          onPointerLeave={clearChipHover}
        />
        <div className="integrated-shade" />
        {!outcome && (
          <nav className="integrated-focus" aria-label="表示操作">
            <button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button>
          </nav>
        )}
        <TableControls
          session={roulette}
          bet={bet}
          input={input}
          camera={camera}
          hover={hover}
          owner={owner}
          held={held}
          bets={bets}
          betInputReady={betInputReady}
          exchangeAvailable={exchangeAvailable}
          controlsShown={!outcome && !waiting}
          enableGameAudio={enableGameAudio}
        />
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
      {waitingProps && (
        <RouletteRoom
          key={room?.floor?.transitionId}
          {...waitingProps}
          pending={roomPending}
          saveSettings={(settings) => session.saveSettings("roulette", settings)}
        />
      )}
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
        session={roulette}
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
          session={{ entry, room, roomStatus }}
          detail={`${room && room.room?.phase !== "waiting" ? rouletteRoundStatus(room) : ""}${
            room && "number" in room.round && room.round.number !== undefined
              ? ` · 当選 ${pocketLabel(room.round.number)}`
              : ""
          }${settlementError || settlementStatus ? ` · ${settlementError || settlementStatus}` : ""}`}
        />
      )}
      {chipHover && hoveredChips.length > 0 && !dragging && !closing && !settling && (
        <BetStackTooltip hover={chipHover} chips={hoveredChips} />
      )}
      {!outcome && room?.room?.phase !== "waiting" && (
        <PayoutSummaryPresentation gemImage={undefined} data={payoutData} />
      )}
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
        onBetCloseComplete={input.completeBetClose}
        resultNumber={showRoomResult ? roomResult : null}
        onRevealed={() => setRevealedRound(roomRoundId)}
      />
    </div>
  );
}
