import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import { GRAND_SEVEN_FACES } from "../../shared/games/grand-seven/cards.ts";
import { MAX_BALANCE, MIN_BET } from "../../shared/games/grand-seven/rules.ts";

const chipLayout = () => import("../../src/games/grand-seven/scene/chip-layout.ts");
const tableLayout = () => import("../../src/games/grand-seven/scene/layout.ts");
const count = (stacks: readonly { chips: readonly unknown[] }[]) =>
  stacks.reduce((total, stack) => total + stack.chips.length, 0);

test("山札の全種類と裏面の絵がそろっている", () => {
  for (const face of [...GRAND_SEVEN_FACES, "back"]) {
    const file = new URL(`../../public/grand-seven/faces/${face}.webp`, import.meta.url);
    assert.ok(existsSync(file), `${face}.webp がある`);
    const bytes = readFileSync(file);
    assert.equal(bytes.toString("latin1", 0, 4), "RIFF", face);
    assert.equal(bytes.toString("latin1", 8, 12), "WEBP", face);
  }
});

test("BETの額が大きくても、チップの枚数は上限を超えない", async () => {
  const { betStacks } = await chipLayout();
  const spot = { x: 0.5, z: 0.3 };
  assert.equal(count(betStacks(0, "red", spot)), 0);
  for (const amount of [MIN_BET, 9_999, 1_000_000, 999_999_999, MAX_BALANCE]) {
    const stacks = betStacks(amount, "red", spot);
    const chips = count(stacks);
    // 1つの置き場に積むチップは、60枚を超えない。
    assert.ok(chips >= 1 && chips <= 60, `${amount} のチップが ${chips} 枚`);
    for (const stack of stacks) {
      // 1列は高くしすぎず(今の卓のチップの山と同じ12枚まで)、置き場の近くに置く。
      assert.ok(stack.chips.length <= 12, `${amount} の1列が ${stack.chips.length} 枚`);
      assert.ok(
        Math.hypot(stack.x - spot.x, stack.z - spot.z) <= 0.1,
        `${amount} の列が置き場から離れる`,
      );
    }
  }
});

test("山札・捨て札・トレーは、見せる数の上限を超えない", async () => {
  const { shownPileCards } = await tableLayout();
  const limits = [
    ["playerDeck", 12],
    ["dealerDeck", 12],
    ["discard", 6],
  ] as const;
  for (const [pile, limit] of limits) {
    assert.equal(shownPileCards(pile, 0), 0);
    assert.equal(shownPileCards(pile, limit - 1), limit - 1);
    assert.equal(shownPileCards(pile, 500), limit);
  }
  // トレーは11の溝に、1つの溝あたり10枚まで。縦に並べて、見えない面を省く。
  const { trayStacks } = await chipLayout();
  const tray = trayStacks();
  assert.ok(count(tray) > 0 && count(tray) <= 110, `トレーのチップが ${count(tray)} 枚`);
  for (const stack of tray) {
    assert.ok(stack.chips.length <= 10);
    assert.equal(typeof stack.uprightY, "number");
  }
});
