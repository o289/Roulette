// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { stage } from "./helpers/fake-grand-seven-stage.tsx";
import {
  advance,
  button,
  click,
  join,
  makeState,
  openGrandSeven,
  pressable,
  receive,
  text,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();
beforeEach(() => {
  stage.holdReady = false;
});

const setting = (name: RegExp) => screen.getByRole("group", { name });
const value = (name: RegExp) => within(setting(name)).getByRole("status").textContent!;
const next = (name: RegExp) =>
  click(within(setting(name)).getByRole("button", { name: /次の候補に変更/ }));
const CHIPS = /初期チップ/;
const ROUNDS = /ラウンド/;
const SECONDS = /制限時間/;
const npcs = { blue: { number: 1, preference: "cautious" as const } };

test("ホストは初期チップ・ラウンド・制限時間を選べ、選んだ値が共通の部屋へ送られる", async () => {
  const { send } = await openGrandSeven();
  await click(button("ゲームルール設定"));
  await next(CHIPS);
  await next(ROUNDS);
  await next(SECONDS);
  await click(button("設定を確定する"));
  assert.deepEqual(
    send.mock.calls.map(([command]) => command),
    [
      {
        type: "updateSelectedGameSettings",
        gameId: "grand-seven",
        settings: { initialChips: 10_000, rounds: 10, turnSeconds: 45 },
      },
    ],
  );
});

test("参加者は設定を確認できるが、変えられない", async () => {
  const { send } = await openGrandSeven({
    host: false,
    settings: { initialChips: 20_000, rounds: 5, turnSeconds: 60 },
  });
  await click(button("ゲームルール確認"));
  assert.match(value(CHIPS), /20,000/);
  assert.match(value(ROUNDS), /5/);
  assert.match(value(SECONDS), /60/);
  assert.equal(screen.queryByRole("button", { name: /候補に変更/ }), null);
  assert.equal(screen.queryByRole("button", { name: "設定を確定する" }), null);
  assert.equal(send.mock.calls.length, 0);
});

test("何も選んでいない時は、5,000・7ラウンド・30秒を出す", async () => {
  await openGrandSeven();
  await click(button("ゲームルール設定"));
  assert.match(value(CHIPS), /^5,000/);
  assert.match(value(ROUNDS), /^7/);
  assert.match(value(SECONDS), /^30/);
});

test("ホストはNPCの追加・削除・性格の選択ができ、参加者は性格を確認できる", async () => {
  const { send } = await openGrandSeven({ npcs });
  await click(button("NPCを追加"));
  await act(async () => {
    fireEvent.change(screen.getByRole("combobox", { name: "NPC 01 の性格" }), {
      target: { value: "gambler" },
    });
  });
  await click(button("NPC 01 を削除"));
  assert.deepEqual(
    send.mock.calls.map(([command]) => command),
    [
      { type: "addNpc" },
      { type: "configureNpc", owner: "blue", preference: "gambler" },
      { type: "removeNpc", owner: "blue" },
    ],
  );

  cleanup();
  await openGrandSeven({ host: false, npcs });
  assert.match(text(), /堅実型/);
  assert.equal(screen.queryByRole("button", { name: "NPCを追加" }), null);
  assert.equal(screen.queryByRole("button", { name: "NPC 01 を削除" }), null);
  assert.equal(screen.queryByRole("combobox"), null);

  // 6人の部屋には、7人目のNPCを足せない。
  cleanup();
  const full = await openGrandSeven({
    players: ["red", "blue", "green", "black", "gold", "purple"],
    npcs,
  });
  assert.equal(pressable("NPCを追加"), false);
  assert.equal(full.send.mock.calls.length, 0);
});

test("待機画面から招待と退出ができ、ホストはゲーム選択へ戻れる", async () => {
  const host = await openGrandSeven();
  await click(button("部屋に招待"));
  assert.equal(host.onInvite.mock.calls.length, 1);
  await click(button("退出"));
  assert.equal(host.onLeave.mock.calls.length, 1);
  await click(button("ゲーム選択へ戻る"));
  assert.deepEqual(
    host.send.mock.calls.map(([command]) => command),
    [{ type: "returnToFloor", transitionId: 1 }],
  );

  cleanup();
  const guest = await openGrandSeven({ host: false });
  await click(button("部屋に招待"));
  await click(button("退出"));
  assert.equal(guest.onInvite.mock.calls.length, 1);
  assert.equal(guest.onLeave.mock.calls.length, 1);
  assert.equal(screen.queryByRole("button", { name: "ゲーム選択へ戻る" }), null);
});

test("2人未満や準備中は開始できず、2人以上ならホストが開始を送る", async () => {
  await openGrandSeven({ players: ["red"] });
  assert.equal(pressable("ゲーム開始"), false);
  cleanup();
  await openGrandSeven({ phase: "transitioning" });
  assert.equal(pressable("ゲーム開始"), false);
  cleanup();
  await openGrandSeven({ host: false });
  assert.equal(pressable("ゲーム開始"), false);
  cleanup();
  const { send } = await openGrandSeven();
  await click(button("ゲーム開始"));
  assert.deepEqual(
    send.mock.calls.map(([command]) => command),
    [{ type: "startSelectedGame", gameId: "grand-seven" }],
  );
});

test("3Dの準備ができると枠へ知らせ、失敗すると失敗を知らせる", async () => {
  const waiting = await openGrandSeven({ phase: "transitioning" });
  await advance(0);
  assert.equal(waiting.reportScene.mock.lastCall?.[0].ready, true);
  assert.equal(waiting.reportScene.mock.lastCall?.[0].failed, false);
  cleanup();

  const { reportScene } = await openGrandSeven({ started: true });
  await join();
  await receive(makeState());
  assert.ok(stage.props, "3Dの部品が表示されている");
  assert.equal(reportScene.mock.lastCall?.[0].ready, true);
  await act(async () => stage.props!.onFailure());
  assert.equal(reportScene.mock.lastCall?.[0].failed, true);
});

test("待機画面では、3Dの準備が終わるまで準備完了を知らせない", async () => {
  stage.holdReady = true;
  const { reportScene } = await openGrandSeven({ phase: "transitioning" });
  await advance(0);
  assert.equal(reportScene.mock.lastCall?.[0].ready, false, "3Dの準備の前に、準備完了を知らせた");
  assert.equal(reportScene.mock.lastCall?.[0].failed, false);
  await act(async () => stage.props!.onReady());
  assert.equal(reportScene.mock.lastCall?.[0].ready, true);
});

test("待機画面で3D画面を作れないと、枠へ失敗を知らせる", async () => {
  stage.holdReady = true;
  const { reportScene } = await openGrandSeven({ phase: "transitioning" });
  await advance(0);
  assert.ok(stage.props, "待機画面に、3Dの部品が表示されていない");
  await act(async () => stage.props!.onFailure());
  assert.equal(reportScene.mock.lastCall?.[0].failed, true);
  assert.equal(reportScene.mock.lastCall?.[0].ready, false);
  assert.equal(reportScene.mock.lastCall?.[0].errorScreen, "unavailable");
});
