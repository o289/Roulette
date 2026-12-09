import type { Scheduler } from '../core/ports/scheduler.ts';
import { BET_CLOSE_MS, RESULT_REVEAL_MS } from '../../shared/round-timing.ts';
import { MAX_SETTLEMENT_WAIT_MS } from '../core/room/wheel-runtime.ts';
import type { RoomRound } from '../../shared/protocol.ts';

export const workerScheduler: Scheduler = {
  now: () => performance.now(),
  after(delayMs, callback) {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
  every(intervalMs, callback) {
    const timer = setInterval(callback, intervalMs);
    return () => clearInterval(timer);
  },
};

// Alarms recover interrupted timers after the object restarts.
export function roundAlarmDelay(phase: RoomRound['phase']): number | undefined {
  switch (phase) {
    case 'closed': return BET_CLOSE_MS + 1_000;
    case 'spinning': return 55_000;
    case 'result': return RESULT_REVEAL_MS + 1_000;
    case 'settling': return MAX_SETTLEMENT_WAIT_MS;
    default: return undefined;
  }
}
