import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlacedBetChip } from "../../../../shared/games/common/state/board-bets.ts";
import { chipsByPlayer } from "../../../../shared/games/common/board/board-chip-layout.ts";
import {
  betKindName,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import {
  CHIP_OWNERS,
  CHIP_PLAYER_NUMBERS,
} from "../../../../shared/games/common/state/chip-model.ts";

export type BetStackHover = { bet: RouletteBet; x: number; y: number };
const format = new Intl.NumberFormat("ja-JP");
const GUTTER = 8;
const CURSOR_GAP = 14;

export function BetStackTooltip({
  hover,
  chips,
}: {
  hover: BetStackHover;
  chips: readonly PlacedBetChip[];
}) {
  const element = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, viewportWidth: 0, viewportHeight: 0 });
  const details = useMemo(() => {
    const players = chipsByPlayer(chips).map(([owner, items]) => ({
      owner,
      sum: items.reduce((amount, chip) => amount + chip.amount, 0),
    }));
    return { players, total: players.reduce((amount, player) => amount + player.sum, 0) };
  }, [chips]);

  useLayoutEffect(() => {
    const panel = element.current;
    if (!panel) return;
    const measure = () =>
      setSize({
        width: panel.offsetWidth,
        height: panel.offsetHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(panel);
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      resize.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, []);

  const left = Math.max(
    GUTTER,
    Math.min(hover.x + CURSOR_GAP, size.viewportWidth - size.width - GUTTER),
  );
  const below = hover.y + CURSOR_GAP;
  const top = Math.max(
    GUTTER,
    Math.min(
      below + size.height + GUTTER <= size.viewportHeight
        ? below
        : hover.y - size.height - CURSOR_GAP,
      size.viewportHeight - size.height - GUTTER,
    ),
  );
  const label = hover.bet.type === "column" ? hover.bet.numbers.join(" · ") : hover.bet.label;

  return (
    <div className="bet-stack-tooltip" ref={element} role="tooltip" style={{ left, top }}>
      <strong>{betKindName(hover.bet)}</strong>
      <div className="bet-stack-target">{label}</div>
      <dl>
        {details.players.map(({ owner, sum }) => (
          <div className="bet-stack-tooltip-row" key={owner}>
            <dt>
              <i aria-hidden="true" style={{ backgroundColor: CHIP_OWNERS[owner].color }} />
              Player {CHIP_PLAYER_NUMBERS[owner]}
            </dt>
            <dd>{format.format(sum)}</dd>
          </div>
        ))}
        <div className="bet-stack-tooltip-row bet-stack-total">
          <dt>合計</dt>
          <dd>{format.format(details.total)}</dd>
        </div>
      </dl>
    </div>
  );
}
