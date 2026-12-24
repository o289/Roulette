import type { Page } from "@playwright/test";

/** ページで起きた `console.error` と未処理の例外を集める。 */
export type ConsoleWatcher = {
  /** これまでに集めたエラーの文面。 */
  readonly errors: readonly string[];
};

export function watchConsole(page: Page): ConsoleWatcher {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return { errors };
}

/** テストの最後に呼ぶ。エラーが1件でもあれば、その内容を出して失敗させる。 */
export function expectNoConsoleErrors(watcher: ConsoleWatcher): void {
  if (watcher.errors.length > 0) {
    throw new Error(
      `コンソールにエラーが ${watcher.errors.length} 件ありました:\n${watcher.errors.join("\n")}`,
    );
  }
}
