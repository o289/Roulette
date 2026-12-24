import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";

test("開発パネルの入口に、ゲームごとの一覧が出る", async ({ page }) => {
  const watcher = watchConsole(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "開発パネル" })).toBeVisible();
  for (const label of ["ROULETTE", "SPLENDER ROULETTE", "その他", "本番プレビュー（入口）"]) {
    await expect(page.getByRole("link", { name: new RegExp(label) }).first()).toBeVisible();
  }

  expectNoConsoleErrors(watcher);
});
