// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import type { SplenderPublicState } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { connectSplenderSession } from "../../src/network/splender-client.ts";

class FakeSocket {
  static readonly OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: URL | string) {
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

beforeEach(() => {
  FakeSocket.made = [];
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const joined = { type: "joined", token: "secret" };
const state = { gameId: "match-1", round: 3, revision: 7 } as SplenderPublicState;

function open() {
  let retries = 0;
  const session = connectSplenderSession(
    "ROOM42",
    "参加者",
    "secret",
    () => {},
    () => retries++,
  );
  const socket = FakeSocket.made[0]!;
  return { session, socket, retries: () => retries };
}

test("SPLENDERの接続は、専用の部屋のURLを開いて参加を送る", () => {
  const { socket } = open();
  assert.equal(String(socket.url), `ws://${location.host}/api/rooms/ROOM42/splender/ws`);
  socket.onopen!();
  assert.deepEqual(socket.sent, [{ type: "join", name: "参加者", token: "secret" }]);
});

test("切れた接続は1秒後につなぎ直し、部屋がないと言われた後はつなぎ直さない", () => {
  const { socket, retries } = open();
  socket.onopen!();
  socket.receive(joined);
  socket.close();
  assert.equal(retries(), 1);
  vi.advanceTimersByTime(999);
  assert.equal(FakeSocket.made.length, 1);
  vi.advanceTimersByTime(1);
  assert.equal(FakeSocket.made.length, 2);

  const next = FakeSocket.made[1]!;
  next.onopen!();
  next.receive(joined);
  next.receive({ type: "error", code: "not_found" });
  // サーバーは、知らせを送った後に接続を閉じる。
  next.close();
  vi.advanceTimersByTime(10_000);
  assert.equal(FakeSocket.made.length, 2);
  assert.equal(retries(), 1);
});

test("参加が済むまで命令を送らず、済んだ後は試合の番号を付けて送る", () => {
  const { session, socket } = open();
  socket.onopen!();
  assert.equal(session.send({ type: "undo" }, state), false);
  assert.equal(socket.sent.length, 1);
  socket.receive(joined);
  assert.equal(session.send({ type: "undo" }, state), true);
  assert.deepEqual(socket.sent.slice(1), [
    { type: "command", gameId: "match-1", round: 3, revision: 7, command: { type: "undo" } },
  ]);

  // つなぎ直した後も、参加の返事が届くまでは送らない。
  socket.close();
  vi.advanceTimersByTime(1000);
  const next = FakeSocket.made[1]!;
  next.onopen!();
  assert.equal(session.send({ type: "undo" }, state), false);
  assert.equal(next.sent.length, 1);
});
