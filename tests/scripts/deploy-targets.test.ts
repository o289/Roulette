import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vite-plus/test";

/** 配備先を選ぶステップのシェルを、ワークフローから取り出す。 */
function selectionScript() {
  const lines = readFileSync(".github/workflows/deploy.yml", "utf8").split("\n");
  const step = lines.findIndex((line) => line.includes("name: Resolve deployment targets"));
  const start = lines.findIndex((line, index) => index > step && line.trim() === "run: |");
  assert.ok(step >= 0 && start >= 0, "配備先を選ぶステップがある");
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line && !line.startsWith("          ")) break;
    body.push(line.slice(10));
  }
  return body.join("\n");
}

function targets(env: Record<string, string>) {
  const directory = mkdtempSync(join(tmpdir(), "deploy-targets-"));
  const output = join(directory, "output");
  try {
    execFileSync("bash", ["-eo", "pipefail", "-c", selectionScript()], {
      env: {
        ...process.env,
        WORKER_CONFIG: "server/prod/wrangler.jsonc",
        GITHUB_OUTPUT: output,
        TARGET: "",
        ...env,
      },
    });
    return readFileSync(output, "utf8").trim().split("\n");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("mainへのpushでは、変わったファイルに関係なく画面とサーバーの両方を配備する", () => {
  // 差分がないpush(前と後が同じコミット)でも、両方を選ぶ。
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.deepEqual(targets({ EVENT: "push", BEFORE: head, GITHUB_SHA: head }), [
    "pages=true",
    "worker=true",
  ]);
});

test("手動の配備では、選んだ先だけを配備する", () => {
  const manual = (TARGET: string) => targets({ EVENT: "workflow_dispatch", TARGET });
  assert.deepEqual(manual("pages"), ["pages=true", "worker=false"]);
  assert.deepEqual(manual("worker"), ["pages=false", "worker=true"]);
  assert.deepEqual(manual("all"), ["pages=true", "worker=true"]);
});
