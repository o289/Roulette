import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  SPLENDER_ASSETS,
  type SplenderBetPayload,
  type SplenderGemAsset,
  type SplenderAsset,
  type SplenderCommand,
  type SplenderPublicState,
  type SplenderSettings,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import { freeActionLimit } from "../../../shared/games/splender-roulette/free-action.ts";
import { withSplenderMultiplier } from "../../../shared/games/splender-roulette/payout.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import {
  DENOMINATIONS_FROM_FIVE,
  type ChipDenomination,
} from "../../../shared/games/common/state/chip-model.ts";
import {
  BetAmountControls,
  type BetChipOption,
} from "../common/presentation/bet-amount-controls.tsx";
import { BetGuide } from "../common/presentation/bet-guide.tsx";
import { BetStackTooltip, type BetStackHover } from "../common/presentation/bet-stack-tooltip.tsx";
import { summarizeSplenderBets } from "./splender-stack-summary.ts";
import { ChipExchangeDialog } from "../common/presentation/chip-exchange-dialog.tsx";
import { NoMoreBets, unlockBetCloseAudio } from "../common/presentation/no-more-bets.tsx";
import { ResultReveal, unlockResultAudio } from "../common/presentation/result-reveal.tsx";
import {
  canDropOn,
  dimmedOutsideBets,
  canSelect,
  selectChip,
  selectedCoinValues,
  selectedGemCount,
  selectionAmount,
  selectionAsset,
  selectionPayload,
  undoSelection,
  type ChipSelection,
  type SelectedChip,
} from "./splender-chip-selection.ts";
import type { WheelPhysicsState } from "../../../shared/games/common/wheel/wheel-physics.ts";
import type { RouletteBet } from "../../../shared/games/common/board/board-model.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { SplenderBetGuideNote } from "./splender-bet-guide-note.tsx";
import { SplenderMatchOutcome } from "./splender-match-result.tsx";
import { splenderResultRows } from "./splender-result.ts";
import { payoutStatus, presentPayout } from "./payout-report.ts";
import { createMarketRefresh } from "./market-refresh.ts";
import { pocketLabel } from "../../../shared/games/common/roulette.ts";
import { withPayoutSummary } from "../common/presentation/payout-summary/payout-summary-flow.ts";
import { gemAssetImage, splenderPayoutRows } from "./payout-rows.ts";
import { PayoutSummaryPresentation } from "../common/presentation/payout-summary/payout-summary-presentation.tsx";
import { usePayoutSummary } from "../common/presentation/payout-summary/use-payout-summary.ts";
import {
  splenderBoardChips,
  planSplenderSettlement,
  type SplenderPlacedChip,
} from "./splender-settlement.ts";
import { BetOutcomePanel } from "../common/presentation/bet-outcome/bet-outcome-panel.tsx";
import { DEMO_PHASES, type SplenderView } from "./table-camera.ts";
import type { SplenderArea } from "./splender-area.ts";
import { LIVE_CAMERA_PHASES, ownTurnView } from "./live-camera-phases.ts";
import { SplenderTableScene, type TableHit } from "./table-scene.ts";
import { bootScene } from "../common/scene/scene-boot.ts";
import { watchContextLoss } from "../../game/scene/webgl-support.ts";
import { WebglErrorScreen } from "../../game/presentation/webgl-error/webgl-error.tsx";
import { SplenderWaitingPanel } from "./splender-waiting-panel.tsx";
import type { NobleFace } from "../../../shared/games/splender-roulette/noble-face.ts";
import { SplenderNoblePanel } from "./splender-noble-panel.tsx";
import type { CardGemKind } from "../../../shared/games/splender-roulette/card-face.ts";
import { SplenderDiscountUpgradePanel } from "./splender-discount-upgrade-panel.tsx";
import { SplenderReservedPurchasePanel } from "./splender-reserved-purchase-panel.tsx";
import { SplenderReservedHand } from "./splender-reserved-hand.tsx";
import { splenderDiscountUpgrade, splenderReservedHand } from "./splender-hand-model.ts";
import { SplenderCardPanel, SplenderDeckPanel } from "./splender-card-panel.tsx";
import { SplenderGemPanel } from "./splender-gem-panel.tsx";
import {
  initialGemTakeSelection,
  setGemTakeMode,
  toggleGemTakeColor,
} from "./splender-gem-selection.ts";
import { SplenderStatusHud } from "./splender-status-hud.tsx";
import { useActionSound } from "./use-action-sound.ts";
import { SplenderPhaseAnnounce, usePhaseAnnouncement } from "./splender-phase-announce.tsx";
import { SplenderPlayerColumn } from "./splender-player-column.tsx";
import { showsPlayerList, splenderUiDensity } from "./splender-ui-model.ts";
import "../../styles/splender-ui.css";
import "../../styles/splender-game.css";
import "../../styles/splender-table-demo.css";

