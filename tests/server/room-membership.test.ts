import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { isRoomId, type RoomMessage, type RoomRequest } from "../../shared/protocol.ts";
import { createRoomRegistry } from "../../server/dev/room-registry.ts";

function connect(room: ReturnType<typeof createRoom>, token?: string) {
  const messages: RoomMessage[] = [];
  const connection = room.connect(
    (message) => messages.push(message),
    () => {
      throw new Error("unexpected start");
    },
  );
  const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
  send({ type: "join", token });
  return { messages, send, disconnect: connection.disconnect };
}

test("ホスト席を予約し、待機中のプレイを拒否し、ホストの再接続を認める", () => {
  const state = createWaitingRoomState("11111111-1111-4111-8111-111111111111");
  const room = createRoom(state);
  const guest = connect(room);
  const guestJoined = guest.messages.at(-1);
  assert.equal(guestJoined?.type, "joined");
  assert.equal(guestJoined.state.role, "participant");
  assert.equal(guestJoined.state.room?.phase, "waiting");
  const host = connect(room, "11111111-1111-4111-8111-111111111111");
  const hostJoined = host.messages.at(-1);
  assert.equal(hostJoined?.type, "joined");
  assert.equal(hostJoined.state.role, "host");
  host.send({ type: "start", roundId: 1 });
  assert.deepEqual(host.messages.at(-1), { type: "error", code: "rejected" });
  guest.send({ type: "place", roundId: 1, betId: "straight:0", values: [10] });
  assert.deepEqual(guest.messages.at(-1), { type: "error", code: "rejected" });
  host.disconnect();
  const restored = connect(
    createRoom(structuredClone(state)),
    "11111111-1111-4111-8111-111111111111",
  );
  const resumed = restored.messages.at(-1);
  assert.equal(resumed?.type, "joined");
  assert.equal(resumed.state.role, "host");
});

test("満員の部屋は追加参加者を拒否する", () => {
  const room = createRoom(createWaitingRoomState("11111111-1111-4111-8111-111111111111"));
  const connections = Array.from({ length: 10 }, () => connect(room));
  assert.ok(
    connections.some(
      (entry) =>
        entry.messages.at(-1)?.type === "error" &&
        (entry.messages.at(-1) as { code: string }).code === "full",
    ),
  );
});

test("新しい部屋に英大文字と数字6文字のIDを使い、使用済みIDは再試行する", () => {
  const occupied = createWaitingRoomState(crypto.randomUUID());
  const attempts: string[] = [];
  const registry = createRoomRegistry(console, {
    getOrCreate(id, initialize) {
      attempts.push(id);
      return attempts.length === 1 ? occupied : initialize();
    },
    delete() {},
  });
  const result = registry.create();
  assert.ok(result);
  assert.equal(attempts.length, 2);
  assert.match(result.roomId, /^[A-Z0-9]{6}$/);
  assert.match(result.roomId, /[A-Z]/);
  assert.match(result.roomId, /[0-9]/);
  assert.ok(isRoomId(result.roomId));
  assert.ok(isRoomId("roulette"));
  assert.ok(isRoomId("11111111-1111-4111-8111-111111111111"));
  assert.equal(isRoomId("123456"), false);
  assert.equal(isRoomId("ABCDEF"), false);
  assert.equal(isRoomId("AB-123"), false);
  assert.equal(isRoomId("AB12345"), false);
  registry.dispose();
});
