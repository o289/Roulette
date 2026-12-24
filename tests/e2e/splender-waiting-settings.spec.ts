import { expect, test, type Page } from "@playwright/test";
import type { PanelUpdate } from "./helpers/splender-waiting-harness.tsx";

/** 空のページに、開始待機の欄だけを表示する。 */
async function openPanel(page: Page) {
  await page.route("**/splender-waiting-test", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8>" }),
  );
  await page.goto("/splender-waiting-test");
  await page.addScriptTag({
    type: "module",
    url: "/tests/e2e/helpers/splender-waiting-harness.tsx",
  });
  await page.getByText("ゲームルール設定").click();
}

const update = (page: Page, change: PanelUpdate = {}) =>
  page.evaluate(
    (value) => (window as unknown as { updatePanel(change: PanelUpdate): void }).updatePanel(value),
    change,
  );

test("保存前に選んだ値は、他の人の入室などで部屋が更新されても残る", async ({ page }) => {
  await openPanel(page);
  const coins = page.getByLabel("開始コイン");
  await coins.selectOption("5000");
  await update(page);
  await expect(coins).toHaveValue("5000");
  await expect(page.getByRole("button", { name: "設定を保存" })).toBeEnabled();
});

test("ホストを引き継いだ人には、保存されている最新の値が表示される", async ({ page }) => {
  await openPanel(page);
  await update(page, { host: false });
  await update(page, { initialCoins: 5000 });
  await update(page, { host: true });
  await expect(page.getByLabel("開始コイン")).toHaveValue("5000");
  await expect(page.getByRole("button", { name: "設定を保存" })).toBeDisabled();
});

test("保存した設定が部屋に反映されると、「保存中…」が終わる", async ({ page }) => {
  await openPanel(page);
  await page.getByLabel("開始コイン").selectOption("5000");
  await page.getByRole("button", { name: "設定を保存" }).click();
  await expect(page.getByRole("button", { name: "保存中…" })).toBeVisible();
  await update(page, { initialCoins: 5000 });
  await expect(page.getByRole("button", { name: "設定を保存" })).toBeDisabled();
  await expect(page.getByLabel("開始コイン")).toBeEnabled();
});
