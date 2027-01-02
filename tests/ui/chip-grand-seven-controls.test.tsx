// @vitest-environment jsdom
// Issue #231: GRAND SEVEN の額面ボタン。
import assert from "node:assert/strict";
import { screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { button, click, makeState, openMatch, useGrandSevenTest } from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();

test("SPLENDER と GRAND SEVEN の額面ボタンに2.5は出ない(GRAND SEVEN)", async () => {
  await openMatch(
    makeState({
      mine: { pendingBet: 0, canBet: true, maxBet: 4_750, canDraw: true, canCashOut: true },
    }),
  );
  await click(button(/^追加BET/));
  assert.deepEqual(
    screen
      .getAllByRole("button")
      .map((element) => element.getAttribute("aria-label") ?? "")
      .filter((name) => name.endsWith("のコインを追加")),
    ["5", "10", "25", "100", "500", "1,000"].map((value) => `${value}のコインを追加`),
  );
});
