import { useEffect, useState } from "react";
import type { GrandSevenPublicState } from "../../../shared/games/grand-seven/protocol.ts";
import { serverNow } from "../../network/server-clock.ts";
import { formatChips } from "./chip-format.ts";

/** 残りの秒数。操作を受け付ける前(演出中)は、減らさない。 */
function useSecondsLeft(readyAt: number, deadline: number | null) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => redraw((count) => count + 1), 200);
    return () => window.clearInterval(timer);
  }, []);
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - Math.max(serverNow(), readyAt)) / 1000));
}

const clock = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, "0")).join(":");

/** ラウンド、所持チップ、順位、山札の残り、残り時間。 */
export function GrandSevenStatusHud({
  shown,
  readyAt,
  deadline,
  onStandings,
}: {
  shown: GrandSevenPublicState;
  readyAt: number;
  deadline: number | null;
  onStandings(): void;
}) {
  const me = shown.players.find(({ id }) => id === shown.me)!;
  const seconds = useSecondsLeft(readyAt, deadline);
  return (
    <>
      <div className="gs-hud">
        <div className="gs-box">
          <span>ROUND</span>
          <strong>
            {shown.round} / {shown.settings.rounds}
          </strong>
        </div>
        <div className="gs-box">
          <span>所持チップ</span>
          <strong>{formatChips(me.balance)}</strong>
        </div>
        <button type="button" className="gs-box" aria-haspopup="dialog" onClick={onStandings}>
          <span>順位</span>
          <strong>{me.rank}位</strong>
        </button>
        <div className="gs-box">
          <span>山札</span>
          <strong>{shown.deck.player}</strong>
        </div>
      </div>
      {seconds !== null && (
        <div className="gs-box gs-timer">
          <span>残り時間</span>
          <strong role="timer">{clock(seconds)}</strong>
        </div>
      )}
    </>
  );
}
