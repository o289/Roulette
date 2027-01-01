// Issue #231: 手持ち置き場は、7額面それぞれに4山。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  PLAYER_TRAY_STACK_LIMIT,
  PLAYER_TRAY_VISIBLE_LIMIT,
  playerTrayStackPoint,
} from "../../src/games/common/scene/player-tray-layout.ts";
import { TABLE_ANCHORS, TRAY_SLOT_INSET } from "../../src/games/common/scene/table-model.ts";
import { CHIP_DIAMETER_M } from "../../shared/games/common/state/chip-model.ts";

test("手持ち置き場は、7額面の各4山が、置き場からはみ出さず、重ならない", () => {
  assert.equal(PLAYER_TRAY_VISIBLE_LIMIT / PLAYER_TRAY_STACK_LIMIT, 4);
  const stacks = [2.5, 5, 10, 25, 100, 500, 1000].flatMap((value) =>
    Array.from({ length: 4 }, (_, stack) => ({
      name: `${value} の${stack + 1}山目`,
      ...playerTrayStackPoint(value as never, stack),
    })),
  );
  const tray = TABLE_ANCHORS.playerTray;
  const left = tray.x - tray.width / 2 + TRAY_SLOT_INSET;
  const right = tray.x + tray.width / 2 - TRAY_SLOT_INSET;
  for (const [index, stack] of stacks.entries()) {
    assert.ok(stack.x - CHIP_DIAMETER_M / 2 >= left, `${stack.name}: 左にはみ出す`);
    assert.ok(stack.x + CHIP_DIAMETER_M / 2 <= right, `${stack.name}: 右にはみ出す`);
    for (const other of stacks.slice(0, index))
      assert.ok(
        Math.hypot(stack.x - other.x, stack.z - other.z) >= CHIP_DIAMETER_M,
        `${stack.name} と ${other.name} が重なる`,
      );
  }
});
