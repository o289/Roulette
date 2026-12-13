import type { RouletteVariant } from '../../../shared/roulette.ts';
import type { CancelTimer, Scheduler } from '../ports/scheduler.ts';
import { BET_CLOSE_MS, RESULT_REVEAL_MS } from '../../../shared/round-timing.ts';
import { WheelPhysics } from '../../../src/game/wheel/wheel-physics.ts';
import type { createRoom } from './room-service.ts';

export const MAX_SETTLEMENT_WAIT_MS = 60_000;
const BROADCAST_INTERVAL_MS = 1000 / 30;

export function createWheelRuntime(room: ReturnType<typeof createRoom>, logger: { error(message: string): void },
  scheduler: Scheduler) {
  let physicsVariant: RouletteVariant | undefined;
  let physics: WheelPhysics | undefined;
  let stopTick: CancelTimer | undefined;
  let cancelTransition: CancelTimer | undefined;
  let disposed = false;
  let generation = 0;

  const fail = (roundId: number, error: unknown) => {
    logger.error(`[roulette] Spin failed: ${error}`);
    room.failSpin(roundId);
  };

  async function spin(roundId: number) {
    const active = generation;
    try {
      const variant = room.rouletteVariant();
      if (physicsVariant !== variant) {
        physics?.dispose();
        physics = undefined;
      }
      if (!physics) {
        const world = await WheelPhysics.create(variant);
        if (active !== generation) { world.dispose(); return; }
        physics = world;
        physicsVariant = variant;
      }
      const wheel = physics;
      wheel.launch(crypto.getRandomValues(new Uint32Array(1))[0]);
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
      if (active === generation) fail(roundId, error);
    }
  }

  async function startSpin(roundId: number) {
    if (!disposed && room.advance('spin')) await spin(roundId);
  }

  const playRound = (roundId: number) => {
    cancelTransition?.();
    cancelTransition = scheduler.after(BET_CLOSE_MS, () => { void startSpin(roundId); });
  };
  const cancelRound = () => {
    generation++;
    stopTick?.();
    cancelTransition?.();
  };
  const unbind = room.bindRoundDriver({ after: scheduler.after, playRound, cancelRound });

  return {
    startSpin,
    playRound,
    dispose() {
      unbind();
      disposed = true;
      cancelRound();
      physics?.dispose();
    },
  };
}
