import type { RoomRound } from '../../../shared/protocol.ts';

export type RoundAction = 'close' | 'spin' | 'result' | 'next';

export function advanceRound(round: RoomRound, action: RoundAction, winningPocket: number | null): RoomRound | null {
  switch (action) {
    case 'close':
      return (round.phase === 'open' || round.phase === 'retry') ? { ...round, phase: 'closed' } : null;
    case 'spin':
      return round.phase === 'closed' ? { ...round, phase: 'spinning' } : null;
    case 'result':
      return round.phase === 'spinning' && winningPocket !== null ? { id: round.id, phase: 'result', number: winningPocket } : null;
    case 'next':
      return round.phase === 'result' ? { id: round.id + 1, phase: 'open' } : null;
  }
}
