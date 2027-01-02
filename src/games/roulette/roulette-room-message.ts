import type {
  RouletteTableMessage,
  RouletteViewSnapshot,
} from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomMessage } from "../../../shared/protocol.ts";

type Incoming = RoomMessage | RouletteTableMessage;

/** 卓だけの知らせを受けて、画面がすること。 */
export type RouletteUpdate = { kind: "chipLimit" };

/** 状態の知らせのうち、ROULETTE の画面だけがすること。 */
export type RouletteStateChanges = {
  /** BET受付中で、自分がまだ確定していない。前の精算の記録を消してよい。 */
  betting: boolean;
  /** 置く前に選んでいるチップを消す。 */
  clearSelection: boolean;
};

/** コインの枚数の上限の知らせを読む。ほかの知らせは null。 */
export function rouletteMessageUpdate(message: Incoming): RouletteUpdate | null {
  if (message.type === "error" && message.code === "chip_limit") return { kind: "chipLimit" };
  return null;
}

/** 状態の知らせから、ROULETTE の画面がすること(BET中か、選択中のチップを消すか)を決める。 */
export function rouletteStateChanges(
  message: { type: string },
  state: Pick<RouletteViewSnapshot, "owner" | "round" | "room" | "deathmatch" | "practice">,
  accepted: string | undefined,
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
  };
}

/** 切断した時。終了した試合の結果は、見られるように残す。 */
export function rouletteStateAfterDisconnect<State extends { round: { phase?: string } }>(
  current: State | undefined,
) {
  return current?.round.phase === "finished" ? current : undefined;
}
