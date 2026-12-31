// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { test } from "vite-plus/test";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { type SplenderSettings } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { SplenderWaitingPanel } from "../../src/games/splender-roulette/splender-waiting-panel.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

type PanelUpdate = {
  initialCoins?: number;
  host?: boolean;
  feedback?: string;
  npcPreferences?: SplenderSettings["npcPreferences"];
};

/** 開始待機の欄を表示し、部屋の状態を差し替えられるようにする(3Dは使わない)。 */
function openPanel({ host: initialHost = true } = {}) {
  let saved = defaultSplenderSettings();
  let host = initialHost;
  let feedback = "";
  const sent: SplenderSettings[] = [];
  const panel = () => (
    <SplenderWaitingPanel
      room={
        {
          role: host ? "host" : "participant",
          owner: "blue",
          players: ["red", "blue"],
          floor: { phase: "game" },
        } as unknown as RoomSnapshot
      }
      game={{ host: host ? "blue" : "red", me: "blue", phase: "waiting", settings: { ...saved } }}
      sceneReady
      commonPending={false}
      npcSettingsSynced
      starting={false}
      feedback={feedback}
      onStart={() => {}}
      onSettings={(settings) => {
        sent.push(settings);
        return true;
      }}
      sendCommon={() => true}
      onInvite={() => {}}
      onLeave={() => {}}
      onReturn={() => {}}
      returnAllowed={false}
    />
  );
  const view = render(panel());
  /** 部屋の更新を1回ぶん反映する。中身が同じでも、本番と同じく設定は新しいオブジェクトになる。 */
  const update = async ({
    host: nextHost = host,
    feedback: nextFeedback = feedback,
    ...settings
  }: PanelUpdate = {}) => {
    host = nextHost;
    feedback = nextFeedback;
    saved = { ...saved, ...settings };
    await act(async () => view.rerender(panel()));
  };
  return { update, sent };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => act(async () => void fireEvent.click(button(name)));
const coins = () =>
  within(screen.getByRole("group", { name: "開始コイン" })).getByRole("status").textContent;
const dialog = () => screen.queryByRole("dialog");

test("SPLENDERのルール設定: 確定前に選んだ値は、他の人の入室などで部屋が更新されても残る", async () => {
  const { update } = openPanel();
  await click("ゲームルール設定");
  await click("開始コインを次の候補に変更");
  await update();
  assert.equal(coins(), "20,000");
});

test("SPLENDERのルール設定: ホストを引き継いだ人には、保存されている最新の値が表示される", async () => {
  const { update } = openPanel({ host: false });
  await update({ initialCoins: 5000 });
  await update({ host: true });
  await click("ゲームルール設定");
  assert.equal(coins(), "5,000");
});

test("SPLENDERのルール設定: 確定した設定が部屋に反映されると、設定画面が閉じる", async () => {
  const { update, sent } = openPanel();
  await click("ゲームルール設定");
  await click("開始コインを次の候補に変更");
  await click("設定を確定する");
  assert.equal(sent[0]?.initialCoins, 20_000);
  assert.ok(button("保存中…"));
  await update({ initialCoins: 20_000 });
  assert.equal(dialog(), null);
});

test("SPLENDERのルール設定: 参加者は値を読むだけで、矢印と確定ボタンがない", async () => {
  openPanel({ host: false });
  await click("ゲームルール確認");
  assert.equal(coins(), "10,000");
  assert.equal(screen.queryByRole("button", { name: /候補に変更/ }), null);
  assert.equal(screen.queryByRole("button", { name: "設定を確定する" }), null);
  await click("閉じる");
  assert.equal(dialog(), null);
});

test("SPLENDERのルール設定: キャンセルすると何も送らず、開き直すと保存されている値になる", async () => {
  const { sent } = openPanel();
  await click("ゲームルール設定");
  await click("開始コインを次の候補に変更");
  await click("キャンセル");
  await click("ゲームルール設定");
  assert.equal(coins(), "10,000");
  assert.deepEqual(sent, []);
});

test("SPLENDERのルール設定: 失敗の知らせが来ると、失敗の文が出て画面は開いたままになる", async () => {
  const { update } = openPanel();
  await click("ゲームルール設定");
  await click("開始コインを次の候補に変更");
  await click("設定を確定する");
  await update({ feedback: "再接続しています。" });
  assert.match(dialog()!.textContent!, /設定を保存できませんでした/);
});

test("SPLENDERのルール設定: 確定する時、NPCの性格は最新の値を送る", async () => {
  const { update, sent } = openPanel();
  await click("ゲームルール設定");
  await click("開始コインを次の候補に変更");
  await update({ npcPreferences: ["random"] });
  await click("設定を確定する");
  assert.deepEqual(sent[0]?.npcPreferences, ["random"]);
});

test("SPLENDERのルール設定: 何も変えずに確定すると、何も送らずに閉じる", async () => {
  const { sent } = openPanel();
  await click("ゲームルール設定");
  await click("設定を確定する");
  assert.equal(dialog(), null);
  assert.deepEqual(sent, []);
});

/** 参加者と、そのうちのNPCを指定して、ホストの開始待機を表示する。 */
function openWaiting(players: string[], npcs: Record<string, { preference: string }> = {}) {
  render(
    <SplenderWaitingPanel
      room={
        {
          role: "host",
          owner: "blue",
          players,
          npcs,
          floor: { phase: "game" },
        } as unknown as RoomSnapshot
      }
      game={{ host: "blue", me: "blue", phase: "waiting", settings: defaultSplenderSettings() }}
      sceneReady
      commonPending={false}
      npcSettingsSynced
      starting={false}
      feedback=""
      onStart={() => {}}
      onSettings={() => true}
      sendCommon={() => true}
      onInvite={() => {}}
      onLeave={() => {}}
      onReturn={() => {}}
      returnAllowed={false}
    />,
  );
}
const startButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "ゲーム開始" });

test("SPLENDER待機画面: 人が1人でもNPCがいれば、開始ボタンを押せる", () => {
  openWaiting(["blue", "red"], { red: { preference: "random" } });
  assert.equal(startButton().disabled, false);
  assert.ok(screen.getByText("ゲームを開始できます"));
});

test("SPLENDER待機画面: 1人だけの時は、NPCを足すように案内する", () => {
  openWaiting(["blue"]);
  assert.equal(startButton().disabled, true);
  assert.ok(screen.getByText(/NPCを追加するか/));
});

test("SPLENDERのルール設定: 待機欄の見た目を受けないように、設定画面は待機欄の外に開く", async () => {
  openPanel();
  await click("ゲームルール設定");
  // 要素そのものを比べると、失敗した時の差分が大きすぎるので、有無だけを比べる。
  assert.ok(!dialog()!.closest(".room-waiting"), "設定画面が待機欄の中にある");
});
