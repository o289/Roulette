import type { RoomMessage, RoomSnapshot } from "../../../shared/protocol.ts";

type Of<T extends RoomMessage["type"]> = Extract<RoomMessage, { type: T }>;

/** ROULETTE だけの知らせを受けて、画面がすること。 */
export type RouletteUpdate =
  | { kind: "wheel"; roundId: number; frame: Of<"wheel">["frame"] }
  | { kind: "chipLimit" };

/** 状態の知らせのうち、ROULETTE の画面だけがすること。 */
export type RouletteStateChanges = {
  /** BET受付中で、自分がまだ確定していない。前の精算の記録を消してよい。 */
  betting: boolean;
  /** 置く前に選んでいるチップを消す。 */
  clearSelection: boolean;
  settingsSaved: boolean;
};

/** ホイールのコマと、コインの枚数の上限の知らせを読む。ほかの知らせは null。 */
export function rouletteMessageUpdate(message: RoomMessage): RouletteUpdate | null {
  if (message.type === "wheel")
    return { kind: "wheel", roundId: message.roundId, frame: message.frame };
  if (message.type === "error" && message.code === "chip_limit") return { kind: "chipLimit" };
  return null;
}

/** 状態の知らせから、ROULETTE の画面がすること(BET中か、選択中のチップを消すか、設定が保存されたか)を決める。 */
export function rouletteStateChanges(
  message: Of<"joined"> | Of<"state">,
  state: RoomSnapshot,
  accepted: Of<"state">["accepted"],
): RouletteStateChanges {
  const player = state.deathmatch?.players[state.owner];
  const practiceConfirmed = Boolean(state.practice?.confirmed.includes(state.owner));
  const done = practiceConfirmed || Boolean(player?.confirmed) || Boolean(player?.eliminated);
  return {
    betting: state.round.phase === "open" && state.room?.phase !== "waiting" && !done,
    clearSelection:
      message.type === "joined" ||
      accepted === "place" ||
      accepted === "startGame" ||
      accepted === "rematch" ||
      state.room?.phase === "waiting" ||
      done ||
      state.round.phase !== "open",
    settingsSaved: accepted === "updateSelectedGameSettings",
  };
}
