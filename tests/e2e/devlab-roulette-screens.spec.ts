import { expect, test, type Page } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import { openDevLab, selectDemo, waitForCanvas, reopenPanel } from "./helpers/dev-lab.ts";

async function open(page: Page, demo: string) {
  await openDevLab(page, "roulette");
  await selectDemo(page, demo);
}

test("「待機画面」でNPCを追加すると、参加者が増える", async ({ page }) => {
  const watcher = watchConsole(page);
  await open(page, "待機画面");
  await expect(page.getByRole("heading", { name: "参加者 1 / 6" })).toBeVisible();
  await page.getByRole("button", { name: "NPCを追加" }).click();
  await expect(page.getByRole("heading", { name: "参加者 2 / 6" })).toBeVisible();
  expectNoConsoleErrors(watcher);
});

test("「観戦パネル」を選ぶと、生存者の表が表示される", async ({ page }) => {
  const watcher = watchConsole(page);
  await open(page, "観戦パネル");
  await expect(page.getByLabel("観戦パネル", { exact: true }).getByRole("table")).toBeVisible();
  expectNoConsoleErrors(watcher);
});

test("「試合の操作」を選ぶと、試合の進行パネルが表示される", async ({ page }) => {
  const watcher = watchConsole(page);
  await open(page, "試合の操作");
  await expect(page.getByLabel("DEATH MATCHの進行")).toBeVisible();
  expectNoConsoleErrors(watcher);
});

test("統合テーブルの「両替」を押すと、両替の画面が開く", async ({ page }) => {
  const watcher = watchConsole(page);
  await open(page, "統合テーブル");
  await waitForCanvas(page);
  await page.getByRole("button", { name: "両替", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expectNoConsoleErrors(watcher);
});

test("統合テーブルの「NPCのBET」は、繰り返し押せる", async ({ page }) => {
  const watcher = watchConsole(page);
  await open(page, "統合テーブル");
  await waitForCanvas(page);
  const button = page.getByRole("button", {
    name: "NPCのBET",
    exact: true,
    includeHidden: true,
  });
  for (let i = 0; i < 2; i++) {
    await expect(button).toBeEnabled({ timeout: 60_000 });
    await button.click();
    await expect(button).toBeDisabled();
    await reopenPanel(page);
  }
  await expect(button).toBeEnabled({ timeout: 60_000 });
  expectNoConsoleErrors(watcher);
});
