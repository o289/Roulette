import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";

type Of<T extends RoomMessage["type"]> = Extract<RoomMessage, { type: T }>;

/** サーバーからの知らせを受けて、画面がすること。 */
export type RoomUpdate =
  | { kind: "leave" }
  | { kind: "replaced" }
  | { kind: "error"; status: string }
  | {
      kind: "state";
      state: RoomSnapshot;
      /** 自分の命令への返事(入室を含む)。送信中の表示を終える。 */
      answered: boolean;
      accepted?: Of<"state">["accepted"];
    };

/** `entered` は、部屋に入った後の接続か。入った後の「部屋がない」は、入口へ戻る。 */
export function interpretRoomMessage(message: RoomMessage, entered: boolean): RoomUpdate {
  if (
    message.type === "roomClosed" ||
    message.type === "left" ||
    (entered && message.type === "error" && message.code === "not_found")
  )
    return { kind: "leave" };
  if (message.type === "error") {
    if (message.code === "replaced") return { kind: "replaced" };
    return {
      kind: "error",
      status: message.code === "full" ? "満席です" : "操作を反映できませんでした",
    };
  }
  const accepted = message.type === "state" ? message.accepted : undefined;
  return {
    kind: "state",
    state: message.state,
    answered: message.type === "joined" || Boolean(accepted),
    accepted,
  };
}

/** 遅れて届いた、前の回の状態は使わない。 */
export function nextRoomState(current: RoomSnapshot | undefined, incoming: RoomSnapshot) {
  return current && current.round.id > incoming.round.id ? current : incoming;
}
