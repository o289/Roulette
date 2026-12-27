import type { Scheduler } from "../core/ports/scheduler.ts";

/** 接続している人がいない部屋の保存データは、この時間が過ぎたら消す。 */
export const ROOM_IDLE_MS = 24 * 60 * 60 * 1000;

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
