// ROULETTE だけの通信(練習の終了、精算の完了、ホイールのコマ)。
import type { RoomMessage, RoomRequest, RoomSnapshot } from "../../shared/protocol.ts";

/**
 * 接続に足す、ROULETTE だけの送る操作。返事を待っている間も送れる。
 *
 * @param post 参加済みでつながっている時だけ送り、送ったかを返す
 */
export function rouletteActions(post: (request: RoomRequest) => boolean) {
  return {
    endPractice() {
      return post({ type: "endPractice" });
    },
    completeSettlement(roundId: number) {
      post({ type: "settlementDone", roundId });
    },
  };
}

/** ホイールのコマが今の回のものなら、部屋の状態へ足して返す。違えば、そのまま返す。 */
export function withWheelFrame(state: RoomSnapshot, message: RoomMessage): RoomSnapshot {
  return message.type === "wheel" && state.round.id === message.roundId
    ? { ...state, wheel: message.frame }
    : state;
}
