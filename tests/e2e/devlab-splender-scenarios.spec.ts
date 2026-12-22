import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import { openDevLab, selectDemo, waitForCanvas } from "./helpers/dev-lab.ts";

test("「貴族の選択中」を選ぶと、貴族の候補が表示される", async ({ page }) => {
  const watcher = watchConsole(page);
  await openDevLab(page, "splender-roulette");
  await selectDemo(page, "専用卓");
  await waitForCanvas(page);
  await page.getByLabel("状態のシナリオ").selectOption("貴族の選択中");
  await expect(page.getByLabel("候補の貴族")).toBeVisible({ timeout: 30_000 });
  expectNoConsoleErrors(watcher);
});

test("「他人の手番」を選ぶと、操作パネルが出ない", async ({ page }) => {
  const watcher = watchConsole(page);
  await openDevLab(page, "splender-roulette");
  await selectDemo(page, "専用卓");
  await waitForCanvas(page);
  await page.getByLabel("状態のシナリオ").selectOption("他人の手番");
  await expect(page.getByText("開発用 · アクション選択")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".splender-ui-panel")).toHaveCount(0);
  expectNoConsoleErrors(watcher);
});
