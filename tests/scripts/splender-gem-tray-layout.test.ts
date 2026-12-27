import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { CHIP_DIAMETER_M, CHIP_THICKNESS_M } from "../../shared/games/common/state/chip-model.ts";
import layout from "../../src/games/splender-roulette/splender-table-layout.json" with { type: "json" };

const { gems } = layout;
const chipDiameter = gems.chipScale * CHIP_DIAMETER_M;

test("each gem channel is as wide as a gem chip", () => {
  assert.ok(gems.width >= chipDiameter);
  assert.ok(gems.width - chipDiameter <= 0.004);
});

test("partitions sit one chip width apart and stand above the chip centre", () => {
  assert.ok(gems.pitch > gems.width);
  assert.ok(gems.partitionHeight > chipDiameter / 2);
});

test("the visible gem stock fits in the channel depth", () => {
  const rowLength = gems.visibleChips * gems.chipScale * CHIP_THICKNESS_M;
  assert.ok(rowLength < gems.depth - 2 * gems.frontInset);
});

test("the wild tray stays clear of the five colour channels", () => {
  const lastColour = gems.firstX + 4 * gems.pitch + gems.width / 2;
  assert.ok(gems.wildX - gems.width / 2 > lastColour);
});
