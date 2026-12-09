import type { RoomRequest } from '../../../shared/protocol.ts';
import { isChipDenomination } from '../../../src/game/state/chip-model.ts';

export function parseRoomRequest(raw: string): RoomRequest | null {
  let message: unknown;
  try { message = JSON.parse(raw); } catch { return null; }
  if (!message || typeof message !== 'object' || !('type' in message)) return null;

  const roundId = 'roundId' in message && typeof message.roundId === 'number'
    && Number.isSafeInteger(message.roundId) ? message.roundId : null;
  switch (message.type) {
    case 'join': {
      if (!('token' in message)) return { type: 'join' };
      return typeof message.token === 'string' && /^[a-f0-9-]{36}$/.test(message.token)
        ? { type: 'join', token: message.token } : null;
    }
    case 'place': {
      if (!('betId' in message) || typeof message.betId !== 'string' || !('values' in message)) return null;
      const { betId, values } = message;
      return roundId !== null && Array.isArray(values) && values.length > 0 && values.every(isChipDenomination)
        ? { type: 'place', betId, values, roundId } : null;
    }
    case 'undo':
    case 'start':
    case 'settlementDone':
      return roundId === null ? null : { type: message.type, roundId };
    default:
      return null;
  }
}
