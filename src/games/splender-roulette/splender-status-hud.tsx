import { useEffect, useState, type CSSProperties } from "react";
import type { SplenderPublicState } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { splenderHud, type SplenderUiLayout } from "./splender-ui-model.ts";

export function useSplenderHud(state: SplenderPublicState) {
  const [elapsed, setElapsed] = useState(0);
  const hud = splenderHud(state, elapsed);
  const timed = hud.timer !== null;
  const { deadline, serverTime } = state;
  useEffect(() => {
    setElapsed(0);
    if (!timed || deadline === null) return;
    const start = performance.now();
    const duration = deadline - serverTime;
    let remaining = Math.ceil(duration / 1000);
    if (remaining <= 0) return;
    const handle = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const seconds = Math.max(0, Math.ceil((duration - elapsed) / 1000));
      if (seconds === remaining) return;
      remaining = seconds;
      setElapsed(elapsed);
      if (seconds === 0) window.clearInterval(handle);
    }, 250);
    return () => window.clearInterval(handle);
  }, [deadline, serverTime, timed]);

  return hud;
}

export function SplenderStatusHud({
  state,
  layout,
  compact,
}: {
  state: SplenderPublicState;
  layout: SplenderUiLayout;
  compact: boolean;
}) {
  const { timer, round, name, detail, compactDetail } = useSplenderHud(state);
  return (
    <section className={`splender-ui-hud splender-ui-hud-${layout}`} aria-label="ラウンドの状態">
      {layout === "row" && (
        <div className="splender-ui-round">
          ROUND<b>{round}</b>
        </div>
      )}
      <div className="splender-ui-hud-copy">
        <span className="splender-ui-phase">
          {layout === "column" ? `ROUND ${round}・` : ""}
          {name}
        </span>
        <strong>{compact ? compactDetail : detail}</strong>
      </div>
      {timer && (
        <div className="splender-ui-timer" data-low={timer.low}>
          <b>{timer.remaining}</b>
          {timer.total && !(compact && layout === "column") && <span> / {timer.total}</span>}
        </div>
      )}
      {timer?.progress != null && (
        <div
          className="splender-ui-time-track"
          data-low={timer.low}
          style={{ "--splender-ui-progress": `${timer.progress * 100}%` } as CSSProperties}
        />
      )}
    </section>
  );
}
