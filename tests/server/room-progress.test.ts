import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { BLUFF, BLUFF_TIMING } from "../../shared/games/roulette/modes/bluff.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { ELIMINATION_MS, MAX_SETTLEMENT_WAIT_MS, STANDINGS_MS } from "../../shared/round-timing.ts";
import type { SplenderRoomTransport } from "../../server/core/games/splender-roulette/common-room.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";

const spun = (result: number): WheelPhysicsState => ({
  elapsed: 20,
  spinning: false,
  finished: true,
  result,
  ball: { x: 0.31, y: 0.05, z: 0 },
  ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0,
  rotorAngle: 1,
  rotorSpeed: 0,
  localRadius: 0.31,
  relativeSpeed: 0,
});

function setup({
  splender,
  spinFails = () => false,
}: { splender?: SplenderRoomTransport; spinFails?: () => boolean } = {}) {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let now = 1000;
  const pending = new Map<() => void, number>();
  const spins: number[] = [];
  let room: ReturnType<typeof createRoom>;
  function bind() {
    room = createRoom(state, undefined, {
      now: () => now,
      random: () => 0,
      npcRandom: () => 0.2,
      casinoGames: { "splender-roulette": splender },
    });
    room.bindRoundDriver({
      after(delay, callback) {
        const run = () => callback();
        pending.set(run, now + delay);
        return () => void pending.delete(run);
      },
      playRound: (id) => void spins.push(id),
      prepareBluff(id) {
        pending.set(
          () =>
            spinFails()
              ? room.rejectBluffSpin(id)
              : room.acceptBluffSpin(id, { seed: 456789, pocket: 1 }),
          now,
        );
      },
    });
    return room;
  }
  function tick(duration: number) {
    const end = now + duration;
    for (;;) {
      const entry = [...pending].sort((a, b) => a[1] - b[1])[0];
      if (!entry || entry[1] > end) break;
      now = entry[1];
      pending.delete(entry[0]);
      entry[0]();
    }
    now = end;
  }
  function connect(joinToken?: string) {
    const log: RoomMessage[] = [];
    const connection = room.connect((message) => log.push(message));
    const request = (message: RoomRequest) => connection.receive(JSON.stringify(message));
    request({ type: "join", token: joinToken });
    const joined = log[0];
    return {
      token: joined?.type === "joined" ? joined.token : undefined,
      last: () => log.at(-1),
      disconnect: () => connection.disconnect(),
      leave: () => request({ type: "leave" }),
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
    };
  }
  function finishSpin(result = 1) {
    assert.ok(room.advance("spin"));
    room.publishWheel(state.round.id, spun(result));
    assert.ok(room.advance("result"));
    return room.beginSettlement();
  }
  return {
    state,
    spins,
    tick,
    /** 予約したタイマーが早く動いて、使い切られた状態にする。 */
    dropTimers: () => pending.clear(),
    bind,
    connect,
    finishSpin,
    token,
    get room() {
      return room;
    },
  };
}

const bluffSettings: GameSettings = (() => {
  const base = selectGameMode(undefined, BLUFF);
  return {
    ...base,
    values: {
      ...base.values,
      liarFrequency: 1,
      minimumBet: 100,
      rounds: 3,
      betDurationSeconds: 15,
    },
  } as GameSettings;
})();

/** BLUFFを始めて、投票の段階まで進める。 */
function voting(players: number) {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: bluffSettings });
  const guests = Array.from({ length: players - 1 }, () => game.connect());
  host.send({ type: "startGame" });
  game.tick(BLUFF_TIMING.role + 15000);
  game.finishSpin();
  game.tick(BLUFF_TIMING.discussion);
  assert.equal(game.state.round.phase, "bluffVoting");
  return { ...game, host, guests };
}

test("フロア移動の読み込みが時間切れになると、失敗してフロアに戻る", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  game.tick(19_999);
  assert.equal(game.state.floor.phase, "transitioning");
  game.tick(1);
  assert.equal(game.state.floor.phase, "floor");
  assert.equal(game.state.floor.status, "failed");
});

test("フロア移動中に必要な参加者が切断すると、失敗してフロアに戻る", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  const guest = game.connect();
  host.send({ type: "enterGame", gameId: "roulette", transitionId: 1 });
  guest.disconnect();
  assert.equal(game.state.floor.phase, "floor");
  assert.equal(game.state.floor.status, "failed");
});

