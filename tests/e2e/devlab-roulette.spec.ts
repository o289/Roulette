import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import { openDevLab, selectDemo, waitForCanvas } from "./helpers/dev-lab.ts";

// ソフトウェア描画の環境では、3Dシーンの準備と物理演算の回転に時間がかかる。
test.setTimeout(240_000);

const feedback = (page: import("@playwright/test").Page) => page.locator(".integrated-feedback");

test("ROULETTE の主な項目を、エラーなく開ける", async ({ page }) => {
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
