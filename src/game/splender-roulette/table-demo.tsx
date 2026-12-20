import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import "../../styles/splender-table-demo.css";
import { betKindName, type RouletteBet } from "../board/board-model.ts";
import { addBetChip, undoBetChip } from "../state/board-bets.ts";
import { CARD_GEM_ORDER } from "./card-artwork.ts";
import { GEM_CHIP_KINDS, GEM_CHIP_ORDER } from "./gem-chip.ts";
import { NOBLE_PORTRAIT_LABELS } from "./noble-artwork.ts";
import { sampleTableAssets, type TableChipKind } from "./table-market.ts";
import { SplenderTableScene, type TableHit, type TablePlacedChip } from "./table-scene.ts";
import {
  canSwitchTableView,
  DEMO_PHASES,
  SPLENDER_VIEWS,
  type SplenderView,
  type TablePreviewPhase,
} from "./table-camera.ts";

const CHIP_LABELS = {
  coin: "コイン",
  emerald: GEM_CHIP_KINDS.emerald.label,
  diamond: GEM_CHIP_KINDS.diamond.label,
  sapphire: GEM_CHIP_KINDS.sapphire.label,
  onyx: GEM_CHIP_KINDS.onyx.label,
  ruby: GEM_CHIP_KINDS.ruby.label,
  wild: GEM_CHIP_KINDS.wild.label,
};
const CHIP_CHOICES: readonly TableChipKind[] = [...GEM_CHIP_ORDER, "coin"];
const PHASE_KEYS = Object.keys(DEMO_PHASES) as TablePreviewPhase[];
type View = SplenderView | "result";

