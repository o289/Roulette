// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import DevLab from "../../src/app/routes/dev-lab.tsx";
import { useScreenTest } from "./helpers/screen.ts";

// 「その他」で最初に選ばれているデモ(カジノフロア)は、jsdom では空の画面に置き換える。
vi.mock("../../src/app/dev-lab/demos/roulette/casino-map.tsx", () => ({ default: () => null }));

useScreenTest();

const WAIT = { timeout: 20_000 };
const button = (name: string | RegExp) => screen.findByRole("button", { name }, WAIT);
/** パネルを開閉するボタン(「パネルを閉じる」または「開発パネル」)。 */
const toggle = () => screen.getByRole("button", { name: /^(パネルを閉じる|開発パネル)$/ });
const isOpen = () => toggle().getAttribute("aria-expanded") === "true";

async function openOther(demo: string) {
  render(<DevLab demo="other" />);
  fireEvent.click(await button(demo));
}

test("開発パネルの入口に、ゲームごとの一覧が出る", () => {
  render(<DevLab demo={null} />);
  assert.ok(screen.getByRole("heading", { name: "開発パネル" }));
  for (const label of ["ROULETTE", "SPLENDER ROULETTE", "その他", "本番プレビュー（入口）"])
    assert.ok(screen.getAllByRole("link", { name: new RegExp(label) }).length > 0, label);
});

test("再生のボタンを押すと、開発パネルが閉じる", async () => {
  await openOther("SIMPLEの順位・試合結果");
  const play = await button("順位変動を再生");
  assert.equal(isOpen(), true);
  fireEvent.click(play);
  assert.equal(isOpen(), false);
});

test("閉じたパネルを開き直すと、選んでいたデモのまま表示される", async () => {
  await openOther("SIMPLEの順位・試合結果");
  fireEvent.click(await button("順位変動を再生"));
  fireEvent.click(toggle());
  assert.equal(isOpen(), true);
  const selected = await button("SIMPLEの順位・試合結果");
  assert.equal(selected.getAttribute("aria-pressed"), "true");
});

test("設定を変えても、開発パネルは閉じない", async () => {
  await openOther("デスマッチの脱落演出");
  fireEvent.click(await screen.findByRole("checkbox", { name: "効果音" }, WAIT));
  assert.equal(isOpen(), true);
});
