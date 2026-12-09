import { ROOM_CODE_LENGTH } from '../../../shared/protocol.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const BYTE_LIMIT = 256 - (256 % ALPHABET.length);
export const ROOM_ID_ATTEMPTS = 8;

export function generateRoomId(): string {
  const random = new Uint8Array(ROOM_CODE_LENGTH);
  while (true) {
    let code = '';
    while (code.length < ROOM_CODE_LENGTH) {
      for (const byte of crypto.getRandomValues(random)) {
        if (byte >= BYTE_LIMIT) continue;
        code += ALPHABET[byte % ALPHABET.length];
        if (code.length === ROOM_CODE_LENGTH) break;
      }
    }
    if (/[A-Z]/.test(code) && /[0-9]/.test(code)) return code;
  }
}
