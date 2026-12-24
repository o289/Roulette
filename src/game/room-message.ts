import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";

type Of<T extends RoomMessage["type"]> = Extract<RoomMessage, { type: T }>;

/** サーバーからの知らせを受けて、画面がすること。 */
export type RoomUpdate =
  | { kind: "leave" }
  | { kind: "wheel"; roundId: number; frame: Of<"wheel">["frame"] }
  | { kind: "replaced" }
  | { kind: "chipLimit" }
  | { kind: "error"; status: string }
  | {
      kind: "state";
      state: RoomSnapshot;
      /** BET受付中で、自分がまだ確定していない。前の精算の記録を消してよい。 */
      betting: boolean;
      /** 置く前に選んでいるチップを消す。 */
      clearSelection: boolean;
      settingsSaved: boolean;
      /** 自分の命令への返事(入室を含む)。送信中の表示を終える。 */
      answered: boolean;
      accepted?: Of<"state">["accepted"];
    };

export function interpretRoomMessage(message: RoomMessage, entered: boolean): RoomUpdate {
  if (
    message.type === "roomClosed" ||
    message.type === "left" ||
    (entered && message.type === "error" && message.code === "not_found")
  )
    return { kind: "leave" };
  if (message.type === "wheel")
    return { kind: "wheel", roundId: message.roundId, frame: message.frame };
  if (message.type === "error") {
    if (message.code === "replaced") return { kind: "replaced" };
    if (message.code === "chip_limit") return { kind: "chipLimit" };
    return {
      kind: "error",
      status: message.code === "full" ? "満席です" : "操作を反映できませんでした",
    };
  }
  const { state } = message;
  const accepted = message.type === "state" ? message.accepted : undefined;
  const player = state.deathmatch?.players[state.owner];
  const practiceConfirmed = Boolean(state.practice?.confirmed.includes(state.owner));
  const done = practiceConfirmed || Boolean(player?.confirmed) || Boolean(player?.eliminated);
  return {
    kind: "state",
    state,
    betting: state.round.phase === "open" && state.room?.phase !== "waiting" && !done,
    clearSelection:
      message.type === "joined" ||
      accepted === "place" ||
      accepted === "startGame" ||
      accepted === "rematch" ||
      state.room?.phase === "waiting" ||
      done ||
      state.round.phase !== "open",
    settingsSaved: accepted === "updateSettings",
    answered: message.type === "joined" || Boolean(accepted),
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
