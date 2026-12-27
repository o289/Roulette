import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import type { RoomMessage } from "../../shared/protocol.ts";

/** 参加者2人とNPC1人でSIMPLEを始めた部屋。`finish` で試合終了の状態にする。 */
function startedRoom() {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  const room = createRoom(state);
  room.bindRoundDriver({
    after: () => () => {},
    playRound() {},
    cancelRound() {},
  });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const send = (value: Record<string, unknown>) =>
      connection.receive(JSON.stringify({ roundId: state.round.id, ...value }));
    send({ type: "join", token });
    return { messages, send };
  }
  const host = connect(hostToken);
  const guest = connect();
  const settings = selectGameMode(undefined, SIMPLE);
  state.floor = {
    ...state.floor,
    phase: "game",
    targetGameId: "roulette",
    status: "ready",
  };
  host.send({ type: "updateSettings", settings });
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  assert.equal(state.room?.phase, "playing");
  const finish = () => {
    state.room = { phase: "finished", settings };
    state.round = { id: state.round.id, phase: "finished" };
    state.deathmatch = {
      ...state.deathmatch!,
      result: { kind: "win", winners: ["red"] },
      finishedAt: 100,
    };
    state.statistics = { maxPayout: 500, series: {} };
    state.ledger = {
      ...state.ledger,
      bets: [{ id: "final-bet", owner: "red", betId: "straight:1", amount: 100 }],
    };
  };
  return { state, host, guest, settings, finish };
}

test("試合終了後にホストが戻ると、参加者・NPC・ルール設定を残してゲームの待機画面になる", () => {
  const { state, host, guest, settings, finish } = startedRoom();
  finish();
  const npcs = state.npcs;
  const sessions = { ...state.sessions };
  const floor = state.floor;
  host.send({ type: "returnToSettings" });
  assert.equal(state.room?.phase, "waiting");
  assert.deepEqual(state.room?.settings, settings);
  assert.equal(state.floor.phase, "game");
  assert.equal(state.floor.targetGameId, "roulette");
  assert.equal(state.floor.transitionId, floor.transitionId);
  assert.deepEqual(state.npcs, npcs);
  assert.deepEqual(state.sessions, sessions);
  const seen = guest.messages.at(-1);
  assert.equal(seen?.type === "state" && seen.state.room?.phase, "waiting");
});

test("待機画面に戻ると、前の試合のチップ・順位・統計・BETが消える", () => {
  const { state, host, finish } = startedRoom();
  finish();
  const roundId = state.round.id;
  host.send({ type: "returnToSettings" });
  assert.deepEqual(state.round, { id: roundId + 1, phase: "open" });
  assert.equal(state.deathmatch, undefined);
  assert.equal(state.statistics, undefined);
  assert.equal(state.ledger.bets.length, 0);
});

test("参加者はゲーム設定へ戻せず、ホストだけが戻せる", () => {
  const { state, host, guest, finish } = startedRoom();
  finish();
  guest.send({ type: "returnToSettings" });
  assert.deepEqual(guest.messages.at(-1), { type: "error", code: "rejected" });
  assert.equal(state.room?.phase, "finished");
  host.send({ type: "returnToSettings" });
  assert.equal(state.room?.phase, "waiting");
});

test("試合中はゲーム設定へ戻れず、試合終了後は戻れる", () => {
  const { state, host, finish } = startedRoom();
  host.send({ type: "returnToSettings" });
  assert.deepEqual(host.messages.at(-1), { type: "error", code: "rejected" });
  assert.equal(state.room?.phase, "playing");
  finish();
  host.send({ type: "returnToSettings" });
  assert.equal(state.room?.phase, "waiting");
});

test("待機画面に戻った後、ルールを変えて新しい試合を始められる", () => {
  const { state, host, finish } = startedRoom();
  finish();
  host.send({ type: "returnToSettings" });
  const next = selectGameMode(undefined, TARGET_RACE);
  host.send({ type: "updateSettings", settings: next });
  host.send({ type: "startGame" });
  assert.equal(state.room?.phase, "playing");
  assert.equal(state.room?.settings.mode, next.mode);
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.result, null);
});
