import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { CHECK_STEPS, runChecks, type CheckStep } from "../../scripts/check-app-before-push.ts";

const quiet = () => undefined;

test("工程は、型チェック → ビルド → 単体 → 結合 → 画面 → ブラウザ → E2E の順に実行される", () => {
  const ran: CheckStep[] = [];
  const result = runChecks(
    (step) => {
      ran.push(step);
      return 0;
    },
    CHECK_STEPS,
    quiet,
  );
  assert.deepEqual(CHECK_STEPS, [
    "typecheck",
    "build",
    "test:scaffold",
    "test:server",
    "test:ui",
    "test:browser",
    "test:e2e",
  ]);
  assert.deepEqual(ran, [...CHECK_STEPS]);
  assert.equal(result.ok, true);
});

test("途中の工程が失敗したら、後続を実行せず、失敗した工程を返す", () => {
  const ran: CheckStep[] = [];
  const messages: string[] = [];
  const result = runChecks(
    (step) => {
      ran.push(step);
      return step === "test:scaffold" ? 1 : 0;
    },
    CHECK_STEPS,
    (message) => messages.push(message),
  );
  assert.deepEqual(ran, ["typecheck", "build", "test:scaffold"]);
  assert.equal(result.ok, false);
  assert.equal(result.failedStep, "test:scaffold");
  assert.ok(messages.some((message) => message.includes("失敗した工程: test:scaffold")));
});

test("最初の工程が失敗したら、2つ目以降は実行しない", () => {
  const ran: CheckStep[] = [];
  const result = runChecks(
    (step) => {
      ran.push(step);
      return 2;
    },
    CHECK_STEPS,
    quiet,
  );
  assert.deepEqual(ran, ["typecheck"]);
  assert.equal(result.failedStep, "typecheck");
});
