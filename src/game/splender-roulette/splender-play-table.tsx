import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  SPLENDER_GEMS,
  SPLENDER_ASSETS,
  type SplenderBetPayload,
  type SplenderGemAsset,
  PURCHASE_COINS,
  RESERVE_COINS,
  TAKE_GEMS_COINS,
  UPGRADE_COINS,
  type SplenderAsset,
  type SplenderCommand,
  type SplenderPublicState,
  type SplenderSettings,
} from "../../../shared/splender-roulette.ts";
import { purseTotal } from "../../../shared/chip-purse.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import type { ChipDenomination } from "../state/chip-model.ts";
import {
  BetAmountControls,
  type BetChipOption,
} from "../presentation/bet-amount-controls.tsx";
import { ChipExchangeDialog } from "../presentation/chip-exchange-dialog.tsx";
import { unlockBetCloseAudio } from "../presentation/no-more-bets.tsx";
import {
  canDropOn,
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
import { pocketLabel } from "../../../shared/roulette.ts";
import type { WheelPhysicsState } from "../wheel/wheel-physics.ts";
import type { RouletteBet } from "../board/board-model.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { DEMO_PHASES, type SplenderView } from "./table-camera.ts";
import { LIVE_CAMERA_PHASES } from "./live-camera-phases.ts";
import { SplenderTableScene, type TableHit } from "./table-scene.ts";
import { SplenderWaitingPanel } from "./splender-waiting-panel.tsx";
import { NOBLE_PORTRAIT_LABELS } from "./noble-artwork.ts";
import type { CardFace, CardGemKind, CardLevel } from "./card-artwork.ts";
import "../../styles/splender-game.css";
import "../../styles/splender-table-demo.css";

export type Frame = { gameId: string; round: number; state: WheelPhysicsState };
const GEM_ASSETS = SPLENDER_ASSETS.filter(
  (asset): asset is SplenderGemAsset => asset !== "coin",
);
const assetLabel = (asset: SplenderAsset) =>
  asset === "coin" ? "コイン" : GEM_CHIP_KINDS[asset].label;
const amountLabel = (amount: number | string) =>
  Number(amount).toLocaleString("ja-JP");
/** 資産の保有量。コインは額面の合計、宝石は個数。 */
const balanceOf = (
  balance: SplenderPublicState["players"][number]["balance"],
  asset: SplenderAsset,
) => (asset === "coin" ? purseTotal(balance.coin) : balance[asset]);
export function SplenderPlayTable({
  state,
  room = true,
  frame,
  incoming,
  send,
  connecting,
  feedback,
  phaseLabel,
  onInvite,
  onLeave,
  onReturn,
  returnAllowed,
  onSceneStatus,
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
  frame: RefObject<Frame | null>;
  incoming: RefObject<(frame: Frame) => void>;
  send: (command: SplenderCommand) => boolean;
  connecting: boolean;
  feedback: string;
  phaseLabel: string;
  onInvite?: () => void;
  onLeave?: () => void;
  onReturn?: () => void;
  returnAllowed?: boolean;
  onSceneStatus?: (status: "ready" | "error") => void;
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
  const scene = useRef<SplenderTableScene | null>(null);
  const chipPointer = useRef<{
    id: number;
    target: HTMLElement;
    payload: SplenderBetPayload;
    selection: ChipSelection;
  } | null>(null);
  const betAudio = useRef<AudioContext | null>(null);
  const firstFrame = useRef<number | null>(null);
  const [ready, setReady] = useState<"loading" | "ready" | "error">("loading");
  const [marketError, setMarketError] = useState(false);
  const [chipSelection, setChipSelection] = useState<ChipSelection>([]);
  const [chipDragging, setChipDragging] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const cancelChipDrag = useCallback(() => {
    const active = chipPointer.current;
    if (!active) return;
    chipPointer.current = null;
    if (active.target.hasPointerCapture(active.id))
      active.target.releasePointerCapture(active.id);
    setChipDragging(false);
    scene.current?.cancelSelectedChipDrag();
  }, []);
  const [selection, setSelection] = useState<TableHit>(null);
  const [currentView, setView] = useState<SplenderView | "result">("table");
  const [bet, setBet] = useState<RouletteBet | null>(null);
  const [gems, setGems] = useState<CardGemKind[]>([]);
  const [gemCount, setGemCount] = useState(3);
  const [payment, setPayment] = useState<Partial<Record<CardGemKind, number>>>(
    {},
  );
  const [clock, setClock] = useState(Date.now);
  const preview = LIVE_CAMERA_PHASES[state.phase];
  const me = state.players.find((player) => player.id === state.me)!;
  const ownBets = state.bets.filter((bet) => bet.owner === state.me);
  const accepting = !connecting && state.phase === "betting" && !me.ready;
  const ownAction =
    !connecting && state.phase === "choosing" && state.active === state.me;
  const ownNoble =
    !connecting && state.phase === "choosingNoble" && state.active === state.me;
  const marketKey = [
    ...state.market.flat().map(({ id }) => id),
    ...state.nobles.map((tile) => tile?.id ?? ""),
  ].join("|");
  const betKey = state.bets
    .map(({ id, amount }) => id + ":" + amount)
    .join("|");
  const initial = useRef({ cards: state.market, nobles: state.nobles });
  const loadedMarket = useRef(marketKey);
  const placedMarkers = useRef<string | null>(null);
  const offset = useMemo(
    () => state.serverTime - Date.now(),
    [state.serverTime],
  );

  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    let instance: SplenderTableScene;
    try {
      instance = new SplenderTableScene(
        host.current,
        initial.current,
        () => {},
        setBet,
        room,
        true,
      );
      scene.current = instance;
      void instance.ready
        .then(() => {
          if (alive) {
            setReady("ready");
            onSceneStatus?.("ready");
          }
        })
        .catch(() => {
          if (alive) {
            setReady("error");
            onSceneStatus?.("error");
          }
        });
    } catch {
      setReady("error");
      return;
    }
    return () => {
      alive = false;
      scene.current = null;
      instance.dispose();
    };
  }, [onSceneStatus, room]);

  useEffect(() => {
    if (ready === "ready")
      scene.current?.showSelectedChips(
        chipSelection,
        state.me,
        betAudio.current,
      );
  }, [ready, chipSelection, state.me]);
  useEffect(() => {
    if (accepting) return;
    cancelChipDrag();
    setChipSelection([]);
    setExchangeOpen(false);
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
      const overUi = !host.current?.contains(
        document.elementFromPoint(clientX, clientY),
      );
      const target = scene.current?.dropSelectedChipDrag(
        clientX,
        clientY,
        !overUi,
      );
      if (!target) return;
      if (!canDropOn(active.selection, target)) {
        setNotice("万能宝石は外側の賭けに使えません。");
        return;
      }
      setNotice("");
      if (send({ type: "place", betId: target.id, bet: active.payload }))
        setChipSelection([]);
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
  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 200);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    if (ready !== "ready" || loadedMarket.current === marketKey) return;
    loadedMarket.current = marketKey;
    let alive = true;
    void scene.current
      ?.updateMarket({ cards: state.market, nobles: state.nobles })
      .catch(() => {
        if (alive) setMarketError(true);
      });
    return () => {
      alive = false;
    };
  }, [ready, marketKey, state.market, state.nobles]);

  useEffect(() => {
    const instance = scene.current;
    if (!instance || ready !== "ready") return;
    cancelChipDrag();
    setSelection(null);
    setGems([]);
    setPayment({});
    instance.setPhase(preview);
    instance.selectNoble(null);
    if (state.phase === "choosingNoble") {
      instance.setManualView("nobles");
      setView("nobles");
    } else setView(DEMO_PHASES[preview].focus);
    if (state.phase === "betting" && firstFrame.current !== state.round) {
      firstFrame.current = state.round;
      instance.resetOnlineWheel();
    }
  }, [ready, state.phase, state.round, preview]);

  useEffect(() => {
    if (ready !== "ready") return;
    const update = (message: Frame) => {
      if (message.gameId === state.gameId && message.round === state.round)
        scene.current?.receiveWheel(message.state);
    };
    incoming.current = update;
    if (
      frame.current &&
      (state.phase === "spinning" || state.phase === "result")
    )
      update(frame.current);
    return () => {
      incoming.current = () => {};
    };
  }, [frame, incoming, ready, state.gameId, state.round, state.phase]);

  useEffect(() => {
    if (ready !== "ready") return;
    const shown = [
      "betting",
      "locked",
      "spinning",
      "result",
      "payout",
    ].includes(state.phase);
    const next = shown ? betKey : "";
    if (next === placedMarkers.current) return;
    placedMarkers.current = next;
    const chips = shown
      ? state.bets.map(({ id, owner, betId, asset }) => ({
          id,
          owner,
          betId,
          kind: asset,
          amount: 1,
        }))
      : [];
    scene.current?.setPlacedChips(chips);
    // Amounts are shown in the ledger. A 3D marker represents one placement, including large wagers.
  }, [ready, betKey, state.bets, state.phase]);

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const selected = scene.current?.pick(event.clientX, event.clientY) ?? null;
    setSelection(selected);
    setPayment({});
    if (selected && "gem" in selected && selected.gem !== "wild" && ownAction)
      toggleGem(selected.gem);
    if (selected && "noble" in selected)
      scene.current?.selectNoble(selected.noble.id);
  }

  function toggleGem(color: CardGemKind) {
    setGems((before) =>
      before.includes(color)
        ? before.filter((item) => item !== color)
        : gemCount === 1
          ? [color]
          : before.length < 3
            ? [...before, color]
            : before,
    );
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

  function addChip(chip: SelectedChip) {
    if (!accepting || chipPointer.current) return;
    betAudio.current = unlockBetCloseAudio(betAudio.current);
    setChipSelection((current) =>
      selectChip(current, chip, me.balance, assetLock),
    );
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
  const closed = state.phase === "finished" || state.phase === "invalid";
  const number =
    state.deadline === null
      ? null
      : Math.max(0, Math.ceil((state.deadline - clock - offset) / 1000));

  function selectCard(value: CardFace) {
    setSelection({ card: value });
    setPayment({});
  }

  function reserve(level: CardLevel) {
    send({ type: "action", action: { type: "reserving", deck: level } });
  }

  return (
    <main
      className="splender-table-demo splender-live"
      ref={main}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelChipDrag();
      }}
    >
      {state.phase !== "waiting" && (
        <nav className="splender-room-actions" aria-label="共通ルーム操作">
          {returnAllowed && (
            <button type="button" onClick={onReturn}>
              ゲーム選択へ戻る
            </button>
          )}
          {/* <button type="button" onClick={onInvite}>
            部屋に招待
          </button> */}
          {/* <button type="button" onClick={onLeave}>
            退出
          </button> */}
        </nav>
      )}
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
      <div className="splender-table-stage-wrap">
        <div
          ref={host}
          className="splender-table-stage"
          aria-busy={ready === "loading"}
          onPointerDown={(event) => {
            if (event.button === 0 && startChipDrag(event)) return;
            pick(event);
          }}
        />
        {accepting && onBetBoard && (
          <section
            className="integrated-controls splender-bet-controls"
            aria-label="BETチップ"
          >
            {bet && (
              <div className="integrated-bet">
                <b>{bet.label}</b>
                <span>
                  {bet.numbers.length} numbers · {bet.multiplier}:1
                </span>
              </div>
            )}
            <BetAmountControls
              owner={state.me}
              held={me.balance.coin}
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
              onAdd={(value: ChipDenomination) =>
                addChip({ kind: "coin", value })
              }
              onUndo={undoChip}
              onClear={() => setChipSelection([])}
              onExchange={() => {
                if (!chipDragging) setExchangeOpen(true);
              }}
            />
            <div className="splender-bet-confirm">
              <span role="status">
                {notice ||
                  (assetLock
                    ? `BET済み ${assetLabel(assetLock)} ${committed.toLocaleString("ja-JP")}`
                    : "BETなし")}
              </span>
              <button type="button" onClick={() => send({ type: "confirm" })}>
                {ownBets.length ? "BET確定" : "NO BETを確定"}
              </button>
            </div>
          </section>
        )}
      </div>
      {ready !== "ready" && (
        <p className="splender-table-load" role="status">
          {ready === "loading"
            ? "専用室を読み込み中"
            : "専用室を表示できませんでした。"}
        </p>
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
        <section
          className="splender-table-tools"
          aria-label="SPLENDER ROULETTEの操作"
        >
          <div className="splender-table-controls">
            <span role="status">
              {state.round}ラウンド · {phaseLabel}
              {state.active
                ? " · " +
                  (state.players.find(({ id }) => id === state.active)?.name ??
                    "")
                : ""}
              {state.pocket !== null && ` · 出目 ${pocketLabel(state.pocket)}`}
            </span>
            {/* {number !== null && (
              <span aria-label="残り時間">残り {number} 秒</span>
            )} */}
            <span>
              {me.points} / {state.settings.target} pt
            </span>
            {closed && state.host === state.me && (
              <button type="button" onClick={() => send({ type: "rematch" })}>
                再戦
              </button>
            )}
          </div>
          <details className="splender-live-balances">
            <summary>プレイヤーの公開情報と自分の資産</summary>
            <ul>
              {state.players.map((player) => (
                <li key={player.id}>
                  <strong>
                    {player.name} · {player.points} pt
                    {!player.connected && " · 切断中"}
                  </strong>
                  {" · "}
                  {SPLENDER_ASSETS.map(
                    (kind) =>
                      `${assetLabel(kind)} ${amountLabel(balanceOf(player.balance, kind))}`,
                  ).join("、")}
                  {" · "}累計BET換算 {amountLabel(player.totalBet)} · 割引{" "}
                  {player.discountStage + 1}個／枚
                  {" · 所有カード "}
                  {SPLENDER_GEMS.map(
                    (kind) =>
                      `${assetLabel(kind)} ${player.owned.filter(({ discount }) => discount === kind).length}枚`,
                  ).join("、")}
                  {player.owned.length > 0 && (
                    <details>
                      <summary>所有カードの詳細</summary>
                      <ul>
                        {player.owned.map((owned) => (
                          <li key={owned.id}>
                            Lv{owned.level} · {owned.points}pt · 割引{" "}
                            {assetLabel(owned.discount)}
                            {" · "}
                            {owned.coinCost.toLocaleString("ja-JP")}コイン
                            {SPLENDER_GEMS.filter(
                              (color) => owned.gemCost[color],
                            )
                              .map(
                                (color) =>
                                  ` · ${assetLabel(color)} ${owned.gemCost[color]}個`,
                              )
                              .join("")}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {player.reserved
                    .map((reservation) =>
                      "card" in reservation
                        ? ` · 予約 Lv${reservation.card.level} ${reservation.card.points}pt ${assetLabel(reservation.card.discount)} ${SPLENDER_GEMS.filter(
                            (color) => reservation.card.gemCost[color],
                          )
                            .map(
                              (color) =>
                                assetLabel(color) +
                                " " +
                                reservation.card.gemCost[color],
                            )
                            .join("、")}`
                        : ` · 非公開予約 Lv${reservation.level}`,
                    )
                    .join("")}
                </li>
              ))}
            </ul>
            <p>
              自分の救済判定 {state.mine.rescueStreak}ラウンド
              {state.mine.rescues.map(
                ({ round, coins }) =>
                  ` · ラウンド${round}で ${coins.toLocaleString("ja-JP")}コイン`,
              )}
            </p>
          </details>
          {ownAction && (
            <div className="splender-table-controls">
              <label>
                宝石獲得{" "}
                <select
                  value={gemCount}
                  onChange={(event) => {
                    setGemCount(Number(event.target.value));
                    setGems([]);
                  }}
                >
                  <option value={3}>異なる3色を各5個</option>
                  <option value={1}>同じ色を10個</option>
                </select>
              </label>
              {SPLENDER_GEMS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={gems.includes(kind)}
                  onClick={() => toggleGem(kind)}
                >
                  {assetLabel(kind)}
                </button>
              ))}
              <button
                type="button"
                disabled={
                  gems.length !== gemCount ||
                  purseTotal(me.balance.coin) < TAKE_GEMS_COINS
                }
                onClick={() =>
                  send({
                    type: "action",
                    action: { type: "takingGems", colors: gems },
                  })
                }
              >
                250コインで獲得
              </button>
              {[1, 2, 3].map((level) => (
                <button
                  type="button"
                  key={level}
                  disabled={
                    me.reserved.length >= 3 ||
                    purseTotal(me.balance.coin) <
                      RESERVE_COINS[level as CardLevel]
                  }
                  onClick={() => reserve(level as CardLevel)}
                >
                  Lv{level}の山札を予約
                </button>
              ))}
              <button
                type="button"
                disabled={
                  UPGRADE_COINS[me.discountStage] === undefined ||
                  purseTotal(me.balance.coin) < UPGRADE_COINS[me.discountStage]
                }
                onClick={() =>
                  send({ type: "action", action: { type: "upgrading" } })
                }
              >
                割引強化
                {UPGRADE_COINS[me.discountStage]
                  ? ` ${UPGRADE_COINS[me.discountStage].toLocaleString("ja-JP")}コイン`
                  : ""}
              </button>
              {me.reserved.map(
                (entry) =>
                  "card" in entry && (
                    <button
                      key={entry.card.id}
                      type="button"
                      onClick={() => selectCard(entry.card)}
                    >
                      予約 Lv{entry.card.level} · {entry.card.points}pt
                    </button>
                  ),
              )}
            </div>
          )}
          {card && (
            <CardDetails
              card={card}
              state={state}
              ownAction={ownAction}
              payment={payment}
              setPayment={setPayment}
              send={send}
            />
          )}
          {deck && (
            <p>
              Lv{deck}の山札 · 予約費{" "}
              {RESERVE_COINS[deck].toLocaleString("ja-JP")}コイン
            </p>
          )}
          {noble && (
            <p>
              {NOBLE_PORTRAIT_LABELS[noble.portrait]} · 勝利点 {noble.points} ·
              {noble.requirements
                .map(({ kind, cards }) => ` ${assetLabel(kind)} ${cards}枚`)
                .join("、")}
              {ownNoble && state.mine.nobleChoices.includes(noble.id) && (
                <button
                  type="button"
                  onClick={() => send({ type: "noble", nobleId: noble.id })}
                >
                  この貴族を獲得
                </button>
              )}
            </p>
          )}
          {ownNoble && (
            <div className="splender-table-controls">
              {state.nobles.map(
                (tile) =>
                  tile &&
                  state.mine.nobleChoices.includes(tile.id) && (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => send({ type: "noble", nobleId: tile.id })}
                    >
                      {NOBLE_PORTRAIT_LABELS[tile.portrait]}を獲得
                    </button>
                  ),
              )}
            </div>
          )}
          {state.settlements.length > 0 && (
            <details open>
              <summary>今回のBETと配当</summary>
              <ul>
                {state.settlements.map((item) => (
                  <li key={item.owner}>
                    {state.players.find(({ id }) => id === item.owner)?.name} ·{" "}
                    {assetLabel(item.asset)} · BET {amountLabel(item.stake)} ·
                    配当 {amountLabel(item.payout)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {state.ranks && (
            <ol aria-label="試合結果">
              {state.ranks.map(({ id, rank }) => (
                <li key={id} value={rank}>
                  {state.players.find((player) => player.id === id)?.name}
                </li>
              ))}
            </ol>
          )}
          {state.phase === "invalid" && (
            <p>プレイヤーが退出したため、対戦は無効になりました。</p>
          )}
          {(connecting || feedback || marketError) && (
            <p role="status">
              {connecting
                ? "再接続しています。"
                : feedback || "カード市場を更新できませんでした。"}
            </p>
          )}
        </section>
      )}
      {exchangeOpen && accepting && (
        <ChipExchangeDialog
          key={state.me}
          owner={state.me}
          held={me.balance.coin}
          selection={coinSelection}
          assets={
            purseTotal(me.balance.coin) + (assetLock === "coin" ? committed : 0)
          }
          pending={false}
          onDismiss={() => setExchangeOpen(false)}
          onExchange={(order) => send({ type: "exchange", ...order })}
        />
      )}
    </main>
  );
}

function CardDetails({
  card,
  state,
  ownAction,
  payment,
  setPayment,
  send,
}: {
  card: CardFace;
  state: SplenderPublicState;
  ownAction: boolean;
  payment: Partial<Record<CardGemKind, number>>;
  setPayment: (value: Partial<Record<CardGemKind, number>>) => void;
  send: (command: SplenderCommand) => boolean;
}) {
  const me = state.players.find((player) => player.id === state.me)!;
  const reserved = me.reserved.some(
    (entry) => "card" in entry && entry.card.id === card.id,
  );
  const live = reserved || state.market.flat().some(({ id }) => id === card.id);
  const coin = reserved ? 0 : PURCHASE_COINS[card.level];
  const needs = SPLENDER_GEMS.map((kind) => ({
    kind,
    base: card.gemCost[kind] ?? 0,
    discounted: Math.max(
      0,
      (card.gemCost[kind] ?? 0) -
        me.owned.filter((owned) => owned.discount === kind).length *
          (me.discountStage + 1),
    ),
  }));
  const regular = needs.map(({ kind, discounted }) => ({
    kind,
    count: payment[kind] ?? Math.min(discounted, Number(me.balance[kind])),
  }));
  const wild = needs.reduce(
    (total, { discounted }, index) => total + discounted - regular[index].count,
    0,
  );
  const valid =
    Number.isSafeInteger(wild) &&
    wild >= 0 &&
    wild <= me.balance.wild &&
    regular.every(
      ({ kind, count }, index) =>
        Number.isSafeInteger(count) &&
        count >= 0 &&
        count <= needs[index].discounted &&
        count <= me.balance[kind],
    );
  return (
    <div className="splender-table-controls">
      <span>
        Lv{card.level} · {card.points}pt · 割引 {assetLabel(card.discount)} ·{" "}
        {coin.toLocaleString("ja-JP")}コイン
      </span>
      {needs
        .filter(({ base }) => base > 0)
        .map(({ kind, base, discounted }) => (
          <label key={kind}>
            {assetLabel(kind)} {base} → {discounted}
            {ownAction && discounted > 0 && (
              <input
                type="number"
                min={0}
                max={Math.min(discounted, Number(me.balance[kind]))}
                aria-label={assetLabel(kind) + "で支払う個数"}
                value={
                  payment[kind] ??
                  Math.min(discounted, Number(me.balance[kind]))
                }
                onChange={(event) =>
                  setPayment({ ...payment, [kind]: Number(event.target.value) })
                }
              />
            )}
          </label>
        ))}
      {ownAction && (
        <>
          <span>万能宝石 {wild}個</span>
          <button
            type="button"
            disabled={!live || !valid || purseTotal(me.balance.coin) < coin}
            onClick={() =>
              send({
                type: "action",
                action: {
                  type: "buying",
                  cardId: card.id,
                  regularGems: payment,
                },
              })
            }
          >
            購入
          </button>
          {!reserved && (
            <button
              type="button"
              disabled={
                !live ||
                me.reserved.length >= 3 ||
                purseTotal(me.balance.coin) < RESERVE_COINS[card.level]
              }
              onClick={() =>
                send({
                  type: "action",
                  action: { type: "reserving", cardId: card.id },
                })
              }
            >
              予約 {RESERVE_COINS[card.level].toLocaleString("ja-JP")}コイン
            </button>
          )}
        </>
      )}
    </div>
  );
}
