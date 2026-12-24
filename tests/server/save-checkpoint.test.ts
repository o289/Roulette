import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { saveCheckpoint } from "../../server/prod/save-checkpoint.ts";

test("部屋の保存に失敗すると、理由が記録に残る", async () => {
  const failure = new Error("value too large");
  const logged: unknown[][] = [];
  await saveCheckpoint({ put: () => Promise.reject(failure) }, "room", {}, (...entry) =>
    logged.push(entry),
  );
  assert.equal(logged.length, 1);
  assert.ok(logged[0]!.includes(failure));
});
