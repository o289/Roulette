import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { hidesMatchControls } from "../../src/games/roulette/presentation/bet-outcome/bet-outcome-layout.ts";

const bets = [{ owner: "red", betId: "straight:17", amount: 100 }] as const;
// 回転中のBLUFF(右側の情報パネル)で、自分のBETがある状態。
const spinning = { outcomeShown: true, ranked: true, bets, owner: "red" } as const;

test("回転中に当たり目を出す時は、右側の情報パネルを出さない", () => {
  assert.equal(hidesMatchControls(spinning), true);
});

test("回転が終わると、情報パネルがまた出る", () => {
  assert.equal(hidesMatchControls({ ...spinning, outcomeShown: false }), false);
});

test("自分のBETがない人は、回転中も情報パネルが出る", () => {
  assert.equal(hidesMatchControls({ ...spinning, owner: "blue" }), false);
});

test("DEATH MATCHの左側のパネルは、回転中も出たまま", () => {
  assert.equal(hidesMatchControls({ ...spinning, ranked: false }), false);
});
