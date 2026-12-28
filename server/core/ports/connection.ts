import type { RoomMessage } from "../../../shared/protocol.ts";

export type SendRoomMessage = (message: RoomMessage) => void;

export interface RoomConnection {
  receive(raw: string): void;
  disconnect(): void;
}

/** 接続の処理が、送る知らせの中で見る項目。どのゲームの知らせも、この形を満たす。 */
export type OutgoingMessage = { type: string; code?: string; frame?: { spinning: boolean } };
