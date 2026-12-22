import { setImmediate as nextTurn } from "node:timers/promises";
import type { Scheduler } from "../../../server/core/ports/scheduler.ts";

/**
 * 仮想時間のスケジューラ。`advance` で時間を進めると、期限が来たタイマーを順に実行する。
 * 実時間を待たずに、サーバーコアの時間による進行(BET締め切り、回転、結果発表)を最後まで進められる。
 */
export function createVirtualScheduler() {
  type Timer = { at: number; interval?: number; callback: () => void };
  const timers = new Map<number, Timer>();
  let clock = 0;
  let sequence = 0;
  const scheduler: Scheduler = {
    now: () => clock,
    after(delayMs, callback) {
      const id = ++sequence;
      timers.set(id, { at: clock + delayMs, callback });
      return () => void timers.delete(id);
    },
    every(intervalMs, callback) {
      const id = ++sequence;
      timers.set(id, { at: clock + intervalMs, interval: intervalMs, callback });
      return () => void timers.delete(id);
    },
  };
  /** 次のタイマーを1つ実行する。実行するものがなければ false。 */
  async function step() {
    let nextId: number | undefined;
    for (const [id, timer] of timers) {
      if (nextId === undefined || timer.at < (timers.get(nextId)?.at ?? Infinity)) nextId = id;
    }
    if (nextId === undefined) return false;
    const timer = timers.get(nextId);
    if (!timer) return false;
    clock = Math.max(clock, timer.at);
    if (timer.interval === undefined) timers.delete(nextId);
    else timer.at += timer.interval;
    timer.callback();
    // 物理演算の初期化など、非同期の処理が進む時間を与える。
    await nextTurn();
    return true;
  }
  return { scheduler, step, now: () => clock, pending: () => timers.size };
}
