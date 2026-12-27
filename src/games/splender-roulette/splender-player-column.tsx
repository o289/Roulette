import type { CSSProperties } from "react";
import type { SplenderPublicState } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { splenderPlayerCards, type SplenderUiLayout } from "./splender-ui-model.ts";

export function SplenderPlayerColumn({
  state,
  layout,
  compact,
}: {
  state: SplenderPublicState;
  layout: SplenderUiLayout;
  compact: boolean;
}) {
  return (
    <ul
      className={`splender-ui-players splender-ui-players-${layout}`}
      aria-label="プレイヤーの状態"
    >
      {splenderPlayerCards(state).map((player) => (
        <li
          key={player.id}
          className="splender-ui-player"
          data-own={player.own}
          data-active={player.active}
          data-connected={player.connected}
        >
          <div className="splender-ui-player-title">
            <b title={player.name}>{player.name}</b>
            {!compact && player.personality && (
              <span className="splender-ui-player-personality">〈{player.personality}〉</span>
            )}
            {player.rescues !== null && (
              <span className="splender-ui-rescues">救済 {player.rescues}</span>
            )}
            {player.status && (
              <span className="splender-ui-player-status" data-ready={player.status === "BET済"}>
                {player.status}
              </span>
            )}
          </div>
          <div className="splender-ui-player-points">
            <b>{player.points}</b>
            <span>/ {player.target}点</span>
            <div
              className="splender-ui-point-track"
              style={{ "--splender-ui-progress": `${player.progress * 100}%` } as CSSProperties}
            />
          </div>
          {!compact && (
            <div className="splender-ui-player-meta">
              <span>カード {player.cards}</span>
              <span aria-label={`割引 ${player.discount} / 4`}>
                割引{" "}
                <span aria-hidden="true">
                  {Array.from({ length: 4 }, (_, i) => (
                    <i key={i} data-filled={i < player.discount} />
                  ))}
                </span>
              </span>
              <span>予約 {player.reserved}/3</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
