import { CASINO_FLOOR_GAMES, type CasinoFloorGameId } from "../../../shared/casino-games.ts";
import { StarrySky } from "./casino-decor.tsx";
import { CasinoMapBackdrop } from "./casino-map-backdrop.tsx";
import { GAME_MARKS } from "./casino-table-art.tsx";

/** 2D のカジノの地図。卓の上の吹き出しを押すと、そのゲームを選ぶ。 */
export function CasinoMap({ onSelect }: { onSelect(gameId: CasinoFloorGameId): void }) {
  return (
    <>
      <StarrySky />
      <div className="casino-map">
        <CasinoMapBackdrop />
        <h1 className="casino-map-title">CASINO MAP</h1>
        {CASINO_FLOOR_GAMES.map(({ id, name, placement, enterable }) => (
          <button
            key={id}
            type="button"
            className="casino-map-bubble"
            data-open={enterable}
            style={{ left: `${placement.left}%`, top: `${placement.top}%` }}
            onClick={() => onSelect(id)}
          >
            <i aria-hidden="true">{GAME_MARKS[id]}</i>
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
