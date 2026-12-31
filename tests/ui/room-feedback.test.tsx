// @vitest-environment jsdom
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import { test } from "vite-plus/test";
import { RoomFeedback } from "../../src/game/room-feedback.tsx";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const text = (room: unknown, roomStatus = "", detail?: string) => {
  const session = { entry: { roomId: "ABC123" }, room, roomStatus } as unknown as RoomSession;
  const view = render(<RoomFeedback session={session} detail={detail} />);
  const content = screen.getByRole("status").textContent;
  view.unmount();
  return content;
};

test("卓の番号と、接続の状況を出す。部屋の待機中は、ラウンドを出さない", () => {
  assert.equal(text(undefined, "接続中"), "卓 ABC123 · 接続中");
  assert.equal(
    text({ owner: "blue", room: { phase: "waiting" }, round: { id: 1, phase: "open" } }),
    "卓 ABC123 · 接続済み · Player 2",
  );
});

test("対戦中は、ラウンド番号と段階の名前を出す", () => {
  const room = (phase: string, more: object = {}) => ({
    owner: "red",
    room: { phase: "playing" },
    round: { id: 7, phase },
    ...more,
  });
  const names = {
    bluffPreparing: "回転を準備中",
    bluffRole: "役職通知",
    bluffDiscussion: "推理フェーズ",
    bluffVoting: "投票受付中",
    bluffVotes: "投票結果",
    bluffIdentity: "正体発表",
    open: "BET受付中",
    closed: "BET締切",
    spinning: "回転中",
    result: "結果発表",
    settling: "精算中",
    elimination: "脱落発表",
    presentation: "順位発表",
    retry: "回転をやり直せます",
    finished: "ゲーム終了",
  };
  for (const [phase, name] of Object.entries(names))
    assert.equal(text(room(phase)), `卓 ABC123 · 接続済み · Player 1 · ラウンド 7 · ${name}`);
  assert.ok(text(room("spinning", { wheel: { finished: true } }))?.endsWith("着地済み・結果待ち"));
  assert.ok(text(room("open", { deathmatch: { roundNumber: 3 } }))?.includes("ラウンド 3 ·"));
  assert.ok(text(room("open", { practice: { roundNumber: 4 } }))?.includes("ラウンド 4 ·"));
  assert.ok(text(room("open"), "", " · 追記")?.endsWith("BET受付中 · 追記"));
});
