import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
// ROULETTE は共通の画面で動くため、ここから知らせを読む(読み込みのテストの例外)。
import {
  rouletteMessageUpdate,
  rouletteStateChanges,
  type RouletteStateChanges,
  type RouletteUpdate,
} from "../games/roulette/roulette-room-message.ts";

type Of<T extends RoomMessage["type"]> = Extract<RoomMessage, { type: T }>;

/** サーバーからの知らせを受けて、画面がすること。 */
export type RoomUpdate =
  | { kind: "leave" }
  | RouletteUpdate
  | { kind: "replaced" }
  | { kind: "error"; status: string }
  | ({
      kind: "state";
      state: RoomSnapshot;
      /** 自分の命令への返事(入室を含む)。送信中の表示を終える。 */
      answered: boolean;
      accepted?: Of<"state">["accepted"];
    } & RouletteStateChanges);

export function interpretRoomMessage(message: RoomMessage, entered: boolean): RoomUpdate {
  if (
    message.type === "roomClosed" ||
    message.type === "left" ||
    (entered && message.type === "error" && message.code === "not_found")
  )
    return { kind: "leave" };
  const roulette = rouletteMessageUpdate(message);
  if (roulette) return roulette;
  if (message.type === "error") {
    if (message.code === "replaced") return { kind: "replaced" };
    return {
      kind: "error",
      status: message.code === "full" ? "満席です" : "操作を反映できませんでした",
    };
  }
  // wheel はここまでに返しているので、残るのは入室と状態の知らせ。
  const stateMessage = message as Of<"joined"> | Of<"state">;
  const { state } = stateMessage;
  const accepted = stateMessage.type === "state" ? stateMessage.accepted : undefined;
  return {
    kind: "state",
    state,
    ...rouletteStateChanges(stateMessage, state, accepted),
    answered: stateMessage.type === "joined" || Boolean(accepted),
    accepted,
  };
}

/** 遅れて届いた、前の回の状態は使わない。 */
export function nextRoomState(current: RoomSnapshot | undefined, incoming: RoomSnapshot) {
  return current && current.round.id > incoming.round.id ? current : incoming;
}

/** 切断した時。終了した試合の結果は、見られるように残す。 */
export function roomAfterDisconnect(current: RoomSnapshot | undefined) {
  return current?.round.phase === "finished" ? current : undefined;
}