test("ゲーム開始の時、接続していない参加者の席は空く", () => {
  const game = setup();
  game.state.sessions = { red: game.token, blue: crypto.randomUUID() };
  game.bind();
  const host = game.connect(game.token);
  game.connect();
  host.send({ type: "startGame" });
  assert.equal(game.state.room?.phase, "playing");
  assert.equal(game.state.sessions.blue, undefined);
  assert.equal(game.state.deathmatch?.players.blue, undefined);
});

test("ゲーム開始の処理が失敗すると拒否され、もう一度開始できる", async () => {
  let failures = 1;
  const game = setup({
    splender: {
      async start() {
        if (failures-- > 0) throw new Error("unavailable");
      },
      canReturn: () => true,
      reset() {},
    },
  });
  game.bind();
  const host = game.connect(game.token);
  const guest = game.connect();
  host.send({ type: "enterGame", gameId: "splender-roulette", transitionId: 1 });
  host.send({ type: "gameReady", transitionId: 1 });
  guest.send({ type: "gameReady", transitionId: 1 });
  const settled = () => new Promise((resolve) => setImmediate(resolve));
  host.send({ type: "startSelectedGame", gameId: "splender-roulette" });
  await settled();
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.ok(!game.state.floor.started);
  host.send({ type: "startSelectedGame", gameId: "splender-roulette" });
  await settled();
  assert.equal(game.state.floor.started, true);
});

test("練習のBET受付中に退出すると、その人のBETが消え、残りが全員確定済みなら締め切る", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: selectGameMode(undefined, PRACTICE) });
  const blue = game.connect();
  const green = game.connect();
  host.send({ type: "startGame" });
  green.send({ type: "place", betId: "straight:3", values: [100] });
  host.send({ type: "confirmBet" });
  blue.send({ type: "confirmBet" });
  assert.equal(game.state.round.phase, "open");
  green.leave();
  assert.equal(game.state.round.phase, "closed");
  assert.deepEqual(game.state.ledger.bets, []);
  assert.deepEqual(game.spins, [game.state.round.id]);
});

test("BLUFFの投票中はゲストの退出を断り、参加者と票をそのまま残す", () => {
  const { state, host, guests } = voting(3);
  const [blue, leaver] = guests;
  const target = state.bluff!.evidence[2]!.owner;
  blue!.send({ type: "selectBluffVote", choice: target });
  host.send({ type: "selectBluffVote", choice: null });
  host.send({ type: "confirmBluffVote" });
  leaver!.leave();
  assert.deepEqual(leaver!.last(), { type: "error", code: "rejected" });
  assert.ok(state.sessions.green);
  assert.equal(state.bluff?.votes.blue?.choice, target);
  assert.equal(state.round.phase, "bluffVoting");
});

test("BLUFFのうそつきは、試合中に退出して投票先から抜けることができない", () => {
  const { state, guests } = voting(3);
  Object.assign(state.bluff!, { liar: "blue" });
  const evidence = [...state.bluff!.evidence];
  guests[0]!.leave();
  assert.deepEqual(guests[0]!.last(), { type: "error", code: "rejected" });
  assert.ok(state.sessions.blue);
  assert.deepEqual(state.bluff!.evidence, evidence);
});

test("BLUFFで投票する人がNPCだけになると、すぐ開票する", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: bluffSettings });
  for (let i = 0; i < 3; i += 1) host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  game.tick(BLUFF_TIMING.role + 15000);
  game.finishSpin();
  const match = game.state.deathmatch!;
  game.state.deathmatch = {
    ...match,
    players: { ...match.players, red: { ...match.players.red!, eliminated: true } },
  };
  game.tick(BLUFF_TIMING.discussion);
  assert.equal(game.state.round.phase, "bluffVotes");
});

test("BLUFFの回転の準備に失敗するとやり直しになり、ホストがもう一度始められる", () => {
  let fail = true;
  const game = setup({ spinFails: () => fail });
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: bluffSettings });
  game.connect();
  game.connect();
  host.send({ type: "startGame" });
  game.tick(0);
  assert.equal(game.state.round.phase, "retry");
  fail = false;
  host.send({ type: "start" });
  game.tick(0);
  assert.equal(game.state.round.phase, "bluffRole");
});

