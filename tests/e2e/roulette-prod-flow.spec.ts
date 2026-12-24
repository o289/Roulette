import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import {
  ROULETTE_BOARD_17,
  addNpcAndStart,
  clickBoard,
  createRoomFromEntrance,
  enterGame,
  walkToGame,
} from "./helpers/prod-flow.ts";

// 描画が遅い環境でも、1ラウンド(BET → 回転 → 結果発表 → 精算 → 次のBET)を最後まで待てる長さ。
test.setTimeout(300_000);

test("ROULETTE: 入口から部屋を作り、NPCと1ラウンド(BET・回転・結果発表・精算)が進む", async ({
  page,
}) => {
  const watcher = watchConsole(page);

  await createRoomFromEntrance(page);
  await walkToGame(page, "roulette");
  await enterGame(page, page.getByRole("button", { name: "NPCを追加" }));
  await addNpcAndStart(page);

  // BET: コインを選んで、盤面に置き、確定する。置く場所は、出目と関係なく、どこでもよい。
  const addChip = page.getByRole("button", { name: "100のコインを追加" });
  await expect(addChip).toBeEnabled({ timeout: 90_000 });
  for (let count = 0; count < 3; count++) await addChip.dispatchEvent("click");
  await clickBoard(page, ROULETTE_BOARD_17);
  const confirm = page.getByRole("button", { name: "BETを確定" });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  await confirm.dispatchEvent("click");

  // 1ラウンドが、決まった順番で進む。出目や勝敗は指定せず、段階が進むことだけを確認する。
  const status = (text: RegExp) => page.getByText(text).first();
  await expect(status(/ラウンド 1 · 回転中/)).toBeVisible({ timeout: 90_000 });
  await expect(status(/ラウンド 1 · 結果発表 · 当選 \d+/)).toBeVisible({ timeout: 120_000 });
  await expect(status(/ラウンド 1 · 精算中/)).toBeVisible({ timeout: 90_000 });
  await expect(status(/ラウンド 2 · BET受付中/)).toBeVisible({ timeout: 120_000 });

  expectNoConsoleErrors(watcher);
});
