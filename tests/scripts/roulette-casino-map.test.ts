import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "vite-plus/test";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";
import { CASINO_FLOOR_GAMES } from "../../shared/casino-games.ts";

test("「casino-map」は、roulette のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "casino-map");
  assert.ok(entry);
  assert.equal(entry.game, "roulette");
  for (const file of entry.source)
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
});

test("どのゲームの位置も、地図の範囲内にある", () => {
  for (const { id, placement } of CASINO_FLOOR_GAMES) {
    const { left, top } = placement;
    assert.ok(left >= 0 && left <= 100 && top >= 0 && top <= 100, id);
  }
});
