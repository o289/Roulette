// @vitest-environment jsdom
// 開発パネルの「統合テーブル」のボタンを確かめる。3Dは描けないので、にせ物に置き換える。
// 卓は、ブラウザの中だけで動く本番と同じサーバーの処理。時間は、偽の時計で進める。
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import DevLab from "../../src/app/routes/dev-lab.tsx";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();
beforeEach(() => {
  tableScene.reset();
  // 受付終了の演出は、アニメーションの終わりを待つ。jsdom にはないので、0.5秒後に終わる代わりを置く。
  Element.prototype.animate = () =>
    ({
      finished: new Promise((resolve) => setTimeout(resolve, 500)),
      cancel() {},
    }) as unknown as Animation;
  return () => vi.useRealTimers();
});

/** パネルは操作すると閉じるので、隠れているボタンも探す。 */
const button = (name: string) => screen.getByRole("button", { name, hidden: true });
const feedback = () => document.querySelector(".integrated-feedback")?.textContent ?? "";

/** 偽の時計を少しずつ進めて、条件がそろうまで待つ。 */
async function waitUntil(condition: () => boolean, label: string, limitMs = 120_000) {
  for (let passed = 0; !condition(); passed += 100) {
    assert.ok(passed < limitMs, `${label}にならない(画面の表示: ${feedback()})`);
    await act(() => vi.advanceTimersByTimeAsync(100));
  }
}

async function openTable() {
  render(<DevLab demo="roulette" />);
  fireEvent.click(await screen.findByRole("button", { name: "統合テーブル" }, { timeout: 20_000 }));
  await screen.findByRole("button", { name: "両替", hidden: true }, { timeout: 20_000 });
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "performance",
      "Date",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  await waitUntil(() => feedback().includes("ラウンド 1 · BET受付中"), "BET受付中");
  // 3D卓の準備が終わると、演出のボタンが押せる。
  await waitUntil(() => !(button("NPCのBET") as HTMLButtonElement).disabled, "卓の準備の完了");
}

test("開発パネルの「両替」を押すと、両替の窓が開く", async () => {
  await openTable();
  assert.equal(screen.queryByRole("dialog"), null);
  fireEvent.click(button("両替"));
  assert.ok(screen.getByRole("dialog", { name: "CHIP EXCHANGE" }));
});

test("「NPCのBET」は、押すと押せなくなり、後でまた押せる", async () => {
  await openTable();
  const npc = button("NPCのBET") as HTMLButtonElement;
  const { setBets } = tableScene.instances.at(-1)!;
  /** 3D卓に渡した、NPCの見本のBETの回数。 */
  const previews = () =>
    setBets.mock.calls.filter((call: unknown[]) =>
      (call[0] as { id: string }[] | undefined)?.some(({ id }) => id.startsWith("npc-preview-")),
    ).length;
  for (let count = 0; count < 2; count++) {
    assert.equal(npc.disabled, false);
    fireEvent.click(npc);
    assert.equal(npc.disabled, true);
    assert.equal(previews(), count + 1, "NPCのBETが卓に出る");
    await waitUntil(() => !npc.disabled, "また押せる状態", 10_000);
  }
});

test("開発パネルで、受付終了演出と配当演出が最後まで再生される", async () => {
  await openTable();

  const close = button("受付終了演出を試す") as HTMLButtonElement;
  assert.equal(close.disabled, false);
  fireEvent.click(close);
  assert.equal(close.disabled, true);
  await waitUntil(() => !close.disabled, "受付終了演出の終わり");

  // 出目は無作為。特定の数字は期待せず、最後まで進むことと、結果が出ることだけを見る。
  fireEvent.click(button("配当演出を試す"));
  await waitUntil(() => feedback().includes("BET締切"), "BET締切");
  await waitUntil(() => feedback().includes("回転中"), "回転中");
  await waitUntil(() => /結果発表 · 当選 \S+/.test(feedback()), "結果発表", 600_000);
  await waitUntil(() => feedback().includes("精算中"), "精算中");
  // サーバーは、演出が終わらなくても60秒で次へ進む。それより短い上限で、演出の終わりを確かめる。
  await waitUntil(() => feedback().includes("ラウンド 2 · BET受付中"), "次のラウンド", 30_000);
  const settlements = tableScene.instances.at(-1)!.playSettlement.mock.calls;
  assert.equal(settlements.length, 1, "精算の演出が1回流れる");
  assert.ok((settlements[0]![0] as unknown[]).length > 0, "BETが置かれた状態で精算する");
});
