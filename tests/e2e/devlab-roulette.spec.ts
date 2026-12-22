import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import { openDevLab, selectDemo, waitForCanvas, reopenPanel } from "./helpers/dev-lab.ts";

// ソフトウェア描画の環境では、3Dシーンの準備と物理演算の回転に時間がかかる。
test.setTimeout(240_000);

const feedback = (page: import("@playwright/test").Page) => page.locator(".integrated-feedback");

test("ROULETTE の全項目を、エラーなく開ける", async ({ page }) => {
  const watcher = watchConsole(page);
  await openDevLab(page, "roulette");

  // 統合テーブルは、3Dの準備が終わるまで、ボタンが押せない。
  await selectDemo(page, "統合テーブル");
  await waitForCanvas(page);
  await expect(feedback(page)).toContainText("BET受付中", { timeout: 90_000 });

  for (const label of ["ホイール", "BETボード", "コイン", "テーブル", "コイン描画計測"]) {
    await selectDemo(page, label);
    await waitForCanvas(page);
  }

  await selectDemo(page, "当選数字演出");
  await expect(page.getByTestId("result-reveal")).toBeVisible();

  expectNoConsoleErrors(watcher);
});

test("統合テーブルで、受付終了演出と配当演出が最後まで再生される", async ({ page }) => {
  test.setTimeout(420_000);
  const watcher = watchConsole(page);
  await openDevLab(page, "roulette");
  await selectDemo(page, "統合テーブル");
  await expect(feedback(page)).toContainText("ラウンド 1 · BET受付中", { timeout: 90_000 });

  // 受付終了演出: 始まると押せなくなり、終わるとまた押せる。BETは置かない。
  const closeDemo = page.getByRole("button", {
    name: "受付終了演出を試す",
    exact: true,
    includeHidden: true,
  });
  await expect(closeDemo).toBeEnabled({ timeout: 90_000 });
  await closeDemo.dispatchEvent("click");
  await expect(closeDemo).toBeDisabled();
  await expect(closeDemo).toBeEnabled({ timeout: 120_000 });
  await reopenPanel(page);

  // 配当演出: 本番と同じ経路で、BET → 締切 → 回転 → 結果 → 精算 → 次のラウンド。
  // 出目は無作為。特定の数字は期待せず、最後まで進むことと、結果が出ることだけを見る。
  const payout = page.getByRole("button", { name: "配当演出を試す", exact: true });
  await expect(payout).toBeEnabled();
  await payout.dispatchEvent("click");
  await expect(feedback(page)).toContainText("BET締切", { timeout: 30_000 });
  await expect(feedback(page)).toContainText("回転中", { timeout: 30_000 });
  await expect(feedback(page)).toContainText(/結果発表 · 当選 \S+/, { timeout: 120_000 });
  await expect(feedback(page)).toContainText("精算中", { timeout: 60_000 });
  await expect(feedback(page)).toContainText("ラウンド 2 · BET受付中", { timeout: 180_000 });

  expectNoConsoleErrors(watcher);
});

// 代表のポケット(数字、ゼロ、宝石)を選んで、再生できる。
for (const { pocket, label, color } of [
  { pocket: "17", label: "17", color: "black" },
  { pocket: "0", label: "0", color: "green" },
  { pocket: "41", label: "Amethyst", color: "amethyst" },
]) {
  test(`当選数字演出で、${label} を選んで再生できる`, async ({ page }) => {
    const watcher = watchConsole(page);
    await openDevLab(page, "roulette");
    await selectDemo(page, "当選数字演出");

    await page.getByRole("combobox").selectOption(pocket);
    await page.getByRole("button", { name: "再生・再再生" }).dispatchEvent("click");
    const reveal = page.getByTestId("result-reveal");
    await expect(reveal).toHaveAttribute("data-result-number", label);
    await expect(reveal).toHaveAttribute("data-result-color", color);
    await expect(reveal).toHaveClass(/is-playing/);

    expectNoConsoleErrors(watcher);
  });
}
