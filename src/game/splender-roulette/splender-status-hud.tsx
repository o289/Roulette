import { useEffect, useState } from "react";
import type { SplenderPublicState } from "../../../shared/splender-roulette.ts";
import { splenderHud, type SplenderUiLayout } from "./splender-ui-model.ts";

export function useSplenderHud(state: SplenderPublicState) {
  const [elapsed, setElapsed] = useState(0);
  const hud = splenderHud(state, elapsed);
  const timed = hud.timer !== null;
  useEffect(() => {
    setElapsed(0);
    if (!timed) return;
    const start = performance.now();
    const handle = window.setInterval(() => setElapsed(performance.now() - start), 250);
    return () => window.clearInterval(handle);
  }, [state.serverTime, state.deadline, timed]);

  return hud;
}

export function SplenderStatusHud({
  state,
  layout,
}: {
  state: SplenderPublicState;
  layout: SplenderUiLayout;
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
        <strong className="splender-ui-full-detail">{detail}</strong>
        <strong className="splender-ui-short-detail">{compactDetail}</strong>
      </div>
      {timer && (
        <div className="splender-ui-timer" data-low={timer.low}>
          <b>{timer.remaining}</b>
          {timer.total && <span> / {timer.total}</span>}
        </div>
      )}
      {timer?.progress != null && (
        <div className="splender-ui-time-track" data-low={timer.low}>
          <i style={{ width: `${timer.progress * 100}%` }} />
        </div>
      )}
    </section>
  );
}
