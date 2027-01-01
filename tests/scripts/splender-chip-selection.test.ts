import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { boardBets } from "../../shared/games/common/board/board-model.ts";
import {
  canDropOn,
  canSelect,
  selectChip,
  selectedCoinValues,
  selectedGemCount,
  selectionAmount,
  selectionAsset,
  selectionPayload,
  undoSelection,
  type ChipSelection,
  type SelectedChip,
} from "../../src/games/splender-roulette/splender-chip-selection.ts";
import type { SplenderBalance } from "../../shared/games/splender-roulette/splender-roulette.ts";

const held: SplenderBalance = {
  coin: { 2.5: 0, 5: 2, 10: 1, 25: 0, 100: 3, 500: 0, 1000: 1 },
  ruby: 2,
  sapphire: 0,
  emerald: 5,
  diamond: 0,
  onyx: 0,
  wild: 1,
};
const coin = (value: 5 | 10 | 100 | 1000): SelectedChip => ({ kind: "coin", value });
const pick = (
  selection: ChipSelection,
  chip: SelectedChip,
  locked?: Parameters<typeof selectChip>[3],
) => selectChip(selection, chip, held, locked);

test("コインは額面ごとに、保有している枚数まで選べる", () => {
  let selection: ChipSelection = [];
  selection = pick(selection, coin(10));
  selection = pick(selection, coin(10));
  assert.deepEqual(selectedCoinValues(selection), [10], "10 は1枚しか持っていない");
  selection = pick(selection, coin(100));
  selection = pick(selection, coin(100));
  selection = pick(selection, coin(100));
  selection = pick(selection, coin(100));
  assert.deepEqual(selectedCoinValues(selection), [10, 100, 100, 100]);
  assert.equal(selectionAmount(selection), 310);
});

test("宝石は1個ずつ、保有している個数まで選べる", () => {
  let selection: ChipSelection = [];
  for (let i = 0; i < 4; i++) selection = pick(selection, { kind: "ruby" });
  assert.equal(selectedGemCount(selection, "ruby"), 2);
  assert.equal(selectionAmount(selection), 2);
  assert(!canSelect([], { kind: "sapphire" }, held, undefined), "持っていない宝石は選べない");
});

test("選択中の資産と違う資産は選べない(コインと宝石、宝石どうしを混ぜない)", () => {
  assert.equal(selectionAsset([]), null);
  const withCoin = pick([], coin(100));
  assert.equal(selectionAsset(withCoin), "coin");
  assert.equal(pick(withCoin, { kind: "ruby" }), withCoin);
  const withGem = pick([], { kind: "emerald" });
  assert.equal(selectionAsset(withGem), "emerald");
  assert.equal(pick(withGem, { kind: "ruby" }), withGem);
  assert.equal(pick(withGem, coin(100)), withGem);
  assert.equal(pick(withGem, { kind: "emerald" }).length, 2);
});

test("すでにBETを置いた資産が固定されているときは、その資産だけ選べる", () => {
  assert(canSelect([], coin(100), held, "coin"));
  assert(!canSelect([], { kind: "ruby" }, held, "coin"));
  assert(!canSelect([], coin(100), held, "ruby"));
  assert(canSelect([], { kind: "ruby" }, held, "ruby"));
});

test("戻すと最後に選んだ1枚が外れる", () => {
  const selection = pick(pick([], coin(100)), coin(10));
  assert.deepEqual(undoSelection(selection), [coin(100)]);
  assert.deepEqual(undoSelection([]), []);
});

test("サーバーへ送る内容は、コインは額面の列、宝石は個数", () => {
  assert.equal(selectionPayload([]), null);
  assert.deepEqual(selectionPayload(pick(pick([], coin(1000)), coin(100))), {
    asset: "coin",
    values: [1000, 100],
  });
  assert.deepEqual(selectionPayload(pick(pick([], { kind: "emerald" }), { kind: "emerald" })), {
    asset: "emerald",
    count: 2,
  });
});

test("万能宝石は外側の賭けに置けず、内側の賭けには置ける", () => {
  const outside = boardBets("jewelry").find((bet) => bet.type === "outside")!;
  const inside = boardBets("jewelry").find((bet) => bet.type === "straight")!;
  const wild = pick([], { kind: "wild" });
  assert(!canDropOn(wild, outside));
  assert(canDropOn(wild, inside));
  assert(canDropOn(pick([], { kind: "ruby" }), outside));
  assert(canDropOn(pick([], coin(100)), outside));
  assert(!canDropOn([], inside), "選択が空なら置けない");
});
