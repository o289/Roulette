import type { RouletteVariant } from "../../../shared/games/common/roulette.ts";
import type { CancelTimer, Scheduler } from "../ports/scheduler.ts";
import {
  WheelPhysics,
  type WheelPhysicsState,
} from "../../../shared/games/common/wheel/wheel-physics.ts";

const BROADCAST_INTERVAL_MS = 1000 / 30;

/**
 * 物理演算でホイールを回すために、ゲームの部屋に求める操作。
 * ROULETTE の部屋と、SPLENDER ROULETTE の部屋が、それぞれこの口を満たす。
 * 結果が出た後の進め方(ROULETTE は精算の再生待ち、SPLENDER は配当へ)は、部屋ごとに別。
 */
export interface WheelHost {
  variant(): RouletteVariant;
  /** 最新のコマを、参加者へ送る。 */
  publishWheel(roundId: number, frame: WheelPhysicsState): void;
  /** 回転を続けられない(物理演算の失敗、ボールが止まらない)。BETを残して、やり直す。 */
  failSpin(roundId: number): void;
  /** ボールが止まった。`pocket` が出目。 */
  finishSpin(roundId: number, pocket: number): void;
}

/**
 * 実時間の物理演算でホイールを回す。出目は、物理演算が決める(外から指定する手段はない)。
 * 回転は、30fps で進めて、各コマを `host.publishWheel` へ渡す。
 */
export function createWheelSpinner(
  host: WheelHost,
  logger: { error(message: string): void },
  scheduler: Scheduler,
  label = "roulette",
) {
  let physicsVariant: RouletteVariant | undefined;
  let physics: WheelPhysics | undefined;
  let stopTick: CancelTimer | undefined;
  let disposed = false;
  let generation = 0;

  const fail = (roundId: number, error: unknown) => {
    logger.error(`[${label}] Spin failed: ${error}`);
    host.failSpin(roundId);
  };

  async function spin(roundId: number) {
    if (disposed) return;
    const active = generation;
    try {
      const variant = host.variant();
      if (physicsVariant !== variant) {
        physics?.dispose();
        physics = undefined;
      }
      if (!physics) {
        const world = await WheelPhysics.create(variant);
        if (active !== generation || disposed) {
          world.dispose();
          return;
        }
        physics = world;
        physicsVariant = variant;
      }
      const wheel = physics;
      wheel.launch(crypto.getRandomValues(new Uint32Array(1))[0]);
      host.publishWheel(roundId, wheel.state());
      let lastTick = scheduler.now();
      stopTick = scheduler.every(BROADCAST_INTERVAL_MS, () => {
        try {
          const now = scheduler.now();
          wheel.advance((now - lastTick) / 1000);
          lastTick = now;
          const frame = wheel.state();
          host.publishWheel(roundId, frame);
          if (frame.spinning) return;
          stopTick?.();
          if (!frame.finished || frame.result === null) {
            fail(roundId, "The ball did not settle.");
            return;
          }
          host.finishSpin(roundId, frame.result);
        } catch (error) {
          stopTick?.();
          fail(roundId, error);
        }
      });
    } catch (error) {
      if (active === generation) fail(roundId, error);
    }
  }

  /** 進行中の回転を止める(結果は出さない)。 */
  function cancel() {
    generation++;
    stopTick?.();
  }

  return {
    spin,
    cancel,
    dispose() {
      disposed = true;
      cancel();
      physics?.dispose();
      physics = undefined;
    },
  };
}
