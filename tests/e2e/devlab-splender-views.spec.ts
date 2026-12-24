import { expect, test, type Page } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import { openDevLab, selectDemo, waitForCanvas } from "./helpers/dev-lab.ts";

const VIEWS = [
  ["ベット盤", "board"],
  ["ルーレット", "wheel"],
  ["結果", "result"],
  ["卓全体", "table"],
  ["宝石", "gems"],
  ["カード市場", "market"],
  ["貴族", "nobles"],
  ["SPLENDERエリア", "splender"],
] as const;

async function openTable(page: Page) {
  await openDevLab(page, "splender-roulette");
  await selectDemo(page, "専用卓");
  await waitForCanvas(page);
}

test("8つの視点のボタンを順に押すと、卓の視点がその名前に切り替わる", async ({ page }) => {
  const watcher = watchConsole(page);
  await openTable(page);
  for (const [name, view] of VIEWS) {
    const button = page.getByRole("button", { name: `視点: ${name}`, exact: true });
    await expect(button).toBeEnabled({ timeout: 60_000 });
    await button.click();
    await expect(page.locator("main.splender-live")).toHaveAttribute("data-view", view);
  }
  expectNoConsoleErrors(watcher);
});

test("「待機画面」を押すと、開始待機の画面が表示される", async ({ page }) => {
  const watcher = watchConsole(page);
  await openTable(page);
  await page.getByRole("button", { name: "待機画面", exact: true }).click();
  await expect(page.getByLabel("SPLENDER ROULETTEの開始待機")).toBeVisible();
  expectNoConsoleErrors(watcher);
});
