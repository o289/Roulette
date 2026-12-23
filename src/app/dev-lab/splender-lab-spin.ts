import { createWheelSpinner } from "../../../server/core/room/wheel-spinner.ts";
import type { Scheduler } from "../../../server/core/ports/scheduler.ts";
import {
  finishSpin,
  restartSpin,
  type Match,
} from "../../../server/core/splender-roulette/state.ts";
import type { WheelPhysicsState } from "../../game/wheel/wheel-physics.ts";

export type LabWheelFrame = { gameId: string; round: number; state: WheelPhysicsState };

/**
 * 開発パネルの SPLENDER ROULETTE 専用卓/専用室で、ホイールを回す。
 * 本番の部屋と同じ `createWheelSpinner`(実時間の物理演算)を使い、出目は指定しない。
 */
export function createSplenderLabSpin(
  scheduler: Scheduler,
  events: { frame(frame: LabWheelFrame): void; settled(): void },
) {
  let active: Match | undefined;
  const spinning = (round: number) =>
    active && active.round === round && active.phase === "spinning" ? active : undefined;
  const spinner = createWheelSpinner(
    {
      variant: () => "jewelry",
      publishWheel(round, state) {
        const match = spinning(round);
        if (match) events.frame({ gameId: match.gameId, round, state });
      },
      failSpin(round) {
        const match = spinning(round);
        if (!match || !restartSpin(match, Date.now())) return;
        active = undefined;
        events.settled();
      },
      finishSpin(round, pocket) {
        const match = spinning(round);
        if (match && finishSpin(match, pocket, Date.now())) events.settled();
      },
    },
    console,
    scheduler,
    "splender-lab",
  );

  return {
    /** 試合の段階に合わせて、回し始めるか、止める。何度呼んでもよい。 */
    sync(match: Match) {
      if (match === active && match.phase === "spinning") return;
      if (active) spinner.cancel();
      active = match.phase === "spinning" ? match : undefined;
      if (active) void spinner.spin(active.round);
    },
    dispose() {
      active = undefined;
      spinner.dispose();
    },
  };
}
