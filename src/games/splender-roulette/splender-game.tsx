import { waitingRoomProps } from "../../game/casino-game-room.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import { splenderAreaAt } from "./splender-area.ts";
import { SplenderRoom } from "./splender-room.tsx";

/** SPLENDER ROULETTE の画面。専用の卓を持つので、ROULETTE の卓は使わない。 */
export function SplenderGame(props: GameViewProps) {
  const room = props.session.room;
  const waiting = room && waitingRoomProps(props, room);
  // 景色は部屋に入った時刻で決めるので、部屋にいる間は変わらない。
  const { enteredAt } = props.memory;
  const area = enteredAt === undefined ? "day" : splenderAreaAt(new Date(enteredAt));
  return waiting && <SplenderRoom key={room.floor?.transitionId} {...waiting} area={area} />;
}
