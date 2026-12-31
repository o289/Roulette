import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createMarketRefresh } from "../../src/games/splender-roulette/market-refresh.ts";

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** 表示中の市場が "A" の画面。エラー表示の状態と、読み直しの待ちを記録する。 */
function screen() {
  let error = false;
  const waiting: (() => void)[] = [];
  const market = createMarketRefresh(
    "A",
    (value) => (error = value),
    () => new Promise<void>((resolve) => waiting.push(resolve)),
  );
  const loads: string[] = [];
  return {
    loads,
    error: () => error,
    /** `results` の順に成功("ok")か失敗("ng")する市場の更新を求める。 */
    async show(key: string, ...results: ("ok" | "ng")[]) {
      let count = 0;
      market.show(key, async () => {
        loads.push(key);
        if ((results[count++] ?? "ng") === "ng") throw new Error("更新失敗");
      });
      await settle();
    },
    /** 次の読み直しまでの時間が過ぎた。 */
    async elapse() {
      waiting.shift()?.();
      await settle();
    },
  };
}

test("カード市場の更新が失敗しても、読み直しで成功するとエラー表示が消える", async () => {
  const view = screen();
  await view.show("B", "ng", "ok");
  assert.equal(view.error(), true);
  await view.elapse();
  assert.equal(view.error(), false);
});

test("カード市場の読み直しがすべて失敗すると、エラー表示が残る", async () => {
  const view = screen();
  await view.show("B");
  await view.elapse();
  await view.elapse();
  assert.equal(view.loads.length, 3);
  assert.equal(view.error(), true);
});

test("次のカード市場の更新に成功すると、エラー表示が消える", async () => {
  const view = screen();
  await view.show("B");
  await view.elapse();
  await view.elapse();
  await view.show("C", "ok");
  assert.equal(view.error(), false);
});

test("カード市場が変わった後は、古い内容を読み直さない", async () => {
  const view = screen();
  await view.show("B");
  await view.show("C", "ok");
  await view.elapse();
  assert.deepEqual(view.loads, ["B", "C"]);
  assert.equal(view.error(), false);
});

test("表示済みや読み込み中のカード市場は、もう一度読み込まない", async () => {
  const view = screen();
  await view.show("A", "ok");
  await view.show("B", "ok");
  await view.show("B", "ok");
  assert.deepEqual(view.loads, ["B"]);
});
