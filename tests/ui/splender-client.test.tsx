// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import type { SplenderPublicState } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { resetServerClock, serverNow } from "../../src/network/server-clock.ts";
import { connectSplenderSession } from "../../src/network/splender-client.ts";

/** まだない部品を読むテストだけが失敗するように、読み込み先は実行する時に渡す。 */
const load = (path: string) => import(/* @vite-ignore */ path);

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
  resetServerClock();
});

const joined = { type: "joined", token: "secret" };
const state = { gameId: "match-1", round: 3, revision: 7 } as SplenderPublicState;

function open() {
  let retries = 0;
  const received: unknown[] = [];
  const session = connectSplenderSession(
    "ROOM42",
    "参加者",
    "secret",
    (reply) => received.push(reply),
    () => retries++,
  );
  const socket = FakeSocket.made[0]!;
  return { session, socket, received, retries: () => retries };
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

test("8秒たっても参加が済まない接続は、閉じてつなぎ直し、参加が済んだ接続は閉じない", () => {
  const { socket, retries } = open();
  socket.onopen!();
  vi.advanceTimersByTime(7999);
  assert.equal(socket.readyState, FakeSocket.OPEN);
  vi.advanceTimersByTime(1);
  assert.notEqual(socket.readyState, FakeSocket.OPEN);
  assert.equal(retries(), 1);
  vi.advanceTimersByTime(1000);
  assert.equal(FakeSocket.made.length, 2);

  const next = FakeSocket.made[1]!;
  next.onopen!();
  next.receive(joined);
  vi.advanceTimersByTime(60_000);
  assert.equal(next.readyState, FakeSocket.OPEN);
  assert.equal(FakeSocket.made.length, 2);
});

test("接続を閉じた後は、待っていた再接続が動かない", () => {
  const { session, socket } = open();
  socket.onopen!();
  socket.receive(joined);
  socket.close();
  session.close();
  vi.advanceTimersByTime(10_000);
  assert.equal(FakeSocket.made.length, 1);
});

test("届いた知らせは画面へ渡し、状態の知らせでサーバーの時計に合わせる", () => {
  const { socket, received } = open();
  socket.onopen!();
  const reply = { type: "state", state: { ...state, serverTime: Date.now() + 5000 } };
  socket.receive(joined);
  socket.receive(reply);
  assert.deepEqual(received, [joined, reply]);
  assert.equal(serverNow() - Date.now(), 5000);
});

test("専用の部屋の接続は、渡したゲームIDの部屋のURLを開き、切れたら同じURLへつなぎ直す", async () => {
  const { connectDedicatedRoom } = await load("../../src/network/dedicated-room-client.ts");
  connectDedicatedRoom(
    "blackjack",
    "ROOM42",
    "参加者",
    "secret",
    () => {},
    () => {},
  );
  const url = `ws://${location.host}/api/rooms/ROOM42/blackjack/ws`;
  const join = [{ type: "join", name: "参加者", token: "secret" }];
  const socket = FakeSocket.made[0]!;
  assert.equal(String(socket.url), url);
  socket.onopen!();
  assert.deepEqual(socket.sent, join);
  socket.receive(joined);
  socket.close();
  vi.advanceTimersByTime(1000);
  assert.equal(FakeSocket.made.length, 2);
  const next = FakeSocket.made[1]!;
  assert.equal(String(next.url), url);
  next.onopen!();
  assert.deepEqual(next.sent, join);
});
