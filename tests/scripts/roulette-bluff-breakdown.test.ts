import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "vite-plus/test";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";

test("「bluff-breakdown」は、roulette のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "bluff-breakdown");
  assert.ok(entry);
  assert.equal(entry.game, "roulette");
  for (const file of entry.source)
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
});
