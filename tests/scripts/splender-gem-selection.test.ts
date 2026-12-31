import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import {
  gemTakeQuote,
  initialGemTakeSelection,
  setGemTakeMode,
  toggleGemTakeColor,
} from "../../src/games/splender-roulette/splender-gem-selection.ts";

test("異なる3色を各10個。選択と解除ができ、4色目は選べない", () => {
  const selection = (["ruby", "onyx", "sapphire"] as const).reduce(
    toggleGemTakeColor,
    initialGemTakeSelection,
  );
  assert.deepEqual(toggleGemTakeColor(selection, "emerald").colors, ["ruby", "onyx", "sapphire"]);
  assert.deepEqual(toggleGemTakeColor(selection, "onyx").colors, ["ruby", "sapphire"]);
  const quote = gemTakeQuote(selection, {
    coin: purseFromTotal(1000),
    ruby: 2,
    onyx: 7,
    sapphire: 0,
    emerald: 0,
    diamond: 0,
    wild: 0,
  });
  assert.equal(quote.reason, null);
  assert.deepEqual(quote.gemsAfter, { ruby: 12, onyx: 17, sapphire: 10 });
  assert.equal(quote.coinsAfter, 750);
});

test("同じ色を20個。モード変更で選択が消え、新しい色が前の色を置き換える", () => {
  const chosen = toggleGemTakeColor(initialGemTakeSelection, "ruby");
  const one = setGemTakeMode(chosen, 1);
  assert.deepEqual(one.colors, []);
  const swapped = toggleGemTakeColor(toggleGemTakeColor(one, "ruby"), "emerald");
  assert.deepEqual(swapped.colors, ["emerald"]);
  const quote = gemTakeQuote(swapped, {
    coin: purseFromTotal(1000),
    ruby: 0,
    onyx: 0,
    sapphire: 0,
    emerald: 3,
    diamond: 0,
    wild: 0,
  });
  assert.deepEqual(quote.gemsAfter, { emerald: 23 });
  assert.deepEqual(setGemTakeMode(swapped, 3).colors, []);
});

test("費用と不足を表示する", () => {
  const balance = {
    coin: purseFromTotal(50),
    ruby: 0,
    onyx: 0,
    sapphire: 0,
    emerald: 0,
    diamond: 0,
    wild: 0,
  };
  assert.match(gemTakeQuote(initialGemTakeSelection, balance).reason!, /あと 200 コイン/);
  assert.match(
    gemTakeQuote(initialGemTakeSelection, { ...balance, coin: purseFromTotal(250) }).reason!,
    /あと3色/,
  );
});
