// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { ResultReveal } from "../../src/games/common/presentation/result-reveal.tsx";
import { RESULT_REVEAL_MS } from "../../shared/round-timing.ts";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const volumes: number[] = [];
const stops: number[] = [];
const node = () => ({ connect: (next: unknown) => next, disconnect() {} });
const param = () => ({
  value: 0,
  setValueAtTime() {},
  exponentialRampToValueAtTime() {},
  cancelScheduledValues() {},
  setTargetAtTime() {},
});
/** 音の代わり。鳴らした音量と、止めた時刻を控える。 */
class FakeAudio {
  currentTime = 0;
  state = "running";
  destination = {};
  private gains = 0;
  createGain() {
    const gain = { ...node(), gain: param(), context: this };
    // 1つの音につき2つ作る。1つ目が全体の音量。
    if (this.gains++ % 2 === 0) queueMicrotask(() => volumes.push(gain.gain.value));
    return gain;
  }
  createOscillator() {
    return {
      ...node(),
      frequency: param(),
      start() {},
      stop: (at: number) => void stops.push(at),
    };
  }
  createBiquadFilter() {
    return { ...node(), frequency: param() };
  }
}

beforeEach(() => {
  volumes.length = 0;
  stops.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeAudio);
});
afterEach(() => void vi.useRealTimers());

test("本番の当選数字演出は、指定がなければ決まった大きさと粒子で出て、キー操作を止める", () => {
  render(<ResultReveal number={17} />);
  const reveal = screen.getByTestId("result-reveal");
  const value = (name: string) => reveal.style.getPropertyValue(name);
  assert.equal(value("--result-duration"), `${RESULT_REVEAL_MS / 1000}s`);
  assert.equal(value("--number-scale"), "1");
  assert.equal(value("--frame-scale"), "1");
  assert.equal(value("--sheen-opacity"), "0.65");
  assert.equal(reveal.querySelectorAll(".gold-particle").length, 12);
  assert.equal(screen.queryByRole("combobox") === null, true);
  assert.equal(fireEvent.keyDown(reveal, { key: "Tab" }), false);
  assert.equal(fireEvent.keyDown(reveal, { key: "Enter" }), false);
});

test("当選数字演出は、時間が過ぎると終了し、完了を1回だけ知らせる", () => {
  const completed = vi.fn();
  const fading = vi.fn();
  render(<ResultReveal number={17} onFadeStart={fading} onComplete={completed} />);
  const reveal = () => screen.getByTestId("result-reveal");
  act(() => void vi.advanceTimersByTime(RESULT_REVEAL_MS - 501));
  assert.equal(fading.mock.calls.length, 0);
  act(() => void vi.advanceTimersByTime(1));
  assert.equal(fading.mock.calls.length, 1);
  assert.equal(completed.mock.calls.length, 0);
  assert.ok(reveal().classList.contains("is-playing"));
  act(() => void vi.advanceTimersByTime(500));
  assert.equal(completed.mock.calls.length, 1);
  assert.ok(reveal().classList.contains("is-finished"));
  act(() => void vi.advanceTimersByTime(RESULT_REVEAL_MS));
  assert.equal(completed.mock.calls.length, 1);
});

test("当選数字演出の音は、決まった音量で鳴り、画面を閉じると止まる", async () => {
  const view = render(<ResultReveal number={17} />);
  await act(async () => void vi.advanceTimersByTime(800));
  assert.deepEqual(volumes, [0.32, 0.32]);
  view.unmount();
  assert.equal(stops.filter((at) => at === 0.06).length, 2);
});
