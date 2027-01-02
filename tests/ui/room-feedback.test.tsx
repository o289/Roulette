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
  assert.equal(text({ owner: "blue", round: { id: 1 } }), "卓 ABC123 · 接続済み · Player 2");
  assert.equal(
    text({ owner: "red", round: { id: 1 } }, "", " · 追記"),
    "卓 ABC123 · 接続済み · Player 1 · 追記",
  );
});
