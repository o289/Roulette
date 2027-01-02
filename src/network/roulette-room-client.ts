// ROULETTE の卓(専用の部屋)への接続。
import type { RouletteTableMessage } from "../../shared/games/roulette/roulette-protocol.ts";
import { connectDedicatedRoom } from "./dedicated-room-client.ts";
import { readRoomToken, type EnteredRoom } from "./room-client.ts";

/** 卓の命令の返事を待つ時間。過ぎたら、つなぎ直す。 */
const REPLY_TIMEOUT_MS = 8_000;

/** 部屋番号の卓へ、WebSocket でつなぐ関数を返す。合言葉は、共通の部屋と同じものを使う。 */
export function rouletteTableConnector(
  roomId: string,
): NonNullable<EnteredRoom["connectDedicated"]> {
  return ({ gameId, onMessage, onRetry }) =>
    connectDedicatedRoom<RouletteTableMessage>({
      gameId,
      roomId,
      name: "参加者",
      token: readRoomToken(roomId) ?? "",
      onMessage,
      onRetry,
      replyTimeoutMs: REPLY_TIMEOUT_MS,
    });
}
