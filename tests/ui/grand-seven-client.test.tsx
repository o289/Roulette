// @vitest-environment jsdom
import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import {
  button,
  click,
  FakeSocket,
  join,
  makeState,
  openGrandSeven,
  receive,
  useGrandSevenTest,
} from "./helpers/grand-seven.tsx";

vi.mock(
  "../../src/games/grand-seven/presentation/grand-seven-stage.tsx",
  () => import("./helpers/fake-grand-seven-stage.tsx"),
);

useGrandSevenTest();

test("開始の後に専用の部屋へ合言葉で参加し、命令に試合と回の番号を付けて送る", async () => {
  await openGrandSeven();
  assert.equal(FakeSocket.made.length, 0, "開始の前はつながない");
  cleanup();

  await openGrandSeven({ started: true });
  assert.equal(FakeSocket.made.length, 1);
  const socket = FakeSocket.made[0]!;
  assert.equal(String(socket.url), `ws://${location.host}/api/rooms/ROOM42/grand-seven/ws`);
  await join(socket);
  const [joinMessage] = socket.sent as { type: string; name: string; token: string }[];
  assert.equal(joinMessage!.type, "join");
  assert.equal(joinMessage!.token, "secret");
  assert.equal(typeof joinMessage!.name, "string");

  await receive(makeState({ gameId: "match-1", decision: 7 }));
  await click(button(/^DRAW/));
  await receive(makeState({ gameId: "match-1", decision: 9 }));
  await click(button(/^DRAW/));
  assert.deepEqual(socket.sent.slice(1), [
    { type: "command", gameId: "match-1", decision: 7, command: { type: "draw" } },
    { type: "command", gameId: "match-1", decision: 9, command: { type: "draw" } },
  ]);
});
