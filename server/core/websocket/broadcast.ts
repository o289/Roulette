export function broadcast<Recipient extends { send: ((message: never) => void) | null }>(
  recipients: Iterable<Recipient>,
  messageFor: (recipient: Recipient) => Parameters<NonNullable<Recipient["send"]>>[0],
): void {
  for (const recipient of recipients) recipient.send?.(messageFor(recipient) as never);
}
