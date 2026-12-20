import type { RoomMessage } from "../../../shared/protocol.ts";
import type { SendRoomMessage } from "../ports/connection.ts";

export function broadcast<Recipient extends { send: SendRoomMessage | null }>(
  recipients: Iterable<Recipient>,
  messageFor: (recipient: Recipient) => RoomMessage,
): void {
  for (const recipient of recipients) recipient.send?.(messageFor(recipient));
}
