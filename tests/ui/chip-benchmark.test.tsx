// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import type { ChipBenchmarkMetrics } from "../../src/games/roulette/presentation/chip-benchmark-scene.ts";
import { ChipBenchmark } from "../../src/games/roulette/presentation/chip-benchmark.tsx";
import { useScreenTest } from "./helpers/screen.ts";

const scene = vi.hoisted(() => ({ report: (_metrics: unknown) => {}, resets: 0 }));
vi.mock("../../src/games/roulette/presentation/chip-benchmark-scene.ts", () => ({
  ChipBenchmarkScene: class {
    constructor(_host: unknown, report: (metrics: unknown) => void) {
      scene.report = report;
    }
    setCount() {}
    resetSamples() {
      scene.resets++;
    }
    dispose() {}
  },
}));

useScreenTest();

test("コインの枚数を変えると、計測値が「計測中」に戻る", () => {
  render(<ChipBenchmark />);
  const metrics: ChipBenchmarkMetrics = {
    fps: 60,
    p95: 16,
    drawCalls: 3,
    triangles: 100,
    dpr: 1,
    width: 800,
    height: 600,
  };
  act(() => scene.report(metrics));
  assert.ok(screen.getByText("60.0 / 16.0 ms"));
  // 今と同じ枚数を押しても、計測値は残る。
  fireEvent.click(screen.getByRole("button", { name: "1枚" }));
  assert.ok(screen.getByText("60.0 / 16.0 ms"));
  const resets = scene.resets;
  fireEvent.click(screen.getByRole("button", { name: "50枚" }));
  assert.ok(screen.getByText("計測中"));
  assert.equal(scene.resets, resets + 1);
});
