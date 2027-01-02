import { useCallback, useEffect, useReducer, useRef, useState, type RefObject } from "react";
import { serverNow } from "../../network/server-clock.ts";
import type { BetStackHover } from "../common/presentation/bet-stack-tooltip.tsx";
import type { IntegratedTableScene } from "./scene/integrated-scene.ts";
import type { ChipDenomination, ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../../../shared/games/common/state/player-chip-wallet.ts";

type BetPhase = "open" | "focusing" | "presenting" | "closed";
type BetPointer = {
  id: number;
  owner: ChipOwner;
  target: HTMLElement;
  denominations: readonly ChipDenomination[];
  tap?: { x: number; y: number; betId: string };
};

/**
 * BET入力の状態(受付の段階、選んだコイン、ドラッグ中の操作、指しているチップ、説明と両替の開閉)を
 * 持つ。ドラッグの取り消しもここで行う。
 *
 * 使う部品:
 * - createPlayerRound と updatePlayerRound: 選んだコインを持ち、変える
 */
export function useBetState(scene: RefObject<IntegratedTableScene | null>) {
  const pointer = useRef<BetPointer | null>(null);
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
  const phase = useRef<BetPhase>("open");
  const [betPhase, setBetPhase] = useState<BetPhase>("open");
  const [guideOpen, setGuideOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const closeExchange = useCallback(() => setExchangeOpen(false), []);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const clearChipHover = useCallback(() => setChipHover(null), []);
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
  return {
    pointer,
    dragging,
    setDragging,
    chipHover,
    setChipHover,
    clearChipHover,
    cancelBetPointer,
    phase,
    betPhase,
    open,
    closing,
    changeBetPhase,
    guideOpen,
    setGuideOpen,
    closeGuide,
    exchangeOpen,
    setExchangeOpen,
    closeExchange,
    round,
    updateRound,
  };
}

/**
 * 両替できなくなった時と、締切の時に、両替の窓を閉じる。
 *
 * 使う部品:
 * - serverNow: サーバーの時刻を基準に、締切までの残りを数える
 */
export function useExchangeAutoClose({
  exchangeOpen,
  exchangeAvailable,
  exchangeDeadline,
  closeExchange,
}: {
  exchangeOpen: boolean;
  exchangeAvailable: boolean;
  exchangeDeadline: number | undefined;
  closeExchange(): void;
}) {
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
}
