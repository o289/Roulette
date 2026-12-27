import { useEffect, useRef, useState } from "react";
import { RouletteBoardScene } from "./board-scene.ts";
import {
  betKindName,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  addBetChip,
  undoBetChip,
  type PlacedBetChip,
} from "../../../../shared/games/common/state/board-bets.ts";
import { LabControls } from "../../common/presentation/lab-controls.tsx";

export function BoardDemo() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<RouletteBoardScene | null>(null);
  const [hoverBet, setHoverBet] = useState<RouletteBet | null>(null);
  const [selectedBet, setSelectedBet] = useState<RouletteBet | null>(null);
  const [owner, setOwner] = useState<ChipOwner>("red");
  const [open, setOpen] = useState(true);
  const [bets, setBets] = useState<readonly PlacedBetChip[]>([]);
  const [metrics, setMetrics] = useState({
    cssWidth: 0,
    cssHeight: 0,
    pixelWidth: 0,
    pixelHeight: 0,
    dpr: 0,
  });
  const [topView, setTopView] = useState(false);
  const debugEnabled = import.meta.env.DEV;
  const [diagnostics, setDiagnostics] = useState({
    point: null as { x: number; y: number } | null,
    clientPoint: null as { x: number; y: number } | null,
    candidates: [] as readonly RouletteBet[],
    bet: null as RouletteBet | null,
    anchorDistance: 0,
    resolveMicros: 0,
    fps: 0,
    stackCount: 0,
  });
  const [debugColors, setDebugColors] = useState(false);
  const [dragDebug, setDragDebug] = useState({
    start: 0,
    move: 0,
    drop: 0,
    cancel: 0,
    previewId: "—",
    finalId: "—",
    reject: "—",
  });
  const [dragActive, setDragActive] = useState(false);
  const activePointer = useRef<{ id: number; owner: ChipOwner } | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const shownBet = dragActive ? hoverBet : (hoverBet ?? selectedBet);
  useEffect(() => {
    if (!host.current) return;
    const board = new RouletteBoardScene(host.current, setHoverBet, (bet) => {
      setSelectedBet(bet);
    });
    scene.current = board;
    setMetrics(board.getDebugMetrics());
    const updateMetrics = () => setMetrics(board.getDebugMetrics());
    window.addEventListener("resize", updateMetrics);
    return () => {
      window.removeEventListener("resize", updateMetrics);
      board.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    scene.current?.setCommittedBets(bets);
  }, [bets]);
  useEffect(() => {
    scene.current?.setPreviewOwner(owner);
  }, [owner]);
  useEffect(() => {
    if (!debugEnabled) return;
    const timer = window.setInterval(() => {
      if (!scene.current) return;
      setMetrics(scene.current.getDebugMetrics());
      setDiagnostics(scene.current.getDebugDiagnostics());
      setDragDebug(scene.current.getDragDebug());
    }, 250);
    return () => window.clearInterval(timer);
  }, [debugEnabled]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const active = activePointer.current;
      if (!active || event.pointerId !== active.id) return;
      if (isBoardUiAt(event.clientX, event.clientY)) scene.current?.previewAt(-10000, -10000);
      else scene.current?.previewAt(event.clientX, event.clientY);
    };
    const up = (event: PointerEvent) => {
      const active = activePointer.current;
      if (!active || event.pointerId !== active.id) return;
      activePointer.current = null;
      setDragActive(false);
      const bet = scene.current?.dropAt(
        event.clientX,
        event.clientY,
        openRef.current && !isBoardUiAt(event.clientX, event.clientY),
      );
      if (debugEnabled) setDragDebug(scene.current?.getDragDebug() ?? dragDebug);
      if (bet)
        setBets((items) =>
          addBetChip(
            items,
            {
              playerId: active.owner,
              betId: bet.id,
              chipId: `bet-chip-${crypto.randomUUID()}`,
              amount: 1,
            },
            openRef.current,
          ),
        );
    };
    const cancelPointer = (event: PointerEvent) => {
      if (activePointer.current?.id !== event.pointerId) return;
      activePointer.current = null;
      setDragActive(false);
      scene.current?.cancelDrag();
      if (debugEnabled) setDragDebug(scene.current?.getDragDebug() ?? dragDebug);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        activePointer.current = null;
        setDragActive(false);
        scene.current?.cancelDrag();
        if (debugEnabled) setDragDebug(scene.current?.getDragDebug() ?? dragDebug);
      }
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancelPointer, true);
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancelPointer, true);
      window.removeEventListener("keydown", keydown);
    };
  }, [debugEnabled, dragDebug]);

  return (
    <main className="board-demo">
      <div
        className="board-scene"
        ref={host}
        aria-label="インタラクティブなルーレットベットボード"
      />
      <div className="board-vignette" />
      <header className="board-topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>
            MAISON <i>DU</i> JEU
          </span>
        </div>
        <div className="board-tag">
          <span className="live-dot" /> EUROPEAN ROULETTE <span className="tag-sep">/</span> BETTING
          LAYOUT
        </div>
        <div className="board-dimensions">1.55 m × 0.678 m · 2D SURFACE</div>
      </header>
      <section className="board-title">
        <div className="eyebrow">THE TABLE OF FORTUNE</div>
        <h1>ベットボード</h1>
      </section>
      <LabControls>
        <div className="board-view-controls">
          <button
            onClick={() => setTopView(scene.current?.toggleTopView() ?? false)}
            aria-pressed={topView}
          >
            {topView ? "斜め視点" : "真上視点"}
          </button>
          <button onClick={() => void scene.current?.toggleFullscreen()}>全画面</button>
        </div>
        <section className="board-palette" aria-label="チップ色選択">
          {(Object.keys(CHIP_OWNERS) as ChipOwner[]).map((key) => (
            <button
              key={key}
              className={owner === key ? "active" : ""}
              style={{ "--chip-color": CHIP_OWNERS[key].color } as React.CSSProperties}
              onClick={() => setOwner(key)}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                event.preventDefault();
                setOwner(key);
                setDragActive(true);
                activePointer.current = { id: event.pointerId, owner: key };
                event.currentTarget.setPointerCapture(event.pointerId);
                scene.current?.beginDrag(key);
                if (debugEnabled) setDragDebug(scene.current?.getDragDebug() ?? dragDebug);
              }}
              onDragStart={(event) => event.preventDefault()}
              aria-pressed={owner === key}
            >
              <i />
              {CHIP_OWNERS[key].name}
            </button>
          ))}
          <button
            className={`board-lock ${open ? "is-open" : ""}`}
            onClick={() => setOpen((value) => !value)}
            aria-pressed={open}
          >
            {open ? "受付中" : "受付停止"}
          </button>
        </section>
        <footer className="board-controls">
          <div className="board-hint">
            <span className="hint-icon">◉</span>
            チップを盤面へドラッグ。選択後の配置ボタンでも確定できます
          </div>
          <div className="selection-card" aria-live="polite">
            {shownBet ? (
              <>
                <span className="selection-overline">
                  {selectedBet === shownBet ? "SELECTED BET" : "BET AREA"}
                </span>
                <strong>
                  {betKindName(shownBet)} <i>{shownBet.label}</i>
                </strong>
                <span className="selection-detail">
                  {shownBet.numbers.length} numbers <b>·</b> 配当倍率 {shownBet.multiplier}:1
                </span>
                {!dragActive && selectedBet === shownBet && (
                  <button
                    className="board-place"
                    disabled={!open}
                    onClick={() =>
                      setBets((items) =>
                        addBetChip(
                          items,
                          {
                            playerId: owner,
                            betId: shownBet.id,
                            chipId: `bet-chip-${crypto.randomUUID()}`,
                            amount: 1,
                          },
                          open,
                        ),
                      )
                    }
                  >
                    {open ? `${CHIP_OWNERS[owner].name}チップを配置` : "受付停止中"}
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="selection-overline">BET AREA</span>
                <strong>{dragActive ? "現在候補なし" : "区画を選択"}</strong>
                <span className="selection-detail">
                  {dragActive ? "有効なBET位置に合わせてください" : "チップ配置位置を確認できます"}
                </span>
              </>
            )}
          </div>
          <div className="board-ledger">
            <span>このセッションのBET {bets.length} 枚</span>
            <button
              disabled={!open || !bets.some((chip) => chip.owner === owner)}
              onClick={() => setBets((all) => undoBetChip(all, owner))}
            >
              自分の1枚を取消
            </button>
            <button
              disabled={!open || !bets.some((chip) => chip.owner === owner)}
              onClick={() => setBets((all) => all.filter((chip) => chip.owner !== owner))}
            >
              自分のBETを全取消
            </button>
          </div>
        </footer>
      </LabControls>
      {debugEnabled && (
        <LabControls>
          <aside className="dev-panel board-dev-panel">
            <details>
              <summary>
                <span className="dev-dot" /> BOARD LAB · DEV
              </summary>
              <div className="board-dev-content">
                <div className="dev-readout">
                  <span>ホバー</span>
                  <b>{hoverBet?.type ?? "—"}</b>
                </div>
                <div className="dev-readout">
                  <span>ナンバー</span>
                  <b>{shownBet?.numbers.join(" · ") ?? "—"}</b>
                </div>
                <div className="dev-readout">
                  <span>配当倍率</span>
                  <b>{shownBet ? `${shownBet.multiplier}:1` : "—"}</b>
                </div>
                <div className="dev-readout">
                  <span>CSS / px / DPR</span>
                  <b>
                    {metrics.cssWidth}×{metrics.cssHeight} / {metrics.pixelWidth}×
                    {metrics.pixelHeight} / {metrics.dpr}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>drag s/m/d/c</span>
                  <b>
                    {dragDebug.start}/{dragDebug.move}/{dragDebug.drop}/{dragDebug.cancel}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>preview → final</span>
                  <b>
                    {dragDebug.previewId} → {dragDebug.finalId}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>drop判定</span>
                  <b>{dragDebug.reject}</b>
                </div>
                <div className="dev-readout">
                  <span>bet / priority</span>
                  <b>
                    {diagnostics.bet
                      ? `${diagnostics.bet.id} · ${diagnostics.bet.type} · p${diagnostics.bet.priority} · ${diagnostics.bet.label}`
                      : "—"}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>anchor / 距離 / stack</span>
                  <b>
                    {diagnostics.bet
                      ? `${Math.round(diagnostics.bet.anchor.x)},${Math.round(diagnostics.bet.anchor.y)} / ${Math.round(diagnostics.anchorDistance)}px / ${diagnostics.stackCount}`
                      : "—"}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>client / board point</span>
                  <b>
                    {diagnostics.clientPoint
                      ? `${Math.round(diagnostics.clientPoint.x)},${Math.round(diagnostics.clientPoint.y)}`
                      : "—"}{" "}
                    /{" "}
                    {diagnostics.point
                      ? `${Math.round(diagnostics.point.x)},${Math.round(diagnostics.point.y)}`
                      : "—"}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>resolver / FPS</span>
                  <b>
                    {diagnostics.resolveMicros.toFixed(1)}µs / {diagnostics.fps}
                  </b>
                </div>
                <div className="dev-readout">
                  <span>候補</span>
                  <b>
                    {diagnostics.candidates
                      .map((bet) => `${bet.id} p${bet.priority}`)
                      .join(" · ") || "—"}
                  </b>
                </div>
                <label className="dev-readout">
                  <span>候補region色</span>
                  <input
                    type="checkbox"
                    checked={debugColors}
                    onChange={(event) => {
                      setDebugColors(event.target.checked);
                      scene.current?.setDebugOverlay(event.target.checked);
                    }}
                  />
                </label>
                <button onClick={() => scene.current?.captureImage()}>描画を保存</button>
                <small>canvasTexture · raycast · pixel snap</small>
              </div>
            </details>
          </aside>
        </LabControls>
      )}
    </main>
  );
}

function isBoardUiAt(x: number, y: number) {
  const element = document.elementFromPoint(x, y);
  return !!element?.closest(
    ".board-palette, .board-topbar, .board-controls, .board-dev-panel, .board-view-controls",
  );
}