export default function SplenderTableDemo({ room = false }: { room?: boolean }) {
  const main = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<SplenderTableScene | null>(null);
  const drag = useRef<{ id: number; kind: TableChipKind } | null>(null);
  const deadline = useRef<number | null>(null);
  const nextId = useRef(1);
  const [ready, setReady] = useState<"loading" | "ready" | "error">("loading");
  const [phase, setPhase] = useState<TablePreviewPhase>("waiting");
  const [actor, setActor] = useState<"self" | "other">("self");
  const [view, setView] = useState<View>("table");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [kind, setKind] = useState<TableChipKind>("emerald");
  const [chips, setChips] = useState<readonly TablePlacedChip[]>([]);
  const [hit, setHit] = useState<TableHit>(null);
  const [bet, setBet] = useState<RouletteBet | null>(null);
  const [hover, setHover] = useState<RouletteBet | null>(null);
  const [result, setResult] = useState<number | null>(null);
  const accepting = phase === "betting" && (remaining ?? 0) > 0;
  const marking = hover ?? bet;
  const onBoard = view === "table" || view === "board";

  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    let scene: SplenderTableScene;
    try {
      scene = new SplenderTableScene(
        host.current,
        sampleTableAssets(),
        (value) => setResult(value.result),
        setHover,
        room,
      );
      preview.current = scene;
      void scene.ready
        .then(() => {
          if (alive) setReady("ready");
        })
        .catch(() => {
          if (alive) setReady("error");
        });
    } catch {
      setReady("error");
      return;
    }
    return () => {
      alive = false;
      preview.current = null;
      scene.dispose();
    };
  }, [room]);

  useEffect(() => {
    preview.current?.setPlacedChips(chips);
  }, [chips]);
  useEffect(() => {
    if (phase !== "betting") return;
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil(((deadline.current ?? Date.now()) - Date.now()) / 1000)));
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  function cancelDrag() {
    if (!drag.current) return;
    drag.current = null;
    preview.current?.cancelBet();
  }

  function changePhase(next: TablePreviewPhase) {
    cancelDrag();
    const end = next === "betting" ? Date.now() + 30000 : null;
    deadline.current = end;
    setRemaining(end === null ? null : 30);
    setPhase(next);
    setView(DEMO_PHASES[next].focus);
    setHit(null);
    setBet(null);
    preview.current?.selectNoble(null);
    preview.current?.setPhase(next);
  }

  function changeView(next: SplenderView) {
    if (preview.current?.setManualView(next)) {
      cancelDrag();
      setView(next);
      setHit(null);
    }
  }

  function canAcceptNow() {
    return phase === "betting" && deadline.current !== null && Date.now() < deadline.current;
  }

  function addChip(betId: string, chip: TableChipKind) {
    if (!canAcceptNow()) return;
    const id = `table-chip-${nextId.current++}`;
    setChips((previous) => {
      const updated = addBetChip(
        previous,
        { playerId: "red", betId, chipId: id, amount: 1 },
        true,
        "jewelry",
      );
      const placed = updated.length > previous.length ? updated.at(-1) : undefined;
      return placed ? [...previous, { ...placed, kind: chip }] : previous;
    });
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, kind: TableChipKind) {
    if (
      event.button !== 0 ||
      !event.isPrimary ||
      !canAcceptNow() ||
      !preview.current?.beginBet(kind)
    )
      return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, kind };
    setKind(kind);
  }

  function drop(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    drag.current = null;
    const target = preview.current?.placeBet(event.clientX, event.clientY, canAcceptNow());
    if (target) {
      setBet(target);
      addChip(target.id, active.kind);
    }
  }

  function undo() {
    if (!canAcceptNow()) return;
    setChips((previous) => {
      const ids = new Set(undoBetChip(previous).map(({ id }) => id));
      return previous.filter(({ id }) => ids.has(id));
    });
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || ready !== "ready") return;
    const found = preview.current?.pick(event.clientX, event.clientY) ?? null;
    if (found && "gem" in found) setKind(found.gem);
    if (found && "bet" in found) setBet(found.bet);
    if (found && "noble" in found) {
      preview.current?.selectNoble(phase === "choosing" ? found.noble.id : null);
    } else {
      preview.current?.selectNoble(null);
    }
    setHit(found);
  }

  async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (main.current) await main.current.requestFullscreen();
  }

  return (
    <main
      className="splender-table-demo"
      ref={main}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelDrag();
      }}
    >
      <div
        className="splender-table-stage"
        ref={host}
        onPointerDown={pick}
        aria-busy={ready === "loading"}
      />
      {ready !== "ready" && (
        <p className="splender-table-load" role="status">
          {ready === "loading"
            ? "専用卓を読み込み中"
            : room
              ? "専用室を読み込めませんでした"
              : "専用卓を読み込めませんでした"}
        </p>
      )}
      <nav className="integrated-focus" aria-label="専用卓のカメラ視点">
        {canSwitchTableView(phase) &&
          (Object.entries(SPLENDER_VIEWS) as [SplenderView, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={view === key ? "active" : undefined}
              aria-pressed={view === key}
              disabled={ready !== "ready"}
              onClick={() => changeView(key)}
            >
              {label}
            </button>
          ))}
        <button type="button" onClick={() => void fullscreen().catch(() => {})}>
          全画面
        </button>
      </nav>
      <section className="splender-table-tools" aria-label="専用卓のデモ操作">
        <div className="splender-table-controls">
          <label>
            プレイヤー{" "}
            <select
              value={actor}
              onChange={(event) => setActor(event.target.value === "other" ? "other" : "self")}
            >
              <option value="self">自分</option>
              <option value="other">他のプレイヤー</option>
            </select>
          </label>
          <label>
            デモ用イベント{" "}
            <select
              value={phase}
              disabled={ready !== "ready"}
              onChange={(event) => changePhase(event.target.value as TablePreviewPhase)}
            >
              {PHASE_KEYS.map((key) => (
                <option key={key} value={key}>
                  {DEMO_PHASES[key].label}
                </option>
              ))}
            </select>
          </label>
          <span role="status">
            {actor === "self" ? "自分" : "他のプレイヤー"} · {DEMO_PHASES[phase].label}
            {phase === "result" && result !== null ? ` · 出目 ${result}` : ""}
          </span>
          {remaining !== null && <span aria-label="残り受付時間">残り {remaining} 秒</span>}
        </div>
        {accepting && (
          <div className="splender-table-controls" role="group" aria-label="BET用チップ">
            {CHIP_CHOICES.map((chip) => (
              <button
                key={chip}
                type="button"
                aria-pressed={kind === chip}
                style={
                  {
                    "--table-chip-color": chip === "coin" ? "#c08452" : GEM_CHIP_KINDS[chip].color,
                  } as CSSProperties
                }
                onClick={() => setKind(chip)}
                onPointerDown={(event) => startDrag(event, chip)}
                onPointerMove={(event) => {
                  if (drag.current?.id === event.pointerId)
                    preview.current?.previewBet(event.clientX, event.clientY);
                }}
                onPointerUp={drop}
                onPointerCancel={cancelDrag}
                onLostPointerCapture={cancelDrag}
              >
                <i aria-hidden="true" />
                {CHIP_LABELS[chip]}
              </button>
            ))}
            <button
              type="button"
              disabled={!bet || !onBoard}
              onClick={() => {
                if (bet) addChip(bet.id, kind);
              }}
            >
              配置
            </button>
            <button type="button" disabled={!chips.length} onClick={undo}>
              取り消す
            </button>
            <span role="status">
              {marking ? `${betKindName(marking)} ${marking.label} · ` : ""}合計 {chips.length} 枚
            </span>
          </div>
        )}
        {hit && "card" in hit && (
          <p className="splender-table-readout">
            Lv {hit.card.level} · 勝利点 {hit.card.points} · 割引{" "}
            {GEM_CHIP_KINDS[hit.card.discount].label} ·
            {CARD_GEM_ORDER.flatMap((gem) =>
              hit.card.gemCost[gem]
                ? [` ${GEM_CHIP_KINDS[gem].label} ${hit.card.gemCost[gem]}`]
                : [],
            ).join("、")}
            {" · コイン "}
            {hit.card.coinCost.toLocaleString("ja-JP")}
          </p>
        )}
        {hit && "noble" in hit && (
          <p className="splender-table-readout">
            {NOBLE_PORTRAIT_LABELS[hit.noble.portrait]} · 勝利点 {hit.noble.points} ·
            {hit.noble.requirements
              .map(({ kind, cards }) => ` ${GEM_CHIP_KINDS[kind].label} ${cards}枚`)
              .join("、")}
          </p>
        )}
        {hit && "gem" in hit && (
          <p className="splender-table-readout">{GEM_CHIP_KINDS[hit.gem].label}</p>
        )}
      </section>
    </main>
  );
}
