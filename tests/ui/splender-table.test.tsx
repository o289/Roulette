// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import SplenderTableDemo from "../../src/games/splender-roulette/table-demo.tsx";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/splender-roulette/table-scene.ts",
  () => import("./helpers/fake-table-scene.ts"),
);

useScreenTest();

const VIEWS = [
  ["ベット盤", "board"],
  ["ルーレット", "wheel"],
  ["結果", "result"],
  ["卓全体", "table"],
  ["宝石", "gems"],
  ["カード市場", "market"],
  ["貴族", "nobles"],
  ["SPLENDERエリア", "splender"],
] as const;

/** 3D卓の準備が終わる(読み込み中の表示が消える)まで待つ。 */
async function openTable() {
  const view = render(<SplenderTableDemo />);
  await waitFor(() => assert.ok(screen.queryByText("専用室を読み込み中") === null));
  return view.container;
}
const showScenario = (name: string) =>
  fireEvent.change(screen.getByLabelText("状態のシナリオ"), { target: { value: name } });

test("「貴族の選択中」を選ぶと、貴族の候補が表示される", async () => {
  await openTable();
  showScenario("貴族の選択中");
  assert.ok(await screen.findByLabelText("候補の貴族"));
});

test("「他人の手番」を選ぶと、操作パネルが出ない", async () => {
  const container = await openTable();
  showScenario("他人の手番");
  assert.ok(await screen.findByText("開発用 · アクション選択"));
  // 画面の要素を assert.equal に渡すと、失敗の時の説明作りでメモリを使い切るため、真偽で確かめる。
  assert.ok(container.querySelector(".splender-ui-panel") === null);
});

test("8つの視点のボタンを順に押すと、卓の視点がその名前に切り替わる", async () => {
  const container = await openTable();
  const table = container.querySelector("main.splender-live");
  for (const [name, view] of VIEWS) {
    fireEvent.click(screen.getByRole("button", { name: `視点: ${name}` }));
    assert.equal(table?.getAttribute("data-view"), view);
  }
});

test("「待機画面」を押すと、開始待機の画面が表示される", async () => {
  await openTable();
  fireEvent.click(screen.getByRole("button", { name: "待機画面" }));
  assert.ok(screen.getByLabelText("SPLENDER ROULETTEの開始待機"));
});
