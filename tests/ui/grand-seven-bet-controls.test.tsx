// @vitest-environment jsdom
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import { test } from "vite-plus/test";
import { BetAmountControls } from "../../src/games/common/presentation/bet-amount-controls.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const controls = (showHeld?: boolean) => (
  <BetAmountControls
    owner="red"
    held={{ 2.5: 3, 5: 3, 10: 3, 25: 3, 100: 3, 500: 3, 1000: 3 }}
    denominations={[5, 10, 25, 100, 500, 1000]}
    selection={[]}
    locked={false}
    dragging={false}
    canUndo={false}
    showHeld={showHeld}
    onAdd={() => {}}
    onUndo={() => {}}
    onClear={() => {}}
  />
);

test("保有数を出さない指定では「保有」が出ず、指定がなければ今までどおり出る", () => {
  const view = render(controls(false));
  assert.doesNotMatch(document.body.textContent!, /保有/);
  assert.equal(screen.getAllByText(/選択：0枚/).length, 6);
  view.rerender(controls());
  assert.equal(screen.getAllByText("保有：3枚").length, 6);
});
