import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createDedicatedRoom } from "../../server/core/room/dedicated-room.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

type Request = { join?: string; say?: string };
type Reply = string;

/** 合言葉 "a-token" と "b-token" の2席だけがある、ゲームを持たない専用の部屋。 */
function fakeRoom() {
  const scheduler = createVirtualScheduler();
  const log: string[] = [];
  const seats: Record<string, string> = { "a-token": "a", "b-token": "b" };
  const room = createDedicatedRoom<string, Request, Reply>(scheduler.scheduler, {
    read: (raw) => (raw.startsWith("{") ? (JSON.parse(raw) as Request) : null),
    unreadable: "unreadable",
    join(request) {
      if (request.join === undefined) return null;
      const id = seats[request.join];
      return id ? { id, token: request.join } : { error: "full" };
    },
    joined: (token) => `joined ${token}`,
    entered: (id) => void log.push(`entered ${id}`),
    command: (id, request) => void log.push(`${id} says ${request.say}`),
    disconnected(id) {
      log.push(`disconnected ${id}`);
      return () => void log.push(`after ${id} disconnected`);
    },
    view: (id) => `state for ${id}`,
    save: () => void log.push("save"),
  });
  function connect() {
    const replies: Reply[] = [];
    const connection = room.connect((reply) => {
      replies.push(reply);
      log.push(`send ${reply}`);
    });
    const send = (request: Request) => connection.receive(JSON.stringify(request));
    return { replies, send, connection };
  }
  return { room, scheduler, log, connect };
}

test("同じ合言葉で入り直すと、同じ席に戻り、状態が届く", () => {
  const { room, connect } = fakeRoom();
  const first = connect();
  first.send({ join: "a-token" });
  assert.deepEqual(first.replies, ["joined a-token", "state for a"]);
  assert.equal(room.isConnected("a"), true);
  first.connection.disconnect();
  assert.equal(room.isConnected("a"), false);
  const again = connect();
  again.send({ join: "a-token" });
  assert.deepEqual(again.replies, ["joined a-token", "state for a"]);
  assert.equal(room.isConnected("a"), true);
});

test("席を引き継いだ後は、古い接続の命令と切断を無視する", () => {
  const { room, log, connect } = fakeRoom();
  const old = connect();
  old.send({ join: "a-token" });
  const current = connect();
  current.send({ join: "a-token" });
  log.length = 0;
  old.send({ say: "old" });
  old.connection.disconnect();
  assert.deepEqual(log, []);
  assert.equal(room.isConnected("a"), true);
  current.send({ say: "new" });
  assert.deepEqual(log, ["a says new"]);
  current.send({ join: "b-token" });
  assert.equal(room.isConnected("b"), false);
  assert.equal(current.replies.includes("joined b-token"), false);
});

test("参加すると、保存して全員へ状態を配る", () => {
  const { log, connect } = fakeRoom();
  connect().send({ join: "a-token" });
  log.length = 0;
  connect().send({ join: "b-token" });
  assert.deepEqual(log, [
    "send joined b-token",
    "entered b",
    "save",
    "send state for a",
    "send state for b",
  ]);
});

test("席から外した人には配らず、その後の命令を無視する", () => {
  const { room, log, connect } = fakeRoom();
  const a = connect();
  a.send({ join: "a-token" });
  connect().send({ join: "b-token" });
  room.drop("a");
  assert.equal(room.isConnected("a"), false);
  log.length = 0;
  room.publish();
  room.broadcast("news");
  a.send({ say: "late" });
  assert.deepEqual(log, ["save", "send state for b", "send news"]);
});

test("読み取れない入力と、入れない参加にはエラーだけを返し、参加前の命令は無視する", () => {
  const { log, connect } = fakeRoom();
  const client = connect();
  client.connection.receive("broken");
  client.send({ join: "unknown" });
  client.send({ say: "early" });
  client.connection.disconnect();
  assert.deepEqual(client.replies, ["unreadable", "full"]);
  assert.deepEqual(log, ["send unreadable", "send full"]);
});

test("切断すると、保存して残りの人へ状態を配ってから、続きの処理をする", () => {
  const { log, connect } = fakeRoom();
  const a = connect();
  a.send({ join: "a-token" });
  const b = connect();
  b.send({ join: "b-token" });
  log.length = 0;
  a.connection.disconnect();
  assert.deepEqual(log, ["disconnected a", "save", "send state for b", "after a disconnected"]);
});

test("締切の時刻になると時間切れの処理を呼び、予約し直すと前の締切は呼ばない", async () => {
  const { room, scheduler, log } = fakeRoom();
  room.scheduleTimeout(1_000, () => log.push("first"));
  room.scheduleTimeout(3_000, () => log.push("second"));
  assert.equal(scheduler.pending(), 1);
  await scheduler.step();
  assert.deepEqual(log, ["second"]);
  assert.equal(scheduler.now(), 3_000);
  // 締切は待つ長さではなく時刻。時計が進んでいても、その時刻に呼ぶ。
  room.scheduleTimeout(4_000, () => log.push("third"));
  await scheduler.step();
  assert.equal(scheduler.now(), 4_000);
  // 過ぎた時刻は、時計を進めずに呼ぶ。
  room.scheduleTimeout(1_000, () => log.push("past"));
  await scheduler.step();
  assert.equal(scheduler.now(), 4_000);
  assert.deepEqual(log, ["second", "third", "past"]);
  room.scheduleTimeout(5_000, () => log.push("cancelled"));
  room.scheduleTimeout(null, () => log.push("none"));
  assert.equal(scheduler.pending(), 0);
});

test("部屋を片付けた後は、時間切れの処理を呼ばず、誰にも配らない", () => {
  const { room, scheduler, log, connect } = fakeRoom();
  connect().send({ join: "a-token" });
  connect().send({ join: "b-token" });
  const stranger = connect();
  log.length = 0;
  room.broadcast("early");
  assert.deepEqual(log, ["send early", "send early"]);
  assert.deepEqual(stranger.replies, []);
  room.scheduleTimeout(1_000, () => log.push("expired"));
  room.dispose();
  assert.equal(scheduler.pending(), 0);
  room.scheduleTimeout(2_000, () => log.push("expired again"));
  assert.equal(scheduler.pending(), 0);
  log.length = 0;
  room.broadcast("late");
  assert.deepEqual(log, []);
});
