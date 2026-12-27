import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";

const HOST = "11111111-1111-4111-8111-111111111111";
const landed: WheelPhysicsState = {
  elapsed: 20,
  spinning: false,
  finished: true,
  result: 0,
  ball: { x: 0.26, y: 0.05, z: 0 },
  ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0,
  rotorAngle: 0.2,
  rotorSpeed: 0,
  localRadius: 0.26,
  relativeSpeed: 0,
};

/** 切断の知らせが届かないまま、同じ人が入り直す状況を作る。 */
function game() {
  const state = createWaitingRoomState(HOST);
  const room = createRoom(state, undefined, { now: () => 100, random: () => 0 });
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const receive = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    const snapshot = () => {
      const delivered = [...messages]
        .reverse()
        .find((message) => message.type === "state" || message.type === "joined");
      assert.ok(delivered);
      return delivered.state;
    };
    const send = (command: RoomCommand) => receive({ ...command, roundId: snapshot().round.id });
    receive({ type: "join", token });
    const joined = messages.at(-1);
    return {
      joined,
      messages,
      snapshot,
      send,
      token: joined?.type === "joined" ? joined.token : "",
      last: () => messages.at(-1),
      disconnect: () => connection.disconnect(),
    };
  }
  return { state, room, connect, host: connect(HOST) };
}

test("古い接続が残っていても、同じ合言葉なら同じ席に入り直せる", () => {
  const { connect, state } = game();
  const guest = connect();
  const again = connect(guest.token);
  assert.equal(again.joined?.type, "joined");
  assert.equal(again.snapshot().owner, guest.snapshot().owner);
  assert.equal(Object.keys(state.sessions).length, 2);
});

test("引き継がれた古い接続には通知が届き、その後の操作は反映されない", () => {
  const { connect, host, state } = game();
  const guest = connect();
  host.send({ type: "startGame" });
  const again = connect(guest.token);
  assert.deepEqual(guest.last(), { type: "error", code: "replaced" });
  guest.send({ type: "place", betId: "straight:0", values: [1000] });
  assert.equal(state.ledger.bets.length, 0);
  again.send({ type: "place", betId: "straight:0", values: [1000] });
  assert.equal(state.ledger.bets.length, 1);
});

test("古い接続が後から切れても、新しい接続は接続中のまま", () => {
  const { connect, host } = game();
  const guest = connect();
  const again = connect(guest.token);
  guest.disconnect();
  const before = again.messages.length;
  // 待機中の部屋の変化は、接続中の席に届く。
  host.send({ type: "addNpc" });
  assert.ok(again.messages.length > before);
  assert.equal(again.snapshot().players?.length, 3);
});

test("ホストが入り直しても、ホストのまま", () => {
  const { connect } = game();
  connect();
  const again = connect(HOST);
  assert.equal(again.snapshot().role, "host");
  again.send({ type: "startGame" });
  assert.equal(again.snapshot().room?.phase, "playing");
});

test("合言葉が違う人は、接続中の席を取れない", () => {
  const { connect, host } = game();
  const guest = connect();
  const stranger = connect("22222222-2222-4222-8222-222222222222");
  assert.equal(stranger.joined?.type, "joined");
  assert.notEqual(stranger.snapshot().owner, guest.snapshot().owner);
  assert.notEqual(stranger.snapshot().owner, host.snapshot().owner);
  assert.equal(
    guest.messages.some((message) => message.type === "error"),
    false,
  );
});

test("配当の演出中に入り直しても、古い接続の完了を待たない", () => {
  const { connect, host, room, state } = game();
  const guest = connect();
  host.send({ type: "updateSettings", settings: { mode: "practice", values: {} } });
  host.send({ type: "startGame" });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  room.advance("spin");
  room.publishWheel(state.round.id, landed);
  room.advance("result");
  room.beginSettlement();
  assert.equal(state.round.phase, "settling");
  const roundId = state.round.id;
  connect(guest.token);
  host.send({ type: "settlementDone" } as unknown as RoomCommand);
  assert.notEqual(state.round.id, roundId);
});
