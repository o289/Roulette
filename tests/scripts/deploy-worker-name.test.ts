import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";

test("画面の配備では、末尾カンマのある設定ファイルからWorkerの名前を読める", () => {
  // 配備の手順の行を取り出して、本物の設定ファイルを読ませる。
  const line = readFileSync(".github/workflows/deploy.yml", "utf8")
    .split("\n")
    .find((text) => text.trim().startsWith("worker=$("));
  assert.ok(line, "Workerの名前を読む手順がある");
  const name = execFileSync(
    "bash",
    ["-eo", "pipefail", "-c", `${line.trim()}\nprintf '%s' "$worker"`],
    {
      encoding: "utf8",
      env: { ...process.env, WORKER_CONFIG: "server/prod/wrangler.jsonc" },
    },
  );
  assert.equal(name, "roulette-room");
});
