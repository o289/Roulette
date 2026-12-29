import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** push 前に通す工程。単体 → 結合 → 画面 → ブラウザ → E2E の順に、型チェックとビルドの後で実行する。 */
export const CHECK_STEPS = [
  "typecheck",
  "build",
  "test:scaffold",
  "test:server",
  "test:ui",
  "test:browser",
  "test:e2e",
] as const;

export type CheckStep = (typeof CHECK_STEPS)[number];

/** 1つの工程を実行して、終了コードを返す。 */
export type StepRunner = (step: CheckStep) => number;

export type CheckResult = { readonly ok: boolean; readonly failedStep?: CheckStep };

const runNpmScript: StepRunner = (step) =>
  spawnSync("npm", ["run", step], { stdio: "inherit" }).status ?? 1;

/** 工程を順に実行する。1つでも失敗したら、後続は実行せず、失敗した工程を返す。 */
export function runChecks(
  run: StepRunner = runNpmScript,
  steps: readonly CheckStep[] = CHECK_STEPS,
  log: (message: string) => void = console.log,
): CheckResult {
  for (const [index, step] of steps.entries()) {
    log(`\n[check_app_before_push] (${index + 1}/${steps.length}) npm run ${step}`);
    if (run(step) !== 0) {
      log(`\n[check_app_before_push] 失敗した工程: ${step}(後続の工程は実行していません)`);
      return { ok: false, failedStep: step };
    }
  }
  log("\n[check_app_before_push] すべての工程が成功しました。");
  return { ok: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(runChecks().ok ? 0 : 1);
}
