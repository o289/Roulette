import { CASINO_FLOOR_GAMES, type CasinoFloorGameId } from "../../../shared/casino-games.ts";
import { StarrySky } from "./casino-decor.tsx";
import { CasinoMapBackdrop } from "./casino-map-backdrop.tsx";
import { GAME_MARKS } from "./casino-table-art.tsx";
import { useMapPan } from "./use-map-pan.ts";

/** 2D のカジノの地図。卓の上の吹き出しを押すと、そのゲームを選ぶ。ドラッグで動かして見る。 */
export function CasinoMap({ onSelect }: { onSelect(gameId: CasinoFloorGameId): void }) {
  const { screenRef, mapRef, screenHandlers, recenter } = useMapPan();
  return (
    <>
      <StarrySky />
      <div className="casino-map-pan" ref={screenRef} {...screenHandlers}>
        <div className="casino-map" ref={mapRef}>
          <CasinoMapBackdrop />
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
      </div>
      {/* 見出し、案内、「中央に戻る」は、地図と一緒に動かさない。 */}
      <h1 className="casino-map-title">CASINO MAP</h1>
      <p className="casino-map-hint">ドラッグで地図を動かせます</p>
      <button type="button" className="casino-map-center" onClick={recenter}>
        中央に戻る
      </button>
    </>
  );
}
