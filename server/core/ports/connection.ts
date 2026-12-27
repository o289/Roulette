import type { RoomMessage } from "../../../shared/protocol.ts";

export type SendRoomMessage = (message: RoomMessage) => void;

export interface RoomConnection {
  receive(raw: string): void;
  disconnect(): void;
}

/** 開発と本番の接続が、サーバーの返信から読み取るもの。ゲームの返信の型は、呼ぶ側が渡す。 */
export type ServerReply = {
  type: string;
  code?: unknown;
  frame?: { spinning: boolean };
};
