import { casinoFloorGame, type CasinoFloorGameId } from "../../../shared/casino-games.ts";
import { TableArt } from "./casino-table-art.tsx";

/** 吹き出しを押すと開く、ゲームの説明画面。 */
export function CasinoGameCard({
  gameId,
  host,
  disabled,
  onClose,
  onEnter,
}: {
  gameId: CasinoFloorGameId;
  host: boolean;
  disabled: boolean;
  onClose(): void;
  onEnter(): void;
}) {
  const game = casinoFloorGame(gameId);
  return (
    <div
      className="casino-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="casino-game-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="casino-game-card-title"
      >
        <svg
          className={game.enterable ? undefined : "casino-map-closed"}
          viewBox="-180 -100 360 200"
          aria-hidden="true"
        >
          <TableArt gameId={gameId} />
        </svg>
        <h2 id="casino-game-card-title">{game.name}</h2>
        <p className="casino-game-card-summary">{game.summary}</p>
        {!game.enterable && <p className="casino-game-card-note">COMING SOON</p>}
        <dl>
          <dt>人数</dt>
          <dd>{game.playerCount}</dd>
          <dt>基本ルール</dt>
          <dd>{game.basicRules}</dd>
        </dl>
        {game.enterable && !host && (
          <p className="casino-game-card-note">ホストの入室を待っています</p>
        )}
        <div className="casino-game-card-actions">
          <button type="button" onClick={onClose}>
            閉じる
          </button>
          {game.enterable && host && (
            <button
              type="button"
              className="casino-game-card-enter"
              disabled={disabled}
              onClick={onEnter}
            >
              ゲームに入る
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
