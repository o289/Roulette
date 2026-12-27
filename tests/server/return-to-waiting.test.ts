import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";

test("終了した部屋で、部屋と参加者を保ったまま全員を待機状態へ戻す", () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  let now = 100;
  const scheduled = new Set<() => void>();
  let cancelledRound = 0;
  const room = createRoom(state, undefined, {
    now: () => now,
    random: () => 0.2,
    npcRandom: () => 0.4,
  });
  room.bindRoundDriver({
    after(_delay, run) {
      scheduled.add(run);
      return () => scheduled.delete(run);
    },
    playRound() {},
    cancelRound() {
      cancelledRound++;
    },
  });

  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const request = (value: RoomRequest) => connection.receive(JSON.stringify(value));
    request({ type: "join", token });
    return {
      messages,
      request,
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
      snapshot: () =>
        messages.filter((message) => message.type === "state" || message.type === "joined").at(-1)
          ?.state,
    };
  }

  const host = connect(hostToken);
  const guest = connect();
  const settings = selectGameMode(undefined, SIMPLE);
  host.send({ type: "updateSettings", settings });
  host.send({ type: "addNpc" });
  const sessionsBefore = { ...state.sessions };
  host.send({ type: "startGame" });
  assert.equal(state.room?.phase, "playing");
  const npcsDuringMatch = state.npcs;
  const oldRoundId = state.round.id;
  host.send({ type: "returnToWaiting" });
  assert.deepEqual(host.messages.at(-1), { type: "error", code: "rejected" });
  assert.equal(state.room?.phase, "playing");

  state.room = { phase: "finished", settings };
  state.round = { id: oldRoundId, phase: "finished" };
  state.deathmatch = {
    ...state.deathmatch!,
    result: { kind: "win", winners: ["red"] },
    finishedAt: now,
  };
  state.statistics = { maxPayout: 500, series: {} };
  state.ledger = {
    ...state.ledger,
    bets: [{ id: "final-bet", owner: "red", betId: "straight:1", amount: 100 }],
  };
  state.wheel = {
    elapsed: 10,
    finished: true,
    spinning: false,
    result: 1,
    ball: { x: 0.26, y: 0.05, z: 0 },
    ballRotation: { x: 0, y: 0, z: 0, w: 1 },
    ballSpeed: 0,
    rotorAngle: 0,
    rotorSpeed: 0,
    localRadius: 0.26,
    relativeSpeed: 0,
  };
  state.settlement = { losing: [], winning: [] };

  guest.send({ type: "returnToWaiting" });
  assert.equal(state.room?.phase, "waiting");
  assert.deepEqual(state.room?.settings, settings);
  assert.deepEqual(state.sessions, sessionsBefore);
  assert.strictEqual(state.npcs, npcsDuringMatch);
  assert.equal(state.round.id, oldRoundId + 1);
  assert.deepEqual(state.round, { id: oldRoundId + 1, phase: "open" });
  assert.equal(state.deathmatch, undefined);
  assert.equal(state.practice, undefined);
  assert.equal(state.statistics, undefined);
  assert.equal(state.settlement, null);
  assert.equal(state.wheel, null);
  assert.equal(state.ledger.bets.length, 0);
  assert.equal(cancelledRound, 1);
  assert.equal(scheduled.size, 0);

  for (const client of [host, guest]) {
    const snapshot = client.snapshot()!;
    assert.equal(snapshot.room?.phase, "waiting");
    assert.equal(snapshot.deathmatch, undefined);
    assert.equal(snapshot.players?.length, 3);
    assert.deepEqual(snapshot.room?.settings, settings);
  }
  assert.equal(guest.snapshot()?.role, "participant");
  assert.equal(host.snapshot()?.role, "host");

  guest.request({ type: "returnToWaiting", roundId: oldRoundId });
  assert.deepEqual(guest.messages.at(-1), { type: "error", code: "rejected" });
  assert.equal(state.room?.phase, "waiting");
  now++;
});
