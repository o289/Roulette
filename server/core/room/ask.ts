import type { MaybePromise } from "../casino-games/game-room.ts";
import type { Scheduler } from "../ports/scheduler.ts";

/**
 * ゲームの部屋へ頼んで、返事を受ける。同じ場で返れば、その場で処理する。
 * `timeoutMs` を渡すと、その時間までに返事がなければ失敗にして、後から届いた返事は使わない。
 */
export function ask<T>(
  call: () => MaybePromise<T>,
  answered: (value: T) => void,
  failed: () => void,
  after?: Scheduler["after"],
  timeoutMs?: number,
) {
  let reply: MaybePromise<T>;
  try {
    reply = call();
  } catch {
    failed();
    return;
  }
  if (!(reply instanceof Promise)) {
    answered(reply);
    return;
  }
  let done = false;
  const finish = (next: () => void) => {
    if (done) return;
    done = true;
    cancel?.();
    next();
  };
  const cancel = timeoutMs === undefined ? undefined : after?.(timeoutMs, () => finish(failed));
  reply.then(
    (value) => finish(() => answered(value)),
    () => finish(failed),
  );
}
