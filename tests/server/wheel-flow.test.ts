// ROULETTE と SPLENDER ROULETTE が共通で使う、ホイールの回転の流れ。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createWheelFlow,
  snapAtStart,
  snapFirstAndStopped,
} from "../../src/games/common/wheel/wheel-flow.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";

function fakeWheel() {
  const calls: string[] = [];
  return {
    calls,
    prepareAudio: () => void calls.push("音の準備"),
    receiveRoomFrame: (frame: WheelPhysicsState, snap: boolean) =>
      void calls.push(`コマ${frame.elapsed}${snap ? "(すぐ合わせる)" : ""}`),
    pauseRoomPlayback: () => void calls.push("再生を止める"),
    reset: () => void calls.push("最初の状態"),
  };
}

const frame = (elapsed: number, spinning = true) =>
  ({ elapsed, spinning, finished: !spinning }) as WheelPhysicsState;

test("回転が始まると、ホイールの音の準備が1回だけ呼ばれる", () => {
  const wheel = fakeWheel();
  const flow = createWheelFlow(wheel, snapAtStart);
  flow.receive(frame(0));
  flow.receive(frame(1));
  flow.receive(frame(2, false));
  assert.equal(wheel.calls.filter((call) => call === "音の準備").length, 1);
  assert.equal(wheel.calls[0], "音の準備");
});

test("すぐ位置を合わせるコマは、ROULETTEは回転の始まり、SPLENDERは最初のコマと止まったコマ", () => {
  const spin = (rule: typeof snapAtStart) => {
    const wheel = fakeWheel();
    const flow = createWheelFlow(wheel, rule);
    for (const value of [frame(0), frame(1), frame(2, false)]) flow.receive(value);
    return wheel.calls.filter((call) => call.startsWith("コマ"));
  };
  assert.deepEqual(spin(snapAtStart), ["コマ0(すぐ合わせる)", "コマ1", "コマ2"]);
  assert.deepEqual(spin(snapFirstAndStopped), [
    "コマ0(すぐ合わせる)",
    "コマ1",
    "コマ2(すぐ合わせる)",
  ]);
});

test("次のラウンドになると、ホイールが最初の状態に戻り、次の回転でも最初のコマが扱われる", () => {
  const wheel = fakeWheel();
  const flow = createWheelFlow(wheel, snapFirstAndStopped);
  flow.receive(frame(1));
  flow.newRound();
  flow.receive(frame(5));
  assert.deepEqual(wheel.calls, [
    "音の準備",
    "コマ1(すぐ合わせる)",
    "最初の状態",
    "音の準備",
    "コマ5(すぐ合わせる)",
  ]);
});

test("通信が切れると、ホイールの再生が止まる", () => {
  const wheel = fakeWheel();
  createWheelFlow(wheel, snapAtStart).pause();
  assert.deepEqual(wheel.calls, ["再生を止める"]);
});
