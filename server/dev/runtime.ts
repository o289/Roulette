import { randomInt } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { clearInterval, clearTimeout, setInterval, setTimeout } from 'node:timers';
import type { CancelTimer, Scheduler } from '../core/ports/scheduler.ts';
import type { createRoom } from '../core/room/room-service.ts';
import { BET_CLOSE_MS, RESULT_REVEAL_MS } from '../../shared/round-timing.ts';
import { WheelPhysics } from '../../src/game/wheel/wheel-physics.ts';

const MAX_SETTLEMENT_WAIT_MS = 60_000;
const BROADCAST_INTERVAL_MS = 1000 / 30;

export const nodeScheduler: Scheduler = {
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

export function createWheelRuntime(room: ReturnType<typeof createRoom>, logger: { error(message: string): void },
  scheduler: Scheduler = nodeScheduler) {
  let physics: WheelPhysics | undefined;
  let stopTick: CancelTimer | undefined;
  let cancelTransition: CancelTimer | undefined;
  let disposed = false;

  const fail = (roundId: number, error: unknown) => {
    logger.error(`[roulette] Spin failed: ${error}`);
    room.failSpin(roundId);
  };

  async function spin(roundId: number) {
    try {
      if (!physics) {
        const world = await WheelPhysics.create();
        if (disposed) { world.dispose(); return; }
        physics = world;
      }
      const wheel = physics;
      wheel.launch(randomInt(2 ** 32));
      room.publishWheel(roundId, wheel.state());
      let lastTick = scheduler.now();
      stopTick = scheduler.every(BROADCAST_INTERVAL_MS, () => {
        try {
          const now = scheduler.now();
          wheel.advance((now - lastTick) / 1000);
          lastTick = now;
          const frame = wheel.state();
          room.publishWheel(roundId, frame);
          if (frame.spinning) return;
          stopTick?.();
          if (!frame.finished) {
            fail(roundId, 'The ball did not settle.');
            return;
          }
          if (room.advance('result')) {
            cancelTransition = scheduler.after(RESULT_REVEAL_MS, () => {
              if (room.beginSettlement()) {
                cancelTransition = scheduler.after(MAX_SETTLEMENT_WAIT_MS, () => room.expireSettlement(roundId));
              }
            });
          }
        } catch (error) {
          stopTick?.();
          fail(roundId, error);
        }
      });
    } catch (error) {
      if (!disposed) fail(roundId, error);
    }
  }

  return {
    playRound(roundId: number) {
      cancelTransition?.();
      cancelTransition = scheduler.after(BET_CLOSE_MS, () => {
        if (room.advance('spin')) void spin(roundId);
      });
    },
    dispose() {
      disposed = true;
      stopTick?.();
      cancelTransition?.();
      physics?.dispose();
    },
  };
}
