// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { test } from "vite-plus/test";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { defaultSplenderSettings } from "../../shared/splender-roulette.ts";
import { SplenderWaitingPanel } from "../../src/game/splender-roulette/splender-waiting-panel.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

type PanelUpdate = { initialCoins?: number; host?: boolean };

/** 開始待機の欄だけを表示し、部屋の状態を差し替えられるようにする(3Dは使わない)。 */
function openPanel() {
  let saved = defaultSplenderSettings();
  let host = true;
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
      feedback=""
      onStart={() => {}}
      onSettings={() => true}
      sendCommon={() => true}
      onInvite={() => {}}
      onLeave={() => {}}
      onReturn={() => {}}
      returnAllowed={false}
    />
  );
  const view = render(panel());
  fireEvent.click(screen.getByText("ゲームルール設定"));
  /** 部屋の更新を1回ぶん反映する。中身が同じでも、本番と同じく設定は新しいオブジェクトになる。 */
  return ({ host: nextHost = host, ...settings }: PanelUpdate = {}) => {
    host = nextHost;
    saved = { ...saved, ...settings } as typeof saved;
    view.rerender(panel());
  };
}

const coins = () => screen.getByLabelText<HTMLSelectElement>("開始コイン");
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "設定を保存" });

test("保存前に選んだ値は、他の人の入室などで部屋が更新されても残る", () => {
  const update = openPanel();
  fireEvent.change(coins(), { target: { value: "5000" } });
  update();
  assert.equal(coins().value, "5000");
  assert.equal(saveButton().disabled, false);
});

test("ホストを引き継いだ人には、保存されている最新の値が表示される", () => {
  const update = openPanel();
  update({ host: false });
  update({ initialCoins: 5000 });
  update({ host: true });
  assert.equal(coins().value, "5000");
  assert.equal(saveButton().disabled, true);
});

test("保存した設定が部屋に反映されると、「保存中…」が終わる", () => {
  const update = openPanel();
  fireEvent.change(coins(), { target: { value: "5000" } });
  fireEvent.click(saveButton());
  assert.ok(screen.getByRole("button", { name: "保存中…" }));
  update({ initialCoins: 5000 });
  assert.equal(saveButton().disabled, true);
  assert.equal(coins().matches(":disabled"), false);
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
