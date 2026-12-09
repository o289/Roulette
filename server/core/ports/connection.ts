import type { RoomMessage } from '../../../shared/protocol.ts';

export type SendRoomMessage = (message: RoomMessage) => void;

export interface RoomConnection {
  receive(raw: string): void;
  disconnect(): void;
}
