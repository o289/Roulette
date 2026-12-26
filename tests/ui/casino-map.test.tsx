// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, screen, within } from "@testing-library/react";
import { test } from "vite-plus/test";
import { openFloor } from "./helpers/casino-floor.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const GAMES = ["ROULETTE", "SPLENDER ROULETTE", "CRAPS", "BLACKJACK", "BACCARAT", "POKER"];
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const enterButton = () => screen.queryByRole<HTMLButtonElement>("button", { name: "ゲームに入る" });
const click = (name: string) => fireEvent.click(button(name));
const dialog = (name: string) => screen.getByRole("dialog", { name });

test("地図に6つのゲームの吹き出しが出る", async () => {
  await openFloor();
  for (const name of GAMES) assert.ok(button(name), name);
});

test("吹き出しを押すと説明が開き、「閉じる」で地図に戻る", async () => {
  await openFloor();
  click("ROULETTE");
  assert.ok(within(dialog("ROULETTE")).getByText("2〜6人"));
  click("閉じる");
  assert.equal(screen.queryByRole("dialog"), null);
  assert.ok(button("ROULETTE"));
});

test("ホストは説明画面の「ゲームに入る」で、入室の依頼を送る", async () => {
  const { send } = await openFloor();
  click("ROULETTE");
  click("ゲームに入る");
  assert.deepEqual(send.mock.calls, [[{ type: "enterGame", gameId: "roulette", transitionId: 1 }]]);
});

test("準備中のゲームは COMING SOON と出て、入室ボタンがない", async () => {
  await openFloor();
  click("CRAPS");
  assert.ok(within(dialog("CRAPS")).getByText("COMING SOON"));
  assert.equal(enterButton(), null);
});

test("参加者は説明を読めるが、入室ボタンがない", async () => {
  await openFloor({ host: false });
  click("ROULETTE");
  assert.ok(within(dialog("ROULETTE")).getByText("ホストの入室を待っています"));
  assert.equal(enterButton(), null);
});

test("入室の処理中は、「ゲームに入る」を押せない", async () => {
  await openFloor({ pending: true });
  click("ROULETTE");
  assert.equal(enterButton()?.disabled, true);
});
