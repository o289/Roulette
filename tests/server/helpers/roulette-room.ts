/**
 * ROULETTE の部屋を作って接続する準備。部屋の作り方と接続の仕方は、ここだけが知る。
 */
import { createRoom } from "../../../server/core/room/room-service.ts";
import type { RoundDriver } from "../../../server/core/games/roulette/progress.ts";
import { createRoomState, type RoomState } from "../../../server/core/room/room-state.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../../shared/protocol.ts";

export { createWaitingRoomState as waitingRouletteState } from "../../../server/core/room/room-state.ts";

type Options = NonNullable<Parameters<typeof createRoom>[2]> & {
  /** 部屋が使う状態。渡さなければ、ホストを待たない新しい部屋になる。 */
  state?: RoomState;
  save?: (state: RoomState) => void;
  /** 時間と回転の係。渡さなければつながない。 */
  driver?: RoundDriver;
};

export function rouletteRoom({
  state = createRoomState(),
  save,
  driver,
  ...dependencies
}: Options = {}) {
  const room = createRoom(state, save, dependencies);
  if (driver) room.bindRoundDriver(driver);

  /** 接続して入室を頼む。合言葉を渡すと、その席に入り直す。 */
  function connect(token?: string, startRound?: (roundId: number) => void) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message), startRound);
    const request = (value: RoomRequest) => connection.receive(JSON.stringify(value));
    request({ type: "join", token });
    return {
      messages,
      request,
      /** 今の回の番号を付けて、命令を送る。 */
      send(command: RoomCommand) {
        request({ ...command, roundId: state.round.id });
      },
      disconnect: () => connection.disconnect(),
    };
  }

  return { room, connect };
}

export type RouletteTestRoom = ReturnType<typeof rouletteRoom>;
