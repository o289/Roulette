import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { RoomMessage, RoomRequest, RoomSnapshot } from "../../shared/protocol.ts";
import type { Scheduler } from "../../server/core/ports/scheduler.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWheelRuntime } from "../../server/core/room/wheel-runtime.ts";
import { chipValue } from "../../src/game/state/chip-exchange.ts";

/**
 * 仮想時間のスケジューラ。`advance` で時間を進めると、期限が来たタイマーを順に実行する。
 * 実時間を待たずに、サーバーコアの時間による進行(BET締め切り、回転、結果発表)を最後まで進められる。
 */
function createVirtualScheduler() {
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

test("実際の物理演算で、BETから結果・精算・次のラウンドまでが、仮想時間で完走する", async () => {
  const virtual = createVirtualScheduler();
  const errors: string[] = [];
  const room = createRoom();
  const runtime = createWheelRuntime(
    room,
    { error: (message) => errors.push(message) },
    virtual.scheduler,
  );

  const messages: RoomMessage[] = [];
  const connection = room.connect((message) => messages.push(message), runtime.playRound);
  const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
  const snapshot = (): RoomSnapshot => {
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message.type === "state" || message.type === "joined") return message.state;
    }
    throw new Error("状態を受信していません");
  };
  send({ type: "join" });
  const opening = snapshot();
  assert.deepEqual(opening.round, { id: 1, phase: "open" });
  const openingValue = chipValue(opening.held);

  // 全体の黒/赤ではなく、1つの数字に10を置く。当たれば350の純増、外れれば10の減少。
  send({ type: "place", roundId: 1, betId: "straight:17", values: [10] });
  assert.equal(snapshot().bets.length, 1);
  send({ type: "start", roundId: 1 });
  assert.equal(snapshot().round.phase, "closed");

  const phases: string[] = ["closed"];
  const wheelFrames: number[] = [];
  let settlement: RoomSnapshot["settlement"] = null;
  let number: number | undefined;
  for (let i = 0; i < 20_000 && phases.at(-1) !== "settling"; i++) {
    if (!(await virtual.step())) await nextTurn();
    const round = snapshot().round;
    if (phases.at(-1) !== round.phase) phases.push(round.phase);
    if (round.phase === "result" && "number" in round) number = round.number;
    const frames = messages.filter((message) => message.type === "wheel").length;
    wheelFrames.push(frames);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(phases, ["closed", "spinning", "result", "settling"]);
  assert.ok(wheelFrames.at(-1)! > 30, "回転中のフレームが配信される");
  assert.ok(number !== undefined && Number.isInteger(number) && number >= 0 && number <= 36);

  settlement = snapshot().settlement;
  assert.ok(settlement, "精算の計画が配信される");
  const won = settlement.winning.some(({ bet }) => bet.id === "straight:17");
  assert.equal(won, number === 17);

  send({ type: "settlementDone", roundId: 1 });
  const next = snapshot();
  assert.deepEqual(next.round, { id: 2, phase: "open" });
  assert.deepEqual(next.bets, []);
  assert.equal(next.settlement, null);
  assert.equal(chipValue(next.held), openingValue + (won ? 350 : -10));

  runtime.dispose();
  connection.disconnect();
});
