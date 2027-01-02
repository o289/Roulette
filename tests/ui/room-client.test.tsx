// @vitest-environment jsdom
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { enterRoom } from "../../src/network/room-client.ts";

class FakeSocket {
  static readonly OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor() {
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
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const state = { round: { id: 1 } };
const joined = { type: "joined", token: "secret", state };

/** 部屋へ入り、画面がサーバーの知らせを受け取れる状態にする。 */
async function openRoom() {
  const entering = enterRoom("ROOM42", new AbortController().signal);
  const socket = FakeSocket.made[0]!;
  socket.onopen!();
  socket.receive(joined);
  const entered = await entering;
  // 共通の接続の送信は、共通の部屋の命令の型。待ち方の確認は命令の中身によらないので、型だけ広げる。
  const room = entered as unknown as Omit<typeof entered, "connection"> & {
    connection: Omit<typeof entered.connection, "send"> & {
      send(command: { type: string }, roundId: number): boolean;
    };
  };
  return { room, socket };
}

test("返事を待っている間は、次の命令を送らない", async () => {
  const { room, socket } = await openRoom();
  assert.equal(room.connection.send({ type: "start" }, 1), true);
  assert.equal(room.connection.send({ type: "start" }, 1), false);
  socket.receive({ type: "state", state, accepted: "start" });
  assert.equal(room.connection.send({ type: "undo" }, 1), true);
  assert.deepEqual(socket.sent, [
    { type: "join" },
    { type: "start", roundId: 1 },
    { type: "undo", roundId: 1 },
  ]);
});

test("返事を待っている間も、練習の終了と退出は送れる", async () => {
  const { room, socket } = await openRoom();
  room.connection.send({ type: "start" }, 1);
  assert.equal(room.connection.abortMatch(), true);
  assert.equal(room.connection.leave(1), true);
  assert.deepEqual(socket.sent.slice(2), [{ type: "abortMatch" }, { type: "leave", roundId: 1 }]);
});

test("接続が切れている間は、何も送らない", async () => {
  const { room, socket } = await openRoom();
  socket.close();
  assert.equal(room.connection.send({ type: "start" }, 1), false);
  assert.equal(room.connection.abortMatch(), false);
  assert.equal(room.connection.leave(), false);
  assert.equal(socket.sent.length, 1);
});

test("接続が切れると1秒後につなぎ直し、退室の返事の後はつなぎ直さない", async () => {
  const { room, socket } = await openRoom();
  socket.close();
  vi.advanceTimersByTime(1000);
  assert.equal(FakeSocket.made.length, 2);
  const next = FakeSocket.made[1]!;
  next.onopen!();
  assert.deepEqual(next.sent, [{ type: "join", token: "secret" }]);
  // つなぎ直した後も、参加の返事が届くまでは命令を送らない。
  assert.equal(room.connection.send({ type: "start" }, 1), false);
  assert.equal(room.connection.abortMatch(), false);
  next.receive(joined);
  assert.equal(sessionStorage.getItem("roulette-room:ROOM42"), "secret");
  // つなぎ直した後は、新しい接続へ送る。
  assert.equal(room.connection.abortMatch(), true);
  assert.deepEqual(next.sent.slice(1), [{ type: "abortMatch" }]);
  next.receive({ type: "left" });
  vi.advanceTimersByTime(5000);
  assert.equal(FakeSocket.made.length, 2);
  assert.equal(sessionStorage.getItem("roulette-room:ROOM42"), null);
});
