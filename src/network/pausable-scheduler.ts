import type { CancelTimer, Scheduler } from "../../server/core/ports/scheduler.ts";

/**
 * 時計を止められるスケジューラ(開発パネル用)。止めている間は時刻が進まず、タイマーも動かない。
 * 再開すると、止める前の残り時間から数え直す。
 */
export function createPausableScheduler(base: Scheduler) {
  type Task = { resume(): void; hold(): void };
  const tasks = new Set<Task>();
  let pausedAt: number | null = null;
  /** これまで止めていた時間の合計。 */
  let stopped = 0;
  const now = () => (pausedAt ?? base.now()) - stopped;

  function add(task: Task): CancelTimer {
    tasks.add(task);
    if (pausedAt === null) task.resume();
    return () => {
      task.hold();
      tasks.delete(task);
    };
  }

  const scheduler: Scheduler = {
    now,
    after(delayMs, callback) {
      const due = now() + delayMs;
      let cancel: CancelTimer | undefined;
      const task: Task = {
        resume() {
          cancel = base.after(Math.max(0, due - now()), () => {
            tasks.delete(task);
            callback();
          });
        },
        hold: () => cancel?.(),
      };
      return add(task);
    },
    every(intervalMs, callback) {
      let cancel: CancelTimer | undefined;
      return add({
        resume: () => (cancel = base.every(intervalMs, callback)),
        hold: () => cancel?.(),
      });
    },
  };

  return {
    scheduler,
    pause() {
      if (pausedAt !== null) return;
      pausedAt = base.now();
      for (const task of tasks) task.hold();
    },
    resume() {
      if (pausedAt === null) return;
      stopped += base.now() - pausedAt;
      pausedAt = null;
      for (const task of tasks) task.resume();
    },
  };
}
