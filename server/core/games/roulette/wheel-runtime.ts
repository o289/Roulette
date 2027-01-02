import { BLUFF_FRAME_MS, prepareBluffSpin, type simulateBluffSpin } from "./modes/bluff/spin.ts";
import type { CancelTimer, Scheduler } from "../../ports/scheduler.ts";
import {
  BET_CLOSE_MS,
  MAX_SETTLEMENT_WAIT_MS,
  RESULT_REVEAL_MS,
} from "../../../../shared/round-timing.ts";
import { createWheelSpinner } from "../../room/wheel-spinner.ts";
import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import type { WheelPhysicsState } from "../../../../shared/games/common/wheel/wheel-physics.ts";
import type { RoundDriver } from "./context.ts";
import type { PreparedSpin } from "./modes/bluff/round.ts";

/** ホイールの実行が、卓に求める操作。 */
export type WheelRoom = {
  rouletteVariant(): RouletteVariant;
  bindRoundDriver(driver: RoundDriver): () => void;
  advance(action: "spin" | "result"): unknown;
  beginSettlement(): boolean;
  expireSettlement(roundId: number): void;
  publishWheel(roundId: number, frame: WheelPhysicsState): void;
  failSpin(roundId: number): void;
  bluffSpin(roundId: number): PreparedSpin | undefined;
  acceptBluffSpin(roundId: number, spin: PreparedSpin): void;
  rejectBluffSpin(roundId: number): void;
};

export function createWheelRuntime(
  room: WheelRoom,
  logger: { error(message: string): void },
  scheduler: Scheduler,
) {
  let stopTick: CancelTimer | undefined;
  let cancelTransition: CancelTimer | undefined;
  let disposed = false;
  let generation = 0;

  let prepared:
    | { roundId: number; replay: NonNullable<Awaited<ReturnType<typeof simulateBluffSpin>>> }
    | undefined;
  let preparing: number | undefined;

  async function prepare(roundId: number) {
    if (disposed || preparing === roundId) return;
    const active = generation;
    preparing = roundId;
    try {
      const replay = await prepareBluffSpin(room.rouletteVariant());
      if (active !== generation) return;
      prepared = { roundId, replay };
      room.acceptBluffSpin(roundId, { seed: replay.seed, pocket: replay.pocket });
    } catch (error) {
      if (active === generation) {
        logger.error(`[roulette] BLUFF preparation failed: ${error}`);
        room.rejectBluffSpin(roundId);
      }
    } finally {
      if (preparing === roundId) preparing = undefined;
    }
  }

  function reveal(roundId: number) {
    if (!room.advance("result")) return;
    cancelTransition = scheduler.after(RESULT_REVEAL_MS, () => {
      if (room.beginSettlement()) {
        cancelTransition = scheduler.after(MAX_SETTLEMENT_WAIT_MS, () =>
          room.expireSettlement(roundId),
        );
      }
    });
  }

  async function replayBluff(roundId: number, checkpoint: PreparedSpin) {
    const active = generation;
    const replay =
      prepared?.roundId === roundId
        ? prepared.replay
        : await prepareBluffSpin(room.rouletteVariant(), checkpoint);
    if (active !== generation) return;
    const start = scheduler.now();
    room.publishWheel(roundId, replay.frames[0]);
    stopTick = scheduler.every(BLUFF_FRAME_MS, () => {
      try {
        const index = Math.min(
          replay.frames.length - 1,
          Math.floor((scheduler.now() - start) / BLUFF_FRAME_MS),
        );
        const frame = replay.frames[index];
        room.publishWheel(roundId, frame);
        if (frame.finished) {
          stopTick?.();
          reveal(roundId);
        }
      } catch (error) {
        stopTick?.();
        fail(roundId, error);
      }
    });
  }

  const fail = (roundId: number, error: unknown) => {
    logger.error(`[roulette] Spin failed: ${error}`);
    room.failSpin(roundId);
  };

  // 物理演算でホイールを回す部分は、SPLENDER ROULETTE と共通(`wheel-spinner.ts`)。
  // 結果が出た後の進め方(`reveal`)は、ROULETTE の部屋の進行。
  const spinner = createWheelSpinner(
    {
      variant: room.rouletteVariant,
      publishWheel: room.publishWheel,
      failSpin: room.failSpin,
      finishSpin: (roundId) => reveal(roundId),
    },
    logger,
    scheduler,
  );

  async function spin(roundId: number) {
    const active = generation;
    try {
      const checkpoint = room.bluffSpin(roundId);
      if (checkpoint) {
        await replayBluff(roundId, checkpoint);
        return;
      }
      await spinner.spin(roundId);
    } catch (error) {
      if (active === generation) fail(roundId, error);
    }
  }

  async function startSpin(roundId: number) {
    if (!disposed && room.advance("spin")) await spin(roundId);
  }

  const playRound = (roundId: number) => {
    cancelTransition?.();
    cancelTransition = scheduler.after(BET_CLOSE_MS, () => {
      void startSpin(roundId);
    });
  };
  const cancelRound = () => {
    generation++;
    prepared = undefined;
    preparing = undefined;
    stopTick?.();
    spinner.cancel();
    cancelTransition?.();
  };
  const unbind = room.bindRoundDriver({
    after: scheduler.after,
    playRound,
    cancelRound,
    prepareBluff: prepare,
  });

  return {
    startSpin,
    resumeBluff: spin,
    playRound,
    dispose() {
      unbind();
      disposed = true;
      cancelRound();
      spinner.dispose();
    },
  };
}
