import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { packCheckpoint, unpackCheckpoint } from "../../server/prod/checkpoint-pack.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import type { RoomCommand, RoomMessage } from "../../shared/protocol.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";

const completedSpin: WheelPhysicsState = {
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

/** 6人の通常の試合。全員が1000のチップを300枚持っている。 */
function match() {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  const room = createRoom(state, undefined, { now: () => 100, random: () => 0 });
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  const connect = (joinToken?: string) => {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    connection.receive(JSON.stringify({ type: "join", token: joinToken }));
    return {
      send: (command: RoomCommand) =>
        connection.receive(JSON.stringify({ ...command, roundId: state.round.id })),
      last: () => messages.at(-1),
    };
  };
  const players = [connect(token), ...Array.from({ length: 5 }, () => connect())];
  players[0]!.send({ type: "startGame" });
  state.ledger = createPlayerRound(() => ({
    2.5: 0,
    5: 0,
    10: 0,
    25: 0,
    100: 0,
    500: 0,
    1000: 301,
  }));
  state.deathmatch = {
    ...state.deathmatch!,
    players: Object.fromEntries(
      Object.entries(state.deathmatch!.players).map(([owner, player]) => [
        owner,
        { ...player!, assets: 301_000 },
      ]),
    ),
  };
  return { state, room, players };
}

const thousands = (count: number) => Array<1000>(count).fill(1000);

function settled() {
  const game = match();
  for (const player of game.players)
    player.send({ type: "place", betId: "straight:0", values: thousands(300) });
  for (const player of game.players) player.send({ type: "confirmBet" });
  game.room.advance("spin");
  game.room.publishWheel(game.state.round.id, completedSpin);
  game.room.advance("result");
  game.room.beginSettlement();
  assert.ok(game.state.settlement?.winning.length);
  return game;
}

/** 保存先に渡して読み戻すのと同じように、複製する。 */
const restore = <T>(value: T) => unpackCheckpoint(structuredClone(packCheckpoint(value))) as T;

test("まとめて保存した配当は、読み出すと元と同じになる", () => {
  const { state } = settled();
  assert.deepEqual(restore(state.settlement), state.settlement);
});

test("まとめて保存した盤のチップは、読み出すと元と同じになる", () => {
  const { state, players } = match();
  players[0]!.send({ type: "place", betId: "straight:0", values: thousands(3) });
  players[1]!.send({ type: "place", betId: "straight:1", values: thousands(1) });
  players[0]!.send({ type: "place", betId: "straight:0", values: thousands(2) });
  assert.equal(state.ledger.bets.length, 6);
  assert.deepEqual(restore(state.ledger), state.ledger);
});

test("上限まで置いて当てても、保存する大きさは2MB未満になる", () => {
  const { state } = settled();
  assert.equal(state.ledger.bets.length, 1800);
  assert.ok(JSON.stringify(state).length > 2_000_000);
  assert.ok(JSON.stringify(packCheckpoint(state)).length < 2_000_000);
});

test("まとめる前の形で保存された部屋も、読み出せる", () => {
  const { state } = settled();
  assert.deepEqual(unpackCheckpoint(structuredClone(state.settlement)), state.settlement);
});

test("通常の試合では、1人300枚まで盤に置ける", () => {
  const { state, players } = match();
  players[0]!.send({ type: "place", betId: "straight:0", values: thousands(300) });
  assert.equal(state.ledger.bets.length, 300);
});

test("通常の試合で301枚目を置く操作は拒否され、盤は変わらない", () => {
  const { state, players } = match();
  players[0]!.send({ type: "place", betId: "straight:0", values: thousands(300) });
  players[0]!.send({ type: "place", betId: "straight:1", values: thousands(1) });
  assert.deepEqual(players[0]!.last(), { type: "error", code: "chip_limit" });
  assert.equal(state.ledger.bets.length, 300);
});
