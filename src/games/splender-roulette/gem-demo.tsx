import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import "../../styles/splender-gem-demo.css";
import { betKindName, type RouletteBet } from "../../../shared/games/common/board/board-model.ts";
import { addBetChip, undoBetChip } from "../../../shared/games/common/state/board-bets.ts";
import { GEM_CHIP_KINDS, loadGemChipVisuals } from "./gem-chip.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";
import { GemDemoScene, type GemPlacedChip } from "./gem-demo-scene.ts";
import { LabControls } from "../common/presentation/lab-controls.tsx";

export default function GemDemo() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<GemDemoScene | null>(null);
  const activePointer = useRef<{ id: number; kind: GemChipKind } | null>(null);
  const [view, setView] = useState<"gallery" | "board">("gallery");
  const [top, setTop] = useState(false);
  const [stacks, setStacks] = useState(false);
  const [kind, setKind] = useState<GemChipKind>("emerald");
  const [selected, setSelected] = useState<RouletteBet | null>(null);
  const [hovered, setHovered] = useState<RouletteBet | null>(null);
  const [chips, setChips] = useState<readonly GemPlacedChip[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const nextId = useRef(1);

  useEffect(() => {
    let disposed = false;
    void loadGemChipVisuals()
      .then((visuals) => {
        if (disposed || !host.current) {
          visuals.dispose();
          return;
        }
        try {
          scene.current = new GemDemoScene(host.current, visuals, setHovered, setSelected);
          setStatus("ready");
        } catch (error) {
          visuals.dispose();
          throw error;
        }
      })
      .catch(() => {
        if (!disposed) setStatus("error");
      });
    return () => {
      disposed = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setView(view);
  }, [view]);
  useEffect(() => {
    scene.current?.setTopView(top);
  }, [top]);
  useEffect(() => {
    scene.current?.setGalleryStacks(stacks);
  }, [stacks]);
  useEffect(() => {
    scene.current?.setBets(chips);
  }, [chips]);

  function place(bet: RouletteBet, gemstone: GemChipKind) {
    const chipId = `gem-chip-${nextId.current++}`;
    setChips((previous) => {
      const next = addBetChip(
        previous,
        { playerId: "red", betId: bet.id, chipId, amount: 1 },
        true,
      );
      const placed = next.length > previous.length ? next[next.length - 1] : undefined;
      return placed ? [...previous, { ...placed, kind: gemstone }] : previous;
    });
  }

  function cancelDrag() {
    if (!activePointer.current) return;
    activePointer.current = null;
    scene.current?.cancelDrag();
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, gemstone: GemChipKind) {
    if (!event.isPrimary || event.button !== 0 || view !== "board" || status !== "ready") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointer.current = { id: event.pointerId, kind: gemstone };
    setKind(gemstone);
    scene.current?.beginDrag(gemstone);
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = activePointer.current;
    if (active?.id !== event.pointerId) return;
    activePointer.current = null;
    const bet = scene.current?.dropAt(event.clientX, event.clientY);
    if (bet) place(bet, active.kind);
  }

  function undo() {
    setChips((previous) => {
      const surviving = new Set(undoBetChip(previous).map(({ id }) => id));
      return previous.filter(({ id }) => surviving.has(id));
    });
  }

  const target = hovered ?? selected;
  const stackCount = target ? chips.filter((chip) => chip.betId === target.id).length : 0;

  return (
    <main
      className="splender-gem-demo"
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelDrag();
      }}
    >
      <header>
        <h1>宝石チップ</h1>
      </header>
      <LabControls>
        <div className="splender-gem-controls" role="group" aria-label="表示設定">
          <button
            type="button"
            disabled={status !== "ready"}
            aria-pressed={view === "gallery"}
            onClick={() => setView("gallery")}
          >
            6種類の宝石
          </button>
          <button
            type="button"
            disabled={status !== "ready"}
            aria-pressed={view === "board"}
            onClick={() => setView("board")}
          >
            サンプルBET盤
          </button>
          {view === "gallery" && (
            <button
              type="button"
              disabled={status !== "ready"}
              aria-pressed={stacks}
              onClick={() => setStacks((value) => !value)}
            >
              積み重ね
            </button>
          )}
          <button
            type="button"
            disabled={status !== "ready"}
            aria-pressed={top}
            onClick={() => setTop((value) => !value)}
          >
            {top ? "斜め視点に切替" : "真上視点に切替"}
          </button>
        </div>
      </LabControls>
      <section aria-label="宝石チップのプレビュー">
        <div
          className="splender-gem-viewport"
          ref={host}
          onPointerDown={(event) => {
            if (view === "board" && event.button === 0)
              setSelected(scene.current?.pickAt(event.clientX, event.clientY) ?? null);
          }}
        >
          {status !== "ready" && (
            <p role="status">
              {status === "loading"
                ? "宝石チップを読み込み中"
                : "宝石チップの3D表示を読み込めませんでした"}
            </p>
          )}
        </div>
        {view === "gallery" ? (
          <ul className="splender-gem-names">
            {GEM_CHIP_ORDER.map((key) => (
              <li key={key}>{GEM_CHIP_KINDS[key].label}</li>
            ))}
          </ul>
        ) : (
          <LabControls>
            <p>チップを区画へドラッグするか、チップと区画を選んで配置してください。</p>
            <div className="splender-gem-controls" role="group" aria-label="宝石の選択">
              {GEM_CHIP_ORDER.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={key === kind}
                  style={{ "--gem-swatch": GEM_CHIP_KINDS[key].color } as CSSProperties}
                  onClick={() => setKind(key)}
                  onPointerDown={(event) => startDrag(event, key)}
                  onPointerMove={(event) => {
                    if (activePointer.current?.id === event.pointerId)
                      scene.current?.previewAt(event.clientX, event.clientY);
                  }}
                  onPointerUp={endDrag}
                  onPointerCancel={cancelDrag}
                  onLostPointerCapture={cancelDrag}
                >
                  <i aria-hidden="true" />
                  {GEM_CHIP_KINDS[key].label}
                </button>
              ))}
            </div>
            <div className="splender-gem-status">
              <div role="status">
                {target
                  ? `${betKindName(target)} ${target.label} · 区画 ${stackCount} 枚`
                  : "BET区画を選択"}
                <span> · 合計 {chips.length} 枚</span>
              </div>
              <div className="splender-gem-controls">
                <button
                  type="button"
                  disabled={!selected}
                  onClick={() => {
                    if (selected) place(selected, kind);
                  }}
                >
                  選択中の宝石を配置
                </button>
                <button type="button" disabled={!chips.length} onClick={undo}>
                  取り消す
                </button>
              </div>
            </div>
          </LabControls>
        )}
      </section>
    </main>
  );
}
