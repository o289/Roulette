import { expect, test } from "@playwright/test";
import { openDevLab, selectDemo } from "./helpers/dev-lab.ts";

test("再生のボタンを押すと、開発パネルが閉じる", async ({ page }) => {
  await openDevLab(page, "other");
  await selectDemo(page, "SIMPLEの順位・試合結果");
  await page.getByRole("button", { name: "順位変動を再生" }).click();
  await expect(page.getByRole("complementary", { name: /開発パネル/ })).toBeHidden();
});

test("閉じたパネルを開き直すと、選んでいたデモのまま表示される", async ({ page }) => {
  await openDevLab(page, "other");
  await selectDemo(page, "SIMPLEの順位・試合結果");
  await page.getByRole("button", { name: "順位変動を再生" }).click();
  await page.getByRole("button", { name: "開発パネル", exact: true }).click({ timeout: 5000 });
  await expect(page.getByRole("button", { name: "SIMPLEの順位・試合結果" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("設定を変えても、開発パネルは閉じない", async ({ page }) => {
  await openDevLab(page, "other");
  await selectDemo(page, "デスマッチの脱落演出");
  await page.getByRole("checkbox", { name: "効果音" }).click();
  await expect(page.getByRole("complementary", { name: /開発パネル/ })).toBeVisible();
});