export type Frame = { gameId: string; round: number; state: WheelPhysicsState };
const GEM_ASSETS = SPLENDER_ASSETS.filter((asset): asset is SplenderGemAsset => asset !== "coin");
const assetLabel = (asset: SplenderAsset) =>
  asset === "coin" ? "コイン" : GEM_CHIP_KINDS[asset].label;
const splenderPlan = (own: readonly SplenderPlacedChip[], pocket: number) =>
  planSplenderSettlement(own, pocket).plan;

export function SplenderPlayTable({
  state,
  room = true,
  area,
  frame,
  incoming,
  send,
  connecting,
  feedback,
  commonFeedback,
  onInvite,
  onLeave,
  onReturn,
  returnAllowed,
  onSceneStatus,
  labView,
  commonRoom,
  commonPending,
  npcSettingsSynced,
  starting,
  onStart,
  onSettings,
  sendCommon,
  inviteStatus,
  inviteUrl,
  leaveError,
}: {
  state: SplenderPublicState;
  /** false なら、部屋の背景を付けない専用卓だけを描く(開発用)。 */
  room?: boolean;
  /** 部屋の景色。省略すると昼。変える時は、この部品ごと作り直す。 */
  area?: SplenderArea;
  frame: RefObject<Frame | null>;
  incoming: RefObject<(frame: Frame) => void>;
  send: (command: SplenderCommand) => boolean;
  connecting: boolean;
  feedback: string;
  /** 共通ルームの命令(ロビーへ戻る)が拒否されたときなどの文言。 */
  commonFeedback?: string;
  onInvite?: () => void;
  onLeave?: () => void;
  onReturn?: () => void;
  returnAllowed?: boolean;
  onSceneStatus?: (status: "ready" | "error") => void;
  /** 開発パネルから、カメラ視点を直接選ぶ(段階が視点を固定している間は、変わらない)。 */
  labView?: { view: SplenderView | "result" };
  commonRoom: RoomSnapshot;
  commonPending: boolean;
  npcSettingsSynced: boolean;
  starting: boolean;
  onStart(): void;
  onSettings(settings: SplenderSettings): boolean;
  sendCommon(command: RoomCommand): boolean;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  leaveError: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const stage = host.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect;
        setStageSize({ width, height });
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const density = splenderUiDensity(stageSize.height);
  const compact = density === "compact";

  const scene = useRef<SplenderTableScene | null>(null);
  const showVictory = useCallback(
    (elapsed: number) => scene.current?.showVictoryCoins(elapsed),
    [],
  );
  const resultRows = state.phase === "finished" ? splenderResultRows(state) : null;
  const chipPointer = useRef<{
    id: number;
    target: HTMLElement;
    payload: SplenderBetPayload;
    selection: ChipSelection;
  } | null>(null);
  const betAudio = useRef<AudioContext | null>(null);
  const firstFrame = useRef<number | null>(null);
  const announcement = usePhaseAnnouncement(state, connecting);
  useActionSound(state.phase, connecting, betAudio);
  const [ready, setReady] = useState<"loading" | "ready" | "error">("loading");
  const [marketError, setMarketError] = useState(false);
  const [chipSelection, setChipSelection] = useState<ChipSelection>([]);
  const [chipDragging, setChipDragging] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const cancelChipDrag = useCallback(() => {
    const active = chipPointer.current;
    if (!active) return;
    chipPointer.current = null;
    if (active.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
    setChipDragging(false);
    scene.current?.cancelSelectedChipDrag();
  }, []);
  const [selection, setSelection] = useState<TableHit>(null);
  const [interrupted, setInterrupted] = useState(false);
  // 右の壁の欄から開いているパネル。予約カードの購入か、割引強化。
  const [handPanel, setHandPanel] = useState<{ cardId: string } | "upgrade" | null>(null);
  const viewBeforeAction = useRef<SplenderView | null>(null);
  const [currentView, setView] = useState<SplenderView | "result">("table");
  const statusLayout = currentView === "nobles" ? "row" : "column";
  const [bet, setBet] = useState<RouletteBet | null>(null);
  const [stackHover, setStackHover] = useState<BetStackHover | null>(null);
  // 段階が変わると、視点や盤の上のチップが変わるので、重ねていた内訳は消す。
  useEffect(() => setStackHover(null), [state.phase]);
  const [gemSelection, setGemSelection] = useState(initialGemTakeSelection);
  const [payment, setPayment] = useState<Partial<Record<CardGemKind, number>>>({});
  const preview = LIVE_CAMERA_PHASES[state.phase];
  const me = state.players.find((player) => player.id === state.me)!;
  const ownBets = state.bets.filter((bet) => bet.owner === state.me);
  const accepting = !connecting && state.phase === "betting" && !me.ready;
  const ownAction = !connecting && state.phase === "choosing" && state.active === state.me;
  const ownNoble = !connecting && state.phase === "choosingNoble" && state.active === state.me;
  const freeLimit = ownAction ? freeActionLimit(ownBets, state.pocket) : 0;
  const marketKey = [
    ...state.market.flat().map(({ id }) => id),
    ...state.nobles.map((tile) => tile?.id ?? ""),
  ].join("|");
  const betKey = state.bets.map(({ id, amount }) => id + ":" + amount).join("|");
  const initial = useRef({ cards: state.market, nobles: state.nobles });
  const [marketRefresh] = useState(() => createMarketRefresh(marketKey, setMarketError));
  const placedMarkers = useRef<string | null>(null);

  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    const element = host.current;
    const instance = bootScene(
      () => new SplenderTableScene(element, initial.current, () => {}, setBet, room, true, area),
      {
        onReady: () => {
          if (!alive) return;
          setReady("ready");
          onSceneStatus?.("ready");
        },
        onFailure: () => {
          if (!alive) return;
          setReady("error");
          onSceneStatus?.("error");
        },
      },
    );
    if (!instance) return;
    scene.current = instance;
    const stopWatching = watchContextLoss(instance.renderer.domElement, setInterrupted);
    return () => {
      alive = false;
      stopWatching();
      setInterrupted(false);
      scene.current = null;
      instance.dispose();
    };
  }, [onSceneStatus, room, area]);

  useEffect(() => {
    if (ready === "ready")
      scene.current?.showSelectedChips(chipSelection, state.me, betAudio.current);
  }, [ready, chipSelection, state.me]);
  // 置けないマスは、盤を暗くして伝える。
  useEffect(() => {
    if (ready !== "ready") return;
    const own = state.bets.filter((value) => value.owner === state.me);
    scene.current?.setBetAvailability(
      state.me,
      own,
      dimmedOutsideBets(own, selectionAsset(chipSelection)),
    );
  }, [ready, state.bets, state.me, chipSelection]);
  // 手番が終わる、または切断した時は、右の壁から開いたパネルを閉じる(つながり直しても開き直さない)。
  // 手番でない時に自分で開いたパネルは閉じないので、手番が変わった時だけを見る。
  const [wasOwnAction, setWasOwnAction] = useState(ownAction);
  if (wasOwnAction !== ownAction) {
    setWasOwnAction(ownAction);
    if (!ownAction) setHandPanel(null);
  }
  useEffect(() => {
    if (accepting) return;
    cancelChipDrag();
    setChipSelection([]);
    setExchangeOpen(false);
    setGuideOpen(false);
    setNotice("");
  }, [accepting, cancelChipDrag]);
  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      const active = chipPointer.current;
      if (!active || active.id !== event.pointerId) return;
      scene.current?.previewSelectedChipDrag(event.clientX, event.clientY);
    };
    const up = (event: globalThis.PointerEvent) => {
      const active = chipPointer.current;
      if (!active || active.id !== event.pointerId) return;
      chipPointer.current = null;
      if (active.target.hasPointerCapture(active.id))
        active.target.releasePointerCapture(active.id);
      setChipDragging(false);
      const { clientX, clientY } = event;
      // パネルなどの上で離したときは、置かずに元へ戻す。
      const overUi = !host.current?.contains(document.elementFromPoint(clientX, clientY));
      const target = scene.current?.dropSelectedChipDrag(clientX, clientY, !overUi);
      const aimed = target ?? (overUi ? null : scene.current?.blockedBet);
      if (aimed && !canDropOn(active.selection, aimed)) {
        setNotice("万能宝石は外側の賭けに使えません。");
        return;
      }
      if (!target) return;
      setNotice("");
      if (send({ type: "place", betId: target.id, bet: active.payload })) setChipSelection([]);
    };
    const cancel = (event: globalThis.PointerEvent) => {
      if (chipPointer.current?.id === event.pointerId) cancelChipDrag();
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("lostpointercapture", cancel, true);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("lostpointercapture", cancel, true);
    };
  }, [cancelChipDrag, send]);
  const latestMarket = useRef({ cards: state.market, nobles: state.nobles });
  latestMarket.current = { cards: state.market, nobles: state.nobles };
  // 依存は市場の目印だけにする。サーバーの状態が届くたびに、更新を打ち切らないため。
  useEffect(() => {
    if (ready !== "ready") return;
    const data = latestMarket.current;
    marketRefresh.show(marketKey, async () => scene.current?.updateMarket(data));
  }, [ready, marketKey, marketRefresh]);
  useEffect(() => () => marketRefresh.stop(), [marketRefresh]);

  useEffect(() => {
    const instance = scene.current;
    if (!instance || ready !== "ready") return;
    cancelChipDrag();
    setSelection(null);
    setHandPanel(null);
    setGemSelection(initialGemTakeSelection);
    setPayment({});
    const keepView =
      viewBeforeAction.current !== null &&
      (state.phase === "takingGems" || state.phase === "buying" || state.phase === "reserving");
    const turnView = ownTurnView(state.phase, state.active === state.me);
    instance.setPhase(preview, keepView, turnView);
    instance.selectNoble(null);
    if (!keepView) {
      viewBeforeAction.current = null;
      setView(turnView ?? DEMO_PHASES[preview].focus);
    }
    if (state.phase === "betting" && firstFrame.current !== state.round) {
      firstFrame.current = state.round;
      instance.resetOnlineWheel();
    }
  }, [ready, state.phase, state.round, state.active, state.me, preview]);

  useEffect(() => {
    if (ready === "ready" && labView && scene.current?.setManualView(labView.view))
      setView(labView.view);
  }, [ready, labView]);

  useEffect(() => {
    if (ready === "ready" && connecting) scene.current?.pauseOnlineWheel();
  }, [ready, connecting]);

  useEffect(() => {
    if (ready !== "ready") return;
    const update = (message: Frame) => {
      if (message.gameId === state.gameId && message.round === state.round)
        scene.current?.receiveWheel(message.state);
    };
    incoming.current = update;
    if (frame.current && (state.phase === "spinning" || state.phase === "result"))
      update(frame.current);
    return () => {
      incoming.current = () => {};
    };
  }, [frame, incoming, ready, state.gameId, state.round, state.phase]);

  useEffect(() => {
    if (ready !== "ready") return;
    const shown = ["betting", "locked", "spinning", "result", "payout"].includes(state.phase);
    const next = shown ? betKey : "";
    if (next === placedMarkers.current) return;
    placedMarkers.current = next;
    // 盤には、置いた額面のコインと、宝石1個ごとのチップを、実際の枚数で置く(配当の演出が、これを動かす)。
    scene.current?.setPlacedChips(shown ? splenderBoardChips(state.bets) : []);
  }, [ready, betKey, state.bets, state.phase]);

  // 配当の段階では、ROULETTE と同じチップの回収と配当の演出を見せる。
  const latestBets = useRef(state.bets);
  latestBets.current = state.bets;
  const latestSend = useRef(send);
  latestSend.current = send;
  const reportedPayout = useRef("");
  const payoutKey = `${state.gameId}:${state.round}`;
  const payoutSummary = usePayoutSummary();
  const latestState = useRef(state);
  latestState.current = state;
  useEffect(() => {
    const instance = scene.current;
    const status = payoutStatus(Boolean(instance), ready);
    if (!status) return;
    if (state.phase !== "payout" || state.pocket === null) return;
    const pocket = state.pocket;
    const current = latestState.current;
    const summary = {
      id: payoutKey,
      pocket: pocketLabel(pocket),
      rows: splenderPayoutRows({
        settlements: current.settlements,
        players: current.players,
        self: current.me,
      }),
    };
    payoutSummary.stop();
    let cancelled = false;
    // 段階が変わる、または画面が閉じられると、演出を止める。
    return presentPayout({
      status,
      hidden: () => document.hidden,
      watchHidden: (listener) => {
        document.addEventListener("visibilitychange", listener);
        return () => document.removeEventListener("visibilitychange", listener);
      },
      play: () =>
        withPayoutSummary(
          () =>
            instance!.playSettlement(
              splenderBoardChips(latestBets.current),
              pocket,
              betAudio.current,
            ),
          () => (cancelled ? Promise.resolve() : payoutSummary.show(summary)),
        )(),
      cancel: () => {
        cancelled = true;
        instance?.cancelSettlement();
        payoutSummary.stop();
      },
      report: () => {
        reportedPayout.current = payoutKey;
        latestSend.current({ type: "settlementDone" });
      },
    });
  }, [ready, state.phase, state.pocket, state.gameId, state.round, payoutKey]);

  // 切断中に送った知らせは届かないので、つながり直した時に、もう一度送る。
  useEffect(() => {
    if (!connecting && state.phase === "payout" && reportedPayout.current === payoutKey)
      latestSend.current({ type: "settlementDone" });
  }, [connecting, state.phase, payoutKey]);

  const nobleChoices = ownNoble
    ? state.nobles.filter(
        (tile): tile is NobleFace => !!tile && state.mine.nobleChoices.includes(tile.id),
      )
    : [];
  const selectNoble = (tile: NobleFace) => {
    setSelection({ noble: tile });
    scene.current?.selectNoble(tile.id);
  };

  function hoverChipStack(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || chipPointer.current) return;
    const { clientX, clientY } = event;
    const stack = scene.current?.pickBetStack(clientX, clientY);
    setStackHover(stack ? { bet: stack, x: clientX, y: clientY } : null);
  }
  // 回転中と精算中は、内訳を出さない。
  const showsStackHover =
    (state.phase === "betting" || state.phase === "locked" || state.phase === "result") &&
    !chipDragging &&
    !guideOpen &&
    !exchangeOpen;
  const hoveredBets =
    stackHover && showsStackHover
      ? state.bets.filter((value) => value.betId === stackHover.bet.id)
      : [];

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const selected = scene.current?.pick(event.clientX, event.clientY) ?? null;
    if (state.phase === "choosingNoble") {
      if (
        selected &&
        "noble" in selected &&
        nobleChoices.some(({ id }) => id === selected.noble.id)
      )
        selectNoble(selected.noble);
      return;
    }
    if (!ownAction || !selected) return;
    setHandPanel(null);
    if ("gem" in selected && selected.gem !== "wild") {
      const color = selected.gem;
      setSelection(selected);
      setGemSelection((before) => toggleGemTakeColor(before, color));
      openActionView("gems");
    } else if ("card" in selected || "deck" in selected) {
      setSelection(selected);
      setGemSelection(initialGemTakeSelection);
      setPayment({});
      openActionView("market");
    }
  }

  function openActionView(view: SplenderView) {
    if (!scene.current?.setManualView(view)) return;
    viewBeforeAction.current ??= currentView === "result" ? "table" : currentView;
    setView(view);
  }

  function closeActionPanel() {
    const previous = viewBeforeAction.current;
    viewBeforeAction.current = null;
    setSelection(null);
    setGemSelection(initialGemTakeSelection);
    setPayment({});
    if (previous && scene.current?.setManualView(previous)) setView(previous);
  }

  /** 置き場の山をつかむ。つかめたら、ボードへドラッグして置く。 */
  function startChipDrag(event: PointerEvent<HTMLDivElement>) {
    const payload = selectionPayload(chipSelection);
    if (
      !accepting ||
      !payload ||
      chipPointer.current ||
      !event.isPrimary ||
      !scene.current?.beginSelectedChipDrag(event.clientX, event.clientY)
    )
      return false;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    chipPointer.current = {
      id: event.pointerId,
      target: event.currentTarget,
      payload,
      selection: chipSelection,
    };
    setChipDragging(true);
    return true;
  }

  // ブラウザの自動再生制限のため、BET操作のときに、演出の音声を使えるようにする。
  function unlockAudio() {
    scene.current?.prepareSpinAudio();
    betAudio.current = unlockBetCloseAudio(betAudio.current);
    unlockResultAudio();
  }

  function addChip(chip: SelectedChip) {
    if (!accepting || chipPointer.current) return;
    unlockAudio();
    setChipSelection((current) => selectChip(current, chip, me.balance, assetLock));
  }

  function undoChip() {
    if (!accepting || chipPointer.current) return;
    if (chipSelection.length) setChipSelection(undoSelection(chipSelection));
    else send({ type: "undo" });
  }

  const committed = ownBets.reduce((sum, value) => sum + value.amount, 0);
  const assetLock = ownBets[0]?.asset;
  const chipAsset = selectionAsset(chipSelection) ?? assetLock ?? null;
  const coinSelection = selectedCoinValues(chipSelection);
  const gemOptions: BetChipOption[] = GEM_ASSETS.map((kind) => ({
    key: kind,
    label: "◆",
    name: GEM_CHIP_KINDS[kind].label,
    ariaLabel: `${GEM_CHIP_KINDS[kind].label}のチップを追加`,
    held: me.balance[kind],
    selected: selectedGemCount(chipSelection, kind),
    disabled: !canSelect(chipSelection, { kind }, me.balance, assetLock),
    chipStyle: { background: GEM_CHIP_KINDS[kind].color, borderStyle: "solid" },
    onAdd: () => addChip({ kind }),
  }));
  const onBetBoard = currentView === "board" || currentView === "table";
  const card = selection && "card" in selection ? selection.card : undefined;
  const noble = selection && "noble" in selection ? selection.noble : undefined;
  const deck = selection && "deck" in selection ? selection.deck : undefined;

  const marketCard = card && state.market.flat().find(({ id }) => id === card.id);

  const hand = splenderReservedHand(state, connecting);
  const openedSlot =
    handPanel && handPanel !== "upgrade"
      ? hand?.slots.find((slot) => slot?.card.id === handPanel.cardId)
      : undefined;
  const closeHandPanel = () => {
    setHandPanel(null);
    setPayment({});
  };
  const openHandPanel = (next: { cardId: string } | "upgrade") => {
    setPayment({});
    setHandPanel(next);
  };

  const buyCard = (cardId: string) =>
    send({ type: "action", action: { type: "buying", cardId, regularGems: payment } });

  return (
    <main
      className="splender-table-demo splender-live"
      data-view={currentView}
      ref={main}
      onPointerDown={unlockAudio}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelChipDrag();
      }}
    >
      {state.phase === "waiting" && (
        <SplenderWaitingPanel
          room={commonRoom}
          game={state}
          sceneReady={ready === "ready"}
          commonPending={commonPending}
          npcSettingsSynced={npcSettingsSynced}
          starting={starting}
          feedback={feedback}
          onStart={onStart}
          onSettings={onSettings}
          sendCommon={sendCommon}
          onInvite={() => onInvite?.()}
          onLeave={() => onLeave?.()}
          onReturn={() => onReturn?.()}
          returnAllowed={!!returnAllowed}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl}
          leaveError={leaveError}
        />
      )}
      <div
        className="splender-table-stage-wrap splender-ui"
        data-density={density}
        style={
          {
            "--splender-ui-unit": `${stageSize.width ? stageSize.width / (compact ? 1280 : 1920) : 1}px`,
          } as CSSProperties
        }
      >
        <div
          ref={host}
          className="splender-table-stage"
          aria-busy={ready === "loading"}
          onPointerDown={(event) => {
            if (event.button === 0 && startChipDrag(event)) return;
            pick(event);
          }}
          onPointerMove={hoverChipStack}
          onPointerLeave={() => setStackHover(null)}
        />
        {state.phase !== "waiting" && state.phase !== "finished" && (
          <>
            <SplenderStatusHud state={state} layout={statusLayout} compact={compact} />
            {showsPlayerList(currentView) && (
              <SplenderPlayerColumn state={state} layout={statusLayout} compact={compact} />
            )}
          </>
        )}
        {freeLimit > 0 && (
          <p className="splender-ui-free" role="status">
            {freeLimit.toLocaleString("ja-JP")} コインまでの行動が無料
          </p>
        )}
        {hand && !selection && !handPanel && (
          <SplenderReservedHand
            hand={hand}
            upgrade={splenderDiscountUpgrade(me, freeLimit)}
            onOpenCard={(cardId) => openHandPanel({ cardId })}
            onOpenUpgrade={() => openHandPanel("upgrade")}
          />
        )}
        {openedSlot && (
          <SplenderReservedPurchasePanel
            card={openedSlot.card}
            player={me}
            payment={payment}
            setPayment={setPayment}
            onBuy={() => buyCard(openedSlot.card.id)}
            onReturn={closeHandPanel}
          />
        )}
        {hand && handPanel === "upgrade" && (
          <SplenderDiscountUpgradePanel
            upgrade={splenderDiscountUpgrade(me, freeLimit)}
            player={me}
            onUpgrade={() => send({ type: "action", action: { type: "upgrading" } })}
            onReturn={closeHandPanel}
          />
        )}
        {ownAction && selection && "gem" in selection && (
          <SplenderGemPanel
            selection={gemSelection}
            balance={me.balance}
            freeLimit={freeLimit}
            onMode={(mode) => setGemSelection((before) => setGemTakeMode(before, mode))}
            onColor={(color) => setGemSelection((before) => toggleGemTakeColor(before, color))}
            onReturn={closeActionPanel}
            onTake={() =>
              send({
                type: "action",
                action: { type: "takingGems", colors: [...gemSelection.colors] },
              })
            }
          />
        )}
        {ownAction && marketCard && (
          <SplenderCardPanel
            card={marketCard}
            player={me}
            freeLimit={freeLimit}
            payment={payment}
            setPayment={setPayment}
            onReturn={closeActionPanel}
            onBuy={() => buyCard(marketCard.id)}
            onReserve={() =>
              send({ type: "action", action: { type: "reserving", cardId: marketCard.id } })
            }
          />
        )}
        {ownAction && deck !== undefined && (
          <SplenderDeckPanel
            level={deck}
            player={me}
            freeLimit={freeLimit}
            onReturn={closeActionPanel}
            onReserve={() => send({ type: "action", action: { type: "reserving", deck } })}
          />
        )}
        {ownNoble && nobleChoices.length > 0 && (
          <SplenderNoblePanel
            state={state}
            choices={nobleChoices}
            selected={noble}
            onSelect={selectNoble}
            onConfirm={(tile) => send({ type: "noble", nobleId: tile.id })}
          />
        )}
        {accepting && onBetBoard && (
          <section className="integrated-controls splender-bet-controls" aria-label="BETチップ">
            {bet && (
              <div className="integrated-bet">
                <b>{bet.label}</b>
                <span>
                  {bet.numbers.length} numbers · {withSplenderMultiplier(bet).multiplier}:1
                </span>
              </div>
            )}
            <BetAmountControls
              owner={state.me}
              held={me.balance.coin}
              denominations={DENOMINATIONS_FROM_FIVE}
              selection={coinSelection}
              locked={false}
              dragging={chipDragging}
              canUndo={chipSelection.length > 0 || ownBets.length > 0}
              hasSelection={chipSelection.length > 0}
              denominationsDisabled={chipAsset !== null && chipAsset !== "coin"}
              extraOptions={gemOptions}
              total={
                chipAsset !== null && chipAsset !== "coin"
                  ? {
                      label: "BET予定個数",
                      value: `${selectionAmount(chipSelection)}個`,
                    }
                  : undefined
              }
              onAdd={(value: ChipDenomination) => addChip({ kind: "coin", value })}
              onUndo={undoChip}
              onClear={() => setChipSelection([])}
              onExchange={() => {
                if (!chipDragging) setExchangeOpen(true);
              }}
              onGuide={() => setGuideOpen(true)}
            />
            <div className="splender-bet-confirm">
              <span role="status">
                {notice ||
                  (assetLock
                    ? `BET済み ${assetLabel(assetLock)} ${committed.toLocaleString("ja-JP")}`
                    : "BETなし")}
              </span>
              <button
                type="button"
                onClick={() => {
                  // 勝敗の演出の効果音のため、ROULETTE と同じく、BETを確定するときに音声を使えるようにする。
                  unlockAudio();
                  send({ type: "confirmBet" });
                }}
              >
                {ownBets.length ? "BET確定" : "NO BETを確定"}
              </button>
            </div>
          </section>
        )}
      </div>
      {ready !== "ready" && (
        <p className="splender-table-load" role="status">
          {ready === "loading" ? "専用室を読み込み中" : "専用室を表示できませんでした。"}
        </p>
      )}
      {currentView === "wheel" && (
        <BetOutcomePanel
          bets={splenderBoardChips(ownBets)}
          owner={state.me}
          variant="jewelry"
          plan={splenderPlan}
          asset={assetLock && assetLock !== "coin" ? assetLabel(assetLock) : undefined}
          unit={assetLock && assetLock !== "coin" ? "個" : ""}
        />
      )}
      <nav className="integrated-focus" aria-label="表示操作">
        <button
          type="button"
          onClick={() =>
            void (
              document.fullscreenElement
                ? document.exitFullscreen()
                : main.current?.requestFullscreen()
            )?.catch(() => {})
          }
        >
          全画面
        </button>
      </nav>
      {state.phase !== "waiting" && (
        <section className="splender-table-tools" aria-label="SPLENDER ROULETTEの操作">
          {state.phase === "invalid" && <p>プレイヤーが退出したため、対戦は無効になりました。</p>}
          {(connecting || feedback || marketError) && (
            <p role="status">
              {connecting ? "再接続しています。" : feedback || "カード市場を更新できませんでした。"}
            </p>
          )}
        </section>
      )}
      {state.phase === "locked" && (
        <NoMoreBets key={`${state.gameId}-${state.round}`} context={betAudio.current} />
      )}
      {state.phase === "result" && state.pocket !== null && (
        <ResultReveal key={`${state.gameId}-${state.round}`} number={state.pocket} />
      )}
      {resultRows && (
        <SplenderMatchOutcome
          key={state.finishedAt ?? state.gameId}
          rows={resultRows}
          owner={state.me}
          isHost={commonRoom.role === "host"}
          finishedAt={state.finishedAt}
          audio={betAudio.current}
          onVictory={showVictory}
          onReturnToWaiting={() => onReturn?.()}
          returnStatus={commonFeedback || feedback}
          returnPending={commonPending}
          onRematch={state.host === state.me ? () => send({ type: "rematch" }) : undefined}
          rematchDisabled={commonPending || connecting || state.players.length < 2}
        />
      )}
      {state.phase !== "waiting" && state.phase !== "finished" && (
        <PayoutSummaryPresentation
          gemImage={gemAssetImage}
          data={payoutSummary.data?.id.startsWith(`${state.gameId}:`) ? payoutSummary.data : null}
        />
      )}
      {guideOpen && accepting && (
        <BetGuide
          variant="jewelry"
          adjustBet={withSplenderMultiplier}
          extraNote={<SplenderBetGuideNote />}
          onClose={() => setGuideOpen(false)}
        />
      )}
      {exchangeOpen && accepting && (
        <ChipExchangeDialog
          key={state.me}
          owner={state.me}
          held={me.balance.coin}
          selection={coinSelection}
          assets={purseTotal(me.balance.coin) + (assetLock === "coin" ? committed : 0)}
          pending={false}
          onDismiss={() => setExchangeOpen(false)}
          onExchange={(order) => send({ type: "exchange", ...order })}
        />
      )}
      {stackHover && hoveredBets.length > 0 && (
        <BetStackTooltip hover={stackHover} chips={hoveredBets} summarize={summarizeSplenderBets} />
      )}
      <SplenderPhaseAnnounce item={announcement} audio={betAudio} />
      {ready === "error" ? (
        <WebglErrorScreen key="unavailable" kind="unavailable" />
      ) : (
        interrupted && <WebglErrorScreen key="interrupted" kind="interrupted" />
      )}
    </main>
  );
}
