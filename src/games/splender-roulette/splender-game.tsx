import { waitingRoomProps } from "../../game/casino-game-room.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import { SplenderRoom } from "./splender-room.tsx";

/** SPLENDER ROULETTE の画面。専用の卓を持つので、ROULETTE の卓は使わない。 */
export function SplenderGame(props: GameViewProps) {
  const room = props.session.room;
  const waiting = room && waitingRoomProps(props, room);
  return waiting && <SplenderRoom key={room.floor?.transitionId} {...waiting} />;
}
