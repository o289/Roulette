import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { RoomMessage, RoomRequest, RoomSnapshot } from "../../shared/protocol.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWheelRuntime } from "../../server/core/games/roulette/wheel-runtime.ts";
import { chipValue } from "../../shared/games/common/state/chip-exchange.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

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
