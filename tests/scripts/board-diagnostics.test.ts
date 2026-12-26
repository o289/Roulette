import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "vite-plus/test";

test("盤の診断コマンドが、最後まで成功する", () => {
  const result = spawnSync("npm", ["run", "diagnose:board"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});
