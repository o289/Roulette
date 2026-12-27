// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { test } from "vite-plus/test";
import SplenderPayoutSummaryDemo from "../../src/app/dev-lab/demos/splender-roulette/splender-payout-summary.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

test("精算表の宝石の行は、宝石の画像を出し、コインの行は画像を出さない", async () => {
  render(<SplenderPayoutSummaryDemo />);
  fireEvent.click(screen.getByRole("button", { name: "精算表を再生" }));
  const images = await screen.findAllByRole("img", { name: "ruby" });
  assert.equal(images[0].getAttribute("src"), "/splender-roulette/gems/ruby.png");
  // 宝石の行は2つで、BET、戻り、手持ちのうち0でない所に画像が出る。
  assert.equal(images.length, 5);
  assert.equal(screen.queryAllByRole("img", { name: "coin" }).length, 0);
});
