import type { ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createSelectedChipLayout,
  layoutSelectedChips,
  ROULETTE_SELECTED_CHIP_AREA,
  PLAYER_CHIP_EXIT_Z,
  SELECTED_CHIP_ENTRY_Z,
  SELECTED_CHIP_VISIBLE_LIMIT,
  SELECTED_CHIPS_PER_STACK,
} from "../../src/games/common/scene/selected-chip-layout.ts";

// ROULETTE の選択チップの置き場の座標。Issue #54 で位置の計算を引数化する前に取った値で、
// 引数化の前後で座標が変わらないことを確かめる。
const round = (value: number) => Math.round(value * 1e6) / 1e6;
const values = (count: number) =>
  Array.from({ length: count }, (_, i) => ([5, 10, 100, 1000] as const)[i % 4]);
const summary = (count: number) =>
  layoutSelectedChips("red", values(count)).map((stack) => [
    round(stack.x),
    round(stack.z),
    stack.chips.length,
    stack.chips.map((chip) => chip.denomination).join(","),
  ]);

test("ROULETTE の選択チップの置き場の定数が変わらない", () => {
  assert.equal(round(SELECTED_CHIP_ENTRY_Z), 0.5605);
  assert.equal(SELECTED_CHIP_VISIBLE_LIMIT, 1240);
  assert.equal(SELECTED_CHIPS_PER_STACK, 10);
  assert.equal(round(PLAYER_CHIP_EXIT_Z), 1.99);
});

const SMALL: Record<number, unknown[]> = {
  "0": [],
  "1": [[0.4, 0.3765, 1, "5"]],
  "10": [[0.4, 0.3765, 10, "5,10,100,1000,5,10,100,1000,5,10"]],
  "11": [
    [0.4, 0.3765, 10, "5,10,100,1000,5,10,100,1000,5,10"],
    [0.448, 0.3765, 1, "100"],
  ],
  "25": [
    [0.4, 0.3765, 10, "5,10,100,1000,5,10,100,1000,5,10"],
    [0.448, 0.3765, 10, "100,1000,5,10,100,1000,5,10,100,1000"],
    [0.352, 0.3765, 5, "5,10,100,1000,5"],
  ],
};
for (const [count, expected] of Object.entries(SMALL)) {
  test(`選択チップ ${count} 枚の山の位置が変わらない`, () => {
    assert.deepEqual(summary(Number(count)), expected);
  });
}

// 枚数が多い場合は、山の数・x と z の合計・チップの総数で比べる。
const LARGE: Record<number, [number, number, number, number]> = {
  "100": [10, 4.24, 3.765, 100],
  "1240": [124, 49.6, 55.614, 1240],
  "1245": [124, 49.6, 55.614, 1240],
};
for (const [count, [stacks, sumX, sumZ, chips]] of Object.entries(LARGE)) {
  test(`選択チップ ${count} 枚の山の配置が変わらない`, () => {
    const result = layoutSelectedChips("red", values(Number(count)));
    assert.equal(result.length, stacks);
    assert.equal(round(result.reduce((sum, stack) => sum + stack.x, 0)), sumX);
    assert.equal(round(result.reduce((sum, stack) => sum + stack.z, 0)), sumZ);
    assert.equal(
      result.reduce((sum, stack) => sum + stack.chips.length, 0),
      chips,
    );
  });
}

test("置き場の位置は、ボードと手前の縁の引数で決まる", () => {
  const record = (value: number, id: string, owner: ChipOwner) => ({
    id,
    owner,
    denomination: 10 as const,
    location: String(value),
  });
  const base = createSelectedChipLayout(ROULETTE_SELECTED_CHIP_AREA, record);
  const moved = createSelectedChipLayout(
    {
      board: {
        ...ROULETTE_SELECTED_CHIP_AREA.board,
        x: ROULETTE_SELECTED_CHIP_AREA.board.x + 1,
        z: ROULETTE_SELECTED_CHIP_AREA.board.z - 0.2,
      },
      feltNearEdge: ROULETTE_SELECTED_CHIP_AREA.feltNearEdge - 0.2,
    },
    record,
  );
  const items = Array.from({ length: 25 }, (_, i) => i);
  const a = base.layout("red", items);
  const b = moved.layout("red", items);
  assert.equal(a.length, b.length);
  a.forEach((stack, i) => {
    assert.equal(round(b[i].x - stack.x), 1);
    assert.equal(round(b[i].z - stack.z), -0.2);
  });
  assert.equal(round(moved.entryZ - base.entryZ), -0.2);
  assert(moved.visibleLimit <= base.visibleLimit);
});

test("置き場は、チップ1枚の表現を差し替えて使える", () => {
  const layout = createSelectedChipLayout(
    ROULETTE_SELECTED_CHIP_AREA,
    (kind: "ruby" | "coin", id, owner) => ({ id, owner, location: kind }),
  );
  const stacks = layout.layout("red", ["ruby", "coin", "ruby"]);
  assert.deepEqual(
    stacks[0].chips.map((chip) => chip.location),
    ["ruby", "coin", "ruby"],
  );
});
