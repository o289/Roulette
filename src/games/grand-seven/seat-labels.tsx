import { CHIP_PLAYER_NUMBERS } from "../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenPublicState } from "../../../shared/games/grand-seven/protocol.ts";
import type { GrandSevenSeatAnchors } from "./presentation/grand-seven-stage.tsx";

/** 3Dから位置が届くまで使う、席の札の位置(デザイン案の 1〜6番の席)。 */
const DEFAULT_PLACES = [
  { x: 0.144, y: 0.33 },
  { x: 0.225, y: 0.595 },
  { x: 0.4, y: 0.715 },
  { x: 0.6, y: 0.715 },
  { x: 0.775, y: 0.595 },
  { x: 0.775, y: 0.33 },
];
const STATUS = { playing: "", cashedOut: "確定", bust: "BUST", grandSeven: "GRAND SEVEN" };

/** 席ごとの倍率の札と状態。 */
export function SeatLabels({
  state,
  anchors,
}: {
  state: GrandSevenPublicState;
  anchors: GrandSevenSeatAnchors;
}) {
  return state.players.map((player) => {
    const place = anchors[player.id] ?? DEFAULT_PLACES[CHIP_PLAYER_NUMBERS[player.id] - 1]!;
    return (
      <div
        key={player.id}
        role="group"
        aria-label={`${player.name}の席`}
        className={`gs-seat${player.id === state.me ? " is-me" : ""}`}
        style={{ left: `${place.x * 100}%`, top: `${place.y * 100}%` }}
      >
        <span>{player.id === state.me ? "あなた" : player.name}</span>
        <strong>{player.multiplier}倍</strong>
        {STATUS[player.status] && <em>{STATUS[player.status]}</em>}
        {player.frozen && <em>追加BET不可</em>}
      </div>
    );
  });
}
