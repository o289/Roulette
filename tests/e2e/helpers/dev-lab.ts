import { expect, type Page } from "@playwright/test";

/** `/?demo=<ゲームID>` を開く(ゲームID: `roulette` / `splender-roulette` / `other`)。 */
export async function openDevLab(page: Page, gameId: string): Promise<void> {
  await page.goto(`/?demo=${gameId}`);
  await expect(page.getByRole("complementary")).toBeVisible();
}

/** 左の一覧から、名前でデモを選ぶ。選ばれた状態になるまで待つ。 */
export async function selectDemo(page: Page, label: string): Promise<void> {
  const button = page.getByRole("button", { name: label, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** 再生のボタンを押すと閉じる開発パネルを、開き直す。 */
export async function reopenPanel(page: Page): Promise<void> {
  await page.getByRole("button", { name: "開発パネル", exact: true }).click();
  await expect(page.getByRole("complementary", { name: /の開発パネル$/ })).toBeVisible();
}

/** 3Dの描画面(`canvas`)が表示されるまで待つ。 */
export async function waitForCanvas(page: Page): Promise<void> {
  await expect(page.locator("canvas").first()).toBeVisible();
}
