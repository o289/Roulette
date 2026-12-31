import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRetryingAsset } from "../../src/games/common/scene/chip-asset.ts";

/** `results` の順に成功("ok")か失敗("ng")を返す、読み込みの代わり。 */
function source(...results: ("ok" | "ng")[]) {
  let calls = 0;
  const waited: number[] = [];
  const load = createRetryingAsset(
    async () => {
      const result = results[calls++] ?? "ng";
      if (result === "ng") throw new Error("読み込み失敗");
      return "チップ";
    },
    async (ms) => void waited.push(ms),
  );
  return { load, waited, calls: () => calls };
}

test("チップの読み込みが1回失敗しても、1秒後の読み直しで取得できる", async () => {
  const chip = source("ng", "ok");
  assert.equal(await chip.load(), "チップ");
  assert.deepEqual(chip.waited, [1000]);
});

test("チップの読み込みがすべて失敗した後は、次の画面で読み直す", async () => {
  const chip = source("ng", "ng", "ng", "ok");
  assert.equal(await chip.load(), null);
  assert.deepEqual(chip.waited, [1000, 3000]);
  assert.equal(await chip.load(), "チップ");
});

test("チップの読み込みに成功した後は、もう一度読み込まない", async () => {
  const chip = source("ok");
  await chip.load();
  await chip.load();
  assert.equal(chip.calls(), 1);
});

test("読み込み中に重ねて求めても、読み込みは1回", async () => {
  const chip = source("ok");
  await Promise.all([chip.load(), chip.load()]);
  assert.equal(chip.calls(), 1);
});