test("BLUFFの精算の演出が終わらない参加者がいても、時間が来れば次に進む", () => {
  const { state, host, tick } = voting(3);
  tick(BLUFF_TIMING.hostClose);
  host.send({ type: "closeBluffVote" });
  tick(BLUFF_TIMING.votes + BLUFF_TIMING.identity);
  assert.equal(state.round.phase, "settling");
  tick(MAX_SETTLEMENT_WAIT_MS - 1);
  assert.equal(state.round.phase, "settling");
  tick(1);
  assert.equal(state.round.phase, "presentation");
  assert.equal(state.settlement, null);
});

test("締め切りのタイマーが早く動いた場合は、締め切らずに待ち直す", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: selectGameMode(undefined, SIMPLE) });
  game.connect();
  host.send({ type: "startGame" });
  const remaining = game.state.deathmatch!.endsAt! - 1000;
  game.dropTimers();
  game.room.expireBetting(game.state.round.id);
  assert.equal(game.state.round.phase, "open");
  game.tick(remaining);
  assert.equal(game.state.round.phase, "closed");
});

test("BLUFF・脱落・順位のタイマーが早く動いた場合は、段階を進めずに待ち直す", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: bluffSettings });
  const blue = game.connect();
  host.send({ type: "addNpc" });
  host.send({ type: "startGame" });
  const match = game.state.deathmatch!;
  game.state.deathmatch = {
    ...match,
    players: { ...match.players, blue: { ...match.players.blue!, assets: 100 } },
  };
  const wallets = game.state.ledger.wallets;
  game.state.ledger = createPlayerRound((owner) =>
    owner === "blue"
      ? { 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 1, 500: 0, 1000: 0 }
      : wallets[owner].held,
  );
  game.tick(BLUFF_TIMING.role);
  host.send({ type: "place", betId: "straight:1", values: [100] });
  blue.send({ type: "place", betId: "straight:2", values: [100] });
  host.send({ type: "confirmBet" });
  blue.send({ type: "confirmBet" });
  game.tick(15000);
  game.finishSpin();
  game.dropTimers();
  game.room.expireBluff(game.state.round.id, "bluffDiscussion");
  assert.equal(game.state.round.phase, "bluffDiscussion");
  game.tick(BLUFF_TIMING.discussion);
  assert.equal(game.state.round.phase, "bluffVoting");
  game.tick(BLUFF_TIMING.hostClose);
  host.send({ type: "closeBluffVote" });
  game.tick(BLUFF_TIMING.votes + BLUFF_TIMING.identity);
  game.room.expireSettlement(game.state.round.id);
  assert.equal(game.state.round.phase, "elimination");
  game.dropTimers();
  game.room.expireElimination(game.state.deathmatch!.elimination!.id);
  assert.equal(game.state.round.phase, "elimination");
  game.tick(ELIMINATION_MS);
  assert.equal(game.state.round.phase, "presentation");
  game.dropTimers();
  game.room.expirePresentation(game.state.deathmatch!.competition!.presentation!.id);
  assert.equal(game.state.round.phase, "presentation");
  game.tick(STANDINGS_MS);
  assert.equal(game.state.round.phase, "finished");
});

test("演出を待つ参加者がいない精算は、すぐ順位の発表に進む", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: selectGameMode(undefined, SIMPLE) });
  const guest = game.connect();
  host.send({ type: "startGame" });
  game.tick(game.state.deathmatch!.endsAt! - 1000);
  host.disconnect();
  guest.disconnect();
  assert.equal(game.finishSpin(), false);
  assert.equal(game.state.round.phase, "presentation");
  assert.equal(game.state.settlement, null);
});

test("テーブルにない当たり番号は受け付けない", () => {
  const game = setup();
  game.bind();
  const host = game.connect(game.token);
  host.send({ type: "updateSettings", settings: selectGameMode(undefined, SIMPLE) });
  game.connect();
  host.send({ type: "startGame" });
  game.tick(game.state.deathmatch!.endsAt! - 1000);
  game.room.advance("spin");
  assert.throws(() => game.room.publishWheel(game.state.round.id, spun(99)), RangeError);
  assert.equal(game.state.wheel, null);
  assert.equal(game.state.round.phase, "spinning");
});
