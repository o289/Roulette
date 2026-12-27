import { useCallback, useEffect } from "react";
import type { ChipCounts } from "../../../shared/games/common/state/player-chip-wallet.ts";
import type { ChipDenomination, ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { RoomSession } from "../../game/use-room-session.ts";
import type { useBetState } from "./use-bet-state.ts";
import type { useTableCamera } from "./use-table-camera.ts";
import type { useTableSceneState } from "./use-table-stage.ts";

const BET_TAP_SLOP_PX = 8;
type BetTap = { x: number; y: number; betId: string };

function movedBeyondTap(tap: BetTap, event: PointerEvent) {
  return Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > BET_TAP_SLOP_PX;
}

function isUiAt(x: number, y: number) {
  return !!document
    .elementFromPoint(x, y)
    ?.closest(
      ".integrated-focus,.integrated-controls,.match-controls,.integrated-debug,.casino-background-panel",
    );
}

/** BETの操作(コインの追加、ドラッグして置く、元に戻す、チップを指す、受付終了の演出の見本)を受ける。 */
export function useBetInput({
  bet,
  table,
  camera,
  send,
  owner,
  held,
  betInputReady,
  unlimited,
  enableBetCloseAudio,
  clearSettlementError,
}: {
  bet: Pick<
    ReturnType<typeof useBetState>,
    | "pointer"
    | "setDragging"
    | "setChipHover"
    | "cancelBetPointer"
    | "phase"
    | "changeBetPhase"
    | "closing"
    | "guideOpen"
    | "exchangeOpen"
    | "round"
    | "updateRound"
  >;
  table: Pick<ReturnType<typeof useTableSceneState>, "scene" | "sceneReady">;
  camera: Pick<
    ReturnType<typeof useTableCamera>,
    "chooseFocus" | "selectedFocus" | "betControlsBlockedByCamera"
  >;
  send: RoomSession["send"];
  owner: ChipOwner;
  held: ChipCounts;
  betInputReady: boolean;
  unlimited: boolean;
  enableBetCloseAudio(): void;
  clearSettlementError(): void;
}) {
  const {
    pointer,
    setDragging,
    setChipHover,
    cancelBetPointer,
    phase,
    changeBetPhase,
    closing,
    guideOpen,
    exchangeOpen,
    round,
    updateRound,
  } = bet;
  const { scene, sceneReady } = table;
  const { chooseFocus, selectedFocus, betControlsBlockedByCamera } = camera;
  const { selected: selection } = round.wallets[owner];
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
      const placed = active.tap
        ? onUi
          ? null
          : scene.current?.tapBoardAt(clientX, clientY, active.tap.betId)
        : scene.current?.dropBoardAt(clientX, clientY, !onUi);
      if (!placed) return;
      send({
        type: "place",
        betId: placed.id,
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
  }, [cancelBetPointer, send, betInputReady]);
  /** 受付終了の演出だけを再生する(開発パネル用)。演出が終わったら、BET受付の状態と、元のカメラへ戻す。 */
  const previewBetClose = () => {
    const current = scene.current;
    if (phase.current !== "open" || !current || !sceneReady) return;
    clearSettlementError();
    changeBetPhase("focusing");
    updateRound({ type: "clearSelections" });
    setChipHover(null);
    cancelBetPointer();
    enableBetCloseAudio();
    chooseFocus("board", () => {
      if (phase.current === "focusing") changeBetPhase("presenting");
    });
  };
  const completeBetClose = useCallback(() => {
    if (phase.current !== "presenting") return;
    changeBetPhase("closed");
    chooseFocus("wheel", () => {
      changeBetPhase("open");
      chooseFocus(selectedFocus.current);
    });
  }, [changeBetPhase, chooseFocus]);
  const startPointer = (event: React.PointerEvent<HTMLDivElement>) => {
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
    const picked = fromSelection ? null : current.pickBoardBet(clientX, clientY);
    if (!fromSelection && !picked) return;

    setChipHover(null);
    event.preventDefault();
    const target = event.currentTarget;
    pointer.current = {
      id: event.pointerId,
      owner,
      target,
      denominations: selection,
      tap: picked ? { x: clientX, y: clientY, betId: picked.id } : undefined,
    };
    target.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const addCoin = (value: ChipDenomination) => {
    if (!betInputReady || phase.current !== "open" || pointer.current) return;
    enableBetCloseAudio();
    scene.current?.prepareSpinAudio();
    updateRound({ type: "select", owner, value, held, unlimited });
  };
  const undo = () => {
    if (phase.current !== "open" || pointer.current) return;
    if (!betInputReady) return;
    if (!selection.length) send({ type: "undo" });
    else updateRound({ type: "undo", owner });
  };
  const hoverChipStack = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || pointer.current || closing) return;
    const { clientX, clientY } = event;
    const stack = !isUiAt(clientX, clientY) && scene.current?.pickBetStack(clientX, clientY);
    setChipHover(stack ? { bet: stack, x: clientX, y: clientY } : null);
  };
  return {
    previewBetClose,
    completeBetClose,
    startPointer,
    addCoin,
    undo,
    hoverChipStack,
  };
}
