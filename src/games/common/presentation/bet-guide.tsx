import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ALL_JEWELS_ZONE,
  BOARD,
  BOARD_TEXTURE_SIZE,
  type Rect,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import { createBoardTextureCanvas, drawBoardHighlight } from "../board/board-texture.ts";
import { betGuide, BET_GUIDE_EXAMPLE_STAKE, grossBetMultiplier } from "./bet-guide-data.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  pocketColor,
  pocketLabel,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";

const format = new Intl.NumberFormat("ja-JP");
const CLOSE_MS = 150;

function diagramArea(bet: RouletteBet, inside: boolean): Rect {
  if (bet.type === "jewelPool")
    return {
      x: ALL_JEWELS_ZONE.x - 30,
      y: BOARD.outside.y - 24,
      width: ALL_JEWELS_ZONE.width + 60,
      height: ALL_JEWELS_ZONE.y + ALL_JEWELS_ZONE.height - BOARD.outside.y + 48,
    };
  if (!inside || bet.type === "courtesy") return { x: 0, y: 0, ...BOARD_TEXTURE_SIZE };
  const includesZero = bet.numbers.some((number) => pocketColor(number) === "green");
  const first = Math.floor(
    ((bet.numbers.find((number) => pocketColor(number) !== "green") ?? 1) - 1) / 3,
  );
  const column = includesZero ? 0 : Math.max(0, Math.min(9, first - 1));
  const left = includesZero ? BOARD.zero.x : BOARD.numbers.x + column * BOARD.cellWidth;
  return {
    x: left - 27,
    y: BOARD.numbers.y - 27,
    width: BOARD.numbers.x + (column + 3) * BOARD.cellWidth - left + 54,
    height: BOARD.numbers.height + 64,
  };
}

function BoardDiagram({
  bet,
  inside,
  variant,
}: {
  bet: RouletteBet;
  inside: boolean;
  variant: RouletteVariant;
}) {
  const target = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLCanvasElement | null>(null);
  useEffect(
    () => () => {
      if (base.current) {
        base.current.width = 0;
        base.current = null;
      }
    },
    [],
  );
  useEffect(() => {
    const canvas = target.current;
    if (!canvas) return;
    const area = diagramArea(bet, inside);
    const scale = Math.min(1, 920 / area.width, 560 / area.height);
    canvas.width = Math.round(area.width * scale);
    canvas.height = Math.round(area.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    base.current ??= createBoardTextureCanvas({ variant });
    ctx.scale(scale, scale);
    ctx.translate(-area.x, -area.y);
    ctx.drawImage(base.current, 0, 0);
    drawBoardHighlight(canvas, bet, false, variant);
    const { x, y } = bet.anchor;
    const radius = inside ? 38 : 43;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#902b32";
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#f3d28c";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, radius - 11, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
  }, [bet, inside, variant]);

  return (
    <canvas
      ref={target}
      role="img"
      aria-label={`卓上のコイン配置図。金枠で示す当選番号は ${bet.numbers.map(pocketLabel).join("、")} です。`}
    />
  );
}

export function BetGuide({
  onClose,
  actions,
  extraNote,
  variant = DEFAULT_ROULETTE_VARIANT,
  adjustBet,
}: {
  onClose: () => void;
  actions?: import("react").ReactNode;
  /** ゲーム固有のルールの説明。指定しなければ何も出ない(ROULETTE は指定しない)。 */
  extraNote?: import("react").ReactNode;
  variant?: RouletteVariant;
  /** 宝石の配当が盤と違うゲームは、自分の倍率にした賭け先を返す(ROULETTE は指定しない)。 */
  adjustBet?: (bet: RouletteBet) => RouletteBet;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [entryIndex, setEntryIndex] = useState(0);
  const [exampleIndex, setExampleIndex] = useState(0);
  const [closing, setClosing] = useState(false);
  const entries = betGuide(variant, adjustBet);
  const entry = entries[entryIndex];
  const { bet } = entry.examples[exampleIndex];
  const multiplier = grossBetMultiplier(bet);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(
      onClose,
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : CLOSE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [closing, onClose]);

  return (
    <dialog
      ref={dialog}
      className={`bet-guide${closing ? " bet-guide-closing" : ""}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        setClosing(true);
      }}
    >
      <header className="bet-guide-header">
        <h1 id={titleId}>BET GUIDE</h1>
        <p>ルーレットのBET方法</p>
        {actions}
        <button
          type="button"
          className="bet-guide-close"
          onClick={() => setClosing(true)}
          aria-label="BETガイドを閉じる"
        >
          閉じる
        </button>
      </header>
      <div className="bet-guide-content">
        {variant === "jewelry" && (
          <p className="bet-guide-variant-note">
            ジュエリー式では、通常BETの集合、1種類の宝石ストレート（同じ枠への追加可）、全宝石BETのいずれか1カテゴリを選びます。カテゴリを切り替えるには、そのプレイヤーのBETをすべて取り消してください。
          </p>
        )}
        {extraNote && (
          <div className="bet-guide-variant-note bet-guide-extra-note">{extraNote}</div>
        )}
        <nav className="bet-guide-nav" aria-label="BET種類">
          {[true, false].map((inside) => (
            <div key={String(inside)}>
              <h2>{inside ? "INSIDE BET" : "OUTSIDE BET"}</h2>
              {entries.map(
                (item, index) =>
                  item.inside === inside && (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={entryIndex === index}
                      onClick={() => {
                        setEntryIndex(index);
                        setExampleIndex(0);
                      }}
                    >
                      {item.name}
                    </button>
                  ),
              )}
            </div>
          ))}
        </nav>
        <article className="bet-guide-detail">
          <p className="bet-guide-english">{entry.english}</p>
          <h2>{entry.name}</h2>
          {entry.examples.length > 1 && (
            <div className="bet-guide-examples" role="group" aria-label="配置例">
              {entry.examples.map((example, index) => (
                <button
                  key={example.bet.id}
                  type="button"
                  aria-pressed={exampleIndex === index}
                  onClick={() => setExampleIndex(index)}
                >
                  {example.label}
                </button>
              ))}
            </div>
          )}
          <figure className="bet-guide-board">
            <BoardDiagram bet={bet} inside={entry.inside} variant={variant} />
            <figcaption>
              <span>赤いコイン＝置く位置</span>
              <span>金枠＝当選するマス</span>
            </figcaption>
          </figure>
          <div className="bet-guide-description">
            <p>{entry.placement}</p>
            <p>
              {entry.condition}
              {entry.inside
                ? ""
                : ` ${variant === "american" ? "0・00" : "0"}は当選対象に含まれません。`}
            </p>
            <p>
              <strong>当選番号</strong> {bet.numbers.map(pocketLabel).join("・")}
            </p>
          </div>
          <div className="bet-guide-payout">
            <div>
              <span>受取倍率</span>
              <strong>{multiplier}倍</strong>
            </div>
            <div className="bet-guide-payout-example">
              <div>
                <span>BET金額</span>
                <strong>{BET_GUIDE_EXAMPLE_STAKE}</strong>
              </div>
              <span aria-hidden="true">→</span>
              <div>
                <span>当選時の受取金額</span>
                <strong>{format.format(BET_GUIDE_EXAMPLE_STAKE * multiplier)}</strong>
              </div>
            </div>
            <p>受取金額には元のBET金額を含みます。</p>
          </div>
        </article>
      </div>
    </dialog>
  );
}
