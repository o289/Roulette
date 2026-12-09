import { randomInt } from 'node:crypto';
import { BET_CLOSE_MS, RESULT_REVEAL_MS } from '../../shared/round-timing.ts';
import { WheelPhysics } from '../../src/game/wheel/wheel-physics.ts';

const MAX_SETTLEMENT_WAIT_MS = 60_000;
const BROADCAST_INTERVAL_MS = 1000 / 30;

export function createWheelRuntime(room, logger) {
  let physics;
  let timer;
  let transition;
  let disposed = false;

  const fail = (roundId, error) => {
    logger.error(`[roulette] Spin failed: ${error}`);
    room.failSpin(roundId);
  };

  async function spin(roundId) {
    try {
      if (!physics) {
        const world = await WheelPhysics.create();
        if (disposed) { world.dispose(); return; }
        physics = world;
      }
      physics.launch(randomInt(2 ** 32));
      room.publishWheel(roundId, physics.state());
      let lastTick = performance.now();
      timer = setInterval(() => {
        try {
          const now = performance.now();
          physics.advance((now - lastTick) / 1000);
          lastTick = now;
          const frame = physics.state();
          room.publishWheel(roundId, frame);
          if (frame.spinning) return;
          clearInterval(timer);
          if (!frame.finished) {
            fail(roundId, 'The ball did not settle.');
            return;
          }
          if (room.advance('result')) {
            transition = setTimeout(() => {
              if (room.beginSettlement()) {
                transition = setTimeout(() => room.expireSettlement(roundId), MAX_SETTLEMENT_WAIT_MS);
              }
            }, RESULT_REVEAL_MS);
          }
        } catch (error) {
          clearInterval(timer);
          fail(roundId, error);
        }
      }, BROADCAST_INTERVAL_MS);
    } catch (error) {
      if (!disposed) fail(roundId, error);
    }
  }

  return {
    playRound(roundId) {
      clearTimeout(transition);
      transition = setTimeout(() => {
        if (room.advance('spin')) void spin(roundId);
      }, BET_CLOSE_MS);
    },
    dispose() {
      disposed = true;
      clearInterval(timer);
      clearTimeout(transition);
      physics?.dispose();
    },
  };
}
