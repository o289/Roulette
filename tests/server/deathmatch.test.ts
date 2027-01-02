import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  chipValue,
  exchangeStep,
  quoteExchange,
} from "../../shared/games/common/state/chip-exchange.ts";
import {
  closeBetting,
  exchangeChips,
  finishRound,
  initialChips,
  minimumBet,
  startMatch,
  updateStake,
} from "../../server/core/games/roulette/modes/deathmatch/rules.ts";
import { BOARD_BETS } from "../../shared/games/common/board/board-model.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { ELIMINATION_MS, SHOWDOWN_MS } from "../../shared/round-timing.ts";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import type { WheelPhysicsState } from "../../shared/games/common/wheel/wheel-physics.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../../shared/games/common/state/player-chip-wallet.ts";

const defaults = DEFAULT_GAME_SETTINGS.values;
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

function game() {
  const token = crypto.randomUUID();
  let now = 100;
  let due: { time: number; run: () => void } | undefined;
  const spins: number[] = [];
  const state = createWaitingRoomState(token);
  const room = createRoom(state, undefined, { now: () => now, random: () => 0 });
  room.bindRoundDriver({
    after(delay, run) {
      const pending = { time: now + delay, run };
      due = pending;
      return () => {
        if (due === pending) due = undefined;
      };
    },
    playRound(id) {
      spins.push(id);
    },
  });

  function connect(joinToken?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const receive = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    const last = () => messages.at(-1);
    const snapshot = () => {
      const delivered = [...messages]
        .reverse()
        .find((message) => message.type === "state" || message.type === "joined");
      assert.ok(delivered);
      return delivered.state;
    };
    const send = (command: RoomCommand) => receive({ ...command, roundId: snapshot().round.id });
    receive({ type: "join", token: joinToken });
    const joined = last();
    return { joined, last, snapshot, send, receive, disconnect: connection.disconnect };
  }

  return {
    room,
    state,
    spins,
    connect,
    host: connect(token),
    elapse(ms: number) {
      now += ms;
      if (due && now >= due.time) due.run();
    },
    showResult() {
      const id = state.round.id;
      assert.equal(room.advance("spin")?.phase, "spinning");
      room.publishWheel(id, completedSpin);
      assert.equal(room.advance("result")?.phase, "result");
      room.beginSettlement();
      return id;
    },
  };
}

test("設定値から初期所持コインと段階ごとの最低BET額を算出する", () => {
  assert.deepEqual([2500, 5000, 10000, 20000].map(initialChips), [
    { 2.5: 0, 5: 6, 10: 7, 25: 8, 100: 12, 500: 0, 1000: 1 },
    { 2.5: 0, 5: 8, 10: 11, 25: 14, 100: 25, 500: 0, 1000: 2 },
    { 2.5: 0, 5: 16, 10: 22, 25: 28, 100: 50, 500: 0, 1000: 4 },
    { 2.5: 0, 5: 30, 10: 45, 25: 56, 100: 100, 500: 0, 1000: 8 },
  ]);
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((round) => minimumBet({ ...defaults, increaseInterval: 2 }, round)),
    [250, 250, 750, 750, 1250],
  );
  assert.deepEqual(
    [1, 2, 3, 4].map((round) => minimumBet({ ...defaults, increaseInterval: 3 }, round)),
    [250, 250, 250, 1000],
  );
});

test("ホストだけが2〜6人で開始でき、全員に同じ設定が届く", () => {
  const { host, connect, state } = game();
  host.send({ type: "startGame" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  const guest = connect();
  guest.send({ type: "startGame" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  for (let index = 0; index < 4; index++) assert.equal(connect().joined?.type, "joined");
  assert.deepEqual(connect().joined, { type: "error", code: "full" });
  host.receive({
    type: "startGame",
    roundId: 1,
    settings: { mode: "deathmatch", values: { ...defaults, initialFunds: 9999 } },
  } as unknown as RoomRequest);
  assert.deepEqual(host.last(), { type: "error", code: "invalid" });
  const settings = {
    mode: "deathmatch",
    values: { ...defaults, betDurationSeconds: 15, initialFunds: 2500 },
  } as const;
  host.send({ type: "updateSettings", settings });
  host.send({ type: "startGame" });
  assert.equal(state.room?.phase, "playing");
  assert.deepEqual(host.snapshot().room?.settings, settings);
  assert.deepEqual(guest.snapshot().room?.settings, settings);
  assert.equal(state.deathmatch?.endsAt, 15_100);
  assert.equal(Object.keys(state.deathmatch?.players ?? {}).length, 6);
  assert.equal(chipValue(host.snapshot().held), 2500);
});

test("別々のBETを合算し、全員が確定するまで確定済みのプレイヤーだけを固定する", () => {
  const { host, connect, spins, state } = game();
  const guest = connect();
  host.send({ type: "startGame" });
  assert.equal(state.deathmatch?.endsAt, 60_100);
  host.send({ type: "confirmBet" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  host.send({ type: "place", betId: "straight:0", values: [100, 100] });
  host.send({ type: "place", betId: "straight:11", values: [10, 10, 10, 10, 10] });
  host.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "open");
  host.send({ type: "undo" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  host.send({ type: "exchange", from: 1000, to: 100 });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  guest.send({ type: "place", betId: "straight:0", values: [1000] });
  guest.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "closed");
  assert.deepEqual(spins, [2]);
  assert.equal(state.deathmatch?.players.red?.totalBet, 250);
  assert.equal(state.deathmatch?.players.blue?.totalBet, 1000);
});

test("締切時に手動BETを維持して不足分だけ一度補い、再生後に精算する", () => {
  const { host, connect, room, state, elapse, spins, showResult } = game();
  const guest = connect();
  host.send({ type: "startGame" });
  host.send({ type: "place", betId: "straight:11", values: [100] });
  guest.send({ type: "place", betId: "straight:0", values: [1000] });
  elapse(60_000);
  assert.equal(state.round.phase, "closed");
  assert.deepEqual(spins, [2]);
  assert.equal(state.deathmatch?.players.red?.autoBet, 150);
  assert.equal(state.deathmatch?.players.blue?.autoBet, 0);
  assert.equal(
    state.ledger.bets.filter(({ owner, betId }) => owner === "red" && betId === "straight:11")
      .length,
    1,
  );
  assert.equal(
    new Set(
      state.ledger.bets
        .filter(({ owner, betId }) => owner === "red" && betId !== "straight:11")
        .map(({ betId }) => betId),
    ).size,
    1,
  );
  room.expireBetting(2);
  assert.deepEqual(spins, [2]);
  host.send({ type: "undo" });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  const id = showResult();
  host.receive({ type: "settlementDone", roundId: id });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.round.phase, "settling");
  guest.receive({ type: "settlementDone", roundId: id });
  assert.equal(state.deathmatch?.roundNumber, 2);
  assert.equal(host.snapshot().deathmatch?.minimumBet, 500);
  assert.equal(state.deathmatch?.players.red?.totalBet, 250);
  assert.equal(state.deathmatch?.players.red?.confirmed, false);
});

test("両替で価値を保ち、選んだBET先に必要な分だけ補う", () => {
  const { match } = startMatch(defaults, ["red", "blue"], 0);
  let ledger = createPlayerRound(() => ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 1 }));
  const changed = exchangeChips(ledger, "red", 1000, 100);
  assert.equal(chipValue(changed.wallets.red.held), 1000);
  assert.deepEqual(
    exchangeChips(changed, "red", 100, 1000).wallets.red.held,
    ledger.wallets.red.held,
  );
  const selected = BOARD_BETS.at(-1)!;
  const closed = closeBetting(match, ledger, () => 1 - Number.EPSILON);
  assert.ok(closed);
  ledger = closed.ledger;
  assert.ok(ledger.bets.every((chip) => chip.betId === selected.id));
  assert.deepEqual(ledger.wallets.red.held, {
    2.5: 0,
    5: 0,
    10: 0,
    25: 2,
    100: 2,
    500: 1,
    1000: 0,
  });
  assert.equal(
    ledger.bets.filter(({ owner }) => owner === "red").reduce((sum, chip) => sum + chip.amount, 0),
    250,
  );
});

test("最後に置かれたBETだけを数え、取り消しや両替で資産を維持する", () => {
  const { match, ledger } = startMatch(defaults, ["red", "blue"], 0);
  const placed = applyBetCommand(ledger, "red", {
    type: "place",
    betId: "straight:0",
    values: [1000, 1000],
  });
  assert.equal(exchangeChips(placed, "red", 1000, 100), placed);
  const undone = applyBetCommand(placed, "red", { type: "undo" });
  const closed = closeBetting(updateStake(match, undone, "red"), undone, () => 0);
  assert.ok(closed);
  assert.equal(closed.match.players.red?.totalBet, 250);
});

test("同額での脱落を認め、先に脱落した観戦者を固定し、最後の同時脱落者を順位付けする", () => {
  const { match } = startMatch(defaults, ["red", "blue", "green"], 0);
  const ledger = createPlayerRound((owner) => ({
    2.5: 0,
    5: 0,
    10: 0,
    25: 0,
    100: owner === "red" ? 5 : owner === "blue" ? 4 : 0,
    500: 0,
    1000: 0,
  }));
  const soleSurvivor = finishRound(match, ledger, defaults, 0);
  assert.equal(soleSurvivor.players.red?.eliminated, false);
  assert.equal(soleSurvivor.players.blue?.eliminated, true);
  assert.equal(soleSurvivor.players.green?.eliminated, true);
  assert.deepEqual(soleSurvivor.result, { kind: "win", winners: ["red"] });

  const out = createPlayerRound((owner) => ({
    2.5: 0,
    5: owner === "red" ? 2 : 0,
    10: 0,
    25: 0,
    100: 0,
    500: 0,
    1000: 0,
  }));
  const previous = {
    ...match,
    players: {
      red: { ...match.players.red!, totalBet: 250 },
      blue: { ...match.players.blue!, totalBet: 1000 },
      green: { ...match.players.green!, assets: 9999, totalBet: 9999, eliminated: true },
    },
  };
  const ranked = finishRound(previous, out, defaults, 0);
  assert.deepEqual(ranked.result, { kind: "win", winners: ["red"] });
  assert.equal(ranked.players.green, previous.players.green);
  const zero = createPlayerRound(() => ({ 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0 }));
  assert.deepEqual(finishRound(previous, zero, defaults, 0).result, {
    kind: "win",
    winners: ["blue"],
  });
  assert.deepEqual(finishRound(match, zero, defaults, 0).result, {
    kind: "draw",
    winners: ["red", "blue", "green"],
  });
});

test("観戦者は席を保ち後続のBETを妨げない。結果画面でラウンドを止め、再戦で試合を初期化する", () => {
  const { host, connect, room, state, showResult, elapse } = game();
  const guest = connect();
  const spectator = connect();
  host.send({ type: "startGame" });
  host.send({ type: "place", betId: "straight:0", values: [1000] });
  guest.send({ type: "place", betId: "straight:0", values: [1000] });
  spectator.send({
    type: "place",
    betId: "straight:11",
    values: [
      1000,
      1000,
      ...Array<100>(25).fill(100),
      ...Array<25>(14).fill(25),
      ...Array<10>(11).fill(10),
      ...Array<5>(8).fill(5),
    ],
  });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  spectator.send({ type: "confirmBet" });
  room.expireSettlement(showResult());
  assert.equal(state.deathmatch?.players.green?.eliminated, true);
  spectator.send({ type: "exchange", from: 10, to: 5 });
  assert.deepEqual(spectator.last(), { type: "error", code: "rejected" });
  assert.equal(host.snapshot().round.phase, "elimination");
  assert.equal(state.deathmatch?.endsAt, null);
  assert.deepEqual(state.deathmatch?.elimination?.eliminated, ["green"]);
  elapse(ELIMINATION_MS - 1);
  host.send({ type: "place", betId: "straight:0", values: [1000] });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  elapse(1);
  host.send({ type: "place", betId: "straight:0", values: [1000] });
  const holding = guest.snapshot().held;
  const all = ([1000, 500, 100, 25, 10, 5, 2.5] as const).flatMap((value) =>
    Array<typeof value>(holding[value]).fill(value),
  );
  guest.send({ type: "place", betId: "straight:11", values: all });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  assert.equal(state.round.phase, "closed");
  room.expireSettlement(showResult());
  assert.equal(host.snapshot().round.phase, "elimination");
  elapse(ELIMINATION_MS);
  assert.equal(state.room?.phase, "finished");
  assert.deepEqual(state.deathmatch?.result, { kind: "win", winners: ["red"] });
  assert.equal(state.deathmatch?.players.green?.totalBet, 5000);
  assert.equal(state.deathmatch?.players.green?.assets, 0);
  assert.equal(state.deathmatch?.endsAt, null);
  assert.ok(state.deathmatch?.finishedAt);
  assert.deepEqual(host.snapshot().statistics?.series.green, [
    { round: 0, assets: 5000 },
    { round: 1, assets: 0 },
  ]);
  assert.deepEqual(host.snapshot().statistics?.series.red, [
    { round: 0, assets: 5000 },
    { round: 1, assets: 40000 },
    { round: 2, assets: 75000 },
  ]);
  assert.equal(host.snapshot().statistics?.maxPayout, 35000);
  host.send({ type: "startGame" });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.result, null);
  assert.equal(state.deathmatch?.players.green?.eliminated, false);
  assert.equal(state.deathmatch?.players.green?.totalBet, 0);
  assert.equal(host.snapshot().statistics, undefined);
  assert.deepEqual(state.statistics?.series.green, [{ round: 0, assets: 5000 }]);
});

test("一括両替で任意の額面を指定でき、選択中のコインを利用可能数から除外する", () => {
  const held = { 2.5: 500, 5: 0, 10: 45, 25: 0, 100: 25, 500: 0, 1000: 2 };
  assert.equal(exchangeStep(2.5, 1000), 400);
  assert.equal(exchangeStep(1000, 5), 1);
  assert.deepEqual(quoteExchange(held, 2.5, 1000, 400, 100), {
    amount: 1000,
    received: 1,
    held: { ...held, 2.5: 100, 1000: 3 },
  });
  assert.equal(quoteExchange(held, 2.5, 1000, 400, 101), null);
  assert.equal(quoteExchange(held, 2.5, 1000, 401), null);
  for (const count of [0, -1, 0.5, NaN, Infinity, 3])
    assert.equal(quoteExchange(held, 1000, 5, count), null);
  assert.equal(quoteExchange(held, 100, 100, 1), null);

  let ledger = createPlayerRound(() => held);
  ledger = updatePlayerRound(ledger, { type: "select", owner: "red", value: 1000 });
  assert.equal(exchangeChips(ledger, "red", 1000, 5, 2), ledger);
  const changed = exchangeChips(ledger, "red", 1000, 5, 1);
  assert.deepEqual(changed.wallets.red.selected, [1000]);
  assert.equal(chipValue(changed.wallets.red.held), chipValue(held));
  assert.equal(changed.wallets.blue, ledger.wallets.blue);
});

test("締切前の一括両替を受け付け、締切時の操作を拒否する", () => {
  const { host, connect, state, elapse } = game();
  connect();
  host.send({ type: "startGame" });
  host.send({ type: "place", betId: "straight:11", values: [100] });
  host.send({ type: "exchange", from: 100, to: 10, count: 4 });
  assert.equal(host.snapshot().held[100], 20);
  assert.equal(host.snapshot().held[10], 51);
  assert.equal(state.deathmatch?.players.red?.stake, 100);
  assert.equal(state.deathmatch?.players.red?.totalBet, 0);
  elapse(60_000);
  const frozen = state.ledger;
  host.send({ type: "exchange", from: 100, to: 10, count: 4 });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(state.ledger, frozen);
});

test("待機室はホストの確定設定だけを同期し、開始前のコインを持たず、開始時に設定を固定する", () => {
  const { host, connect, state } = game();
  assert.equal(chipValue(host.snapshot().held), 0);
  const guest = connect();
  const settings = {
    mode: "deathmatch",
    values: { ...defaults, initialFunds: 10000, initialMinimumBet: 500 },
  } as const;
  guest.send({ type: "updateSettings", settings });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  assert.deepEqual(host.snapshot().room?.settings, DEFAULT_GAME_SETTINGS);
  host.send({ type: "updateSettings", settings });
  assert.equal(host.snapshot().room?.phase, "waiting");
  assert.deepEqual(guest.snapshot().room?.settings, settings);
  const nextGuest = connect();
  assert.deepEqual(nextGuest.snapshot().room?.settings, settings);
  assert.equal(chipValue(guest.snapshot().held), 0);
  host.send({ type: "exchange", from: 1000, to: 100 });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(state.deathmatch, undefined);
  host.send({ type: "startGame" });
  assert.equal(host.snapshot().deathmatch?.minimumBet, 500);
  assert.equal(chipValue(guest.snapshot().held), 10000);
  const playing = state.ledger;
  host.send({ type: "startGame" });
  host.send({ type: "updateSettings", settings: DEFAULT_GAME_SETTINGS });
  assert.deepEqual(host.last(), { type: "error", code: "rejected" });
  assert.equal(state.ledger, playing);
  assert.deepEqual(host.snapshot().room?.settings, settings);
});

test("全員脱落時に最後の参加者だけを含むショーダウンを一度配信する", () => {
  const { host, connect, room, state, showResult, elapse, spins } = game();
  const guest = connect();
  host.send({ type: "startGame" });
  const all = [
    1000,
    1000,
    ...Array<100>(25).fill(100),
    ...Array<25>(14).fill(25),
    ...Array<10>(11).fill(10),
    ...Array<5>(8).fill(5),
  ] as const;
  for (const member of [host, guest]) {
    member.send({ type: "place", betId: "straight:11", values: all });
    member.send({ type: "confirmBet" });
  }
  const id = showResult();
  room.expireSettlement(id);
  const event = state.deathmatch?.elimination;
  assert.ok(event);
  assert.equal(event.survivors, 0);
  assert.deepEqual(event.eliminated, ["red", "blue"]);
  assert.deepEqual(state.deathmatch?.result, { kind: "draw", winners: ["red", "blue"] });
  room.expireSettlement(id);
  room.expireElimination(id - 1);
  elapse(ELIMINATION_MS + SHOWDOWN_MS - 1);
  assert.equal(state.deathmatch?.elimination, event);
  assert.equal(state.deathmatch?.endsAt, null);
  elapse(1);
  assert.equal(state.round.phase, "finished");
  assert.equal(state.deathmatch?.elimination, undefined);
  room.expireElimination(id);
  assert.deepEqual(spins, [id]);
  assert.equal(state.deathmatch?.roundNumber, 1);
});

test("ゲストが待機中に退出すると席を解放する", () => {
  const { host, connect } = game();
  const guest = connect();
  guest.receive({ type: "leave" });
  assert.deepEqual(guest.last(), { type: "left" });
  assert.deepEqual(host.snapshot().players, ["red"]);
  assert.equal(connect().snapshot().owner, "blue");
});

test("試合中はゲストの退出を断り、参加者と順位表に残す", () => {
  const { host, connect, state } = game();
  const guest = connect();
  connect();
  host.send({ type: "startGame" });
  guest.send({ type: "place", betId: BOARD_BETS[0].id, values: [1000] });
  guest.receive({ type: "leave" });
  assert.deepEqual(guest.last(), { type: "error", code: "rejected" });
  assert.ok(state.sessions.blue);
  assert.ok(state.deathmatch?.players.blue);
  assert.equal(state.ledger.bets.length, 1);
  assert.equal(host.snapshot().room?.phase, "playing");
});

test("脱落したゲストは、試合中でも退出できる", () => {
  const { host, connect, state } = game();
  const guest = connect();
  connect();
  host.send({ type: "startGame" });
  Object.assign(state.deathmatch!.players.blue!, { eliminated: true });
  guest.receive({ type: "leave" });
  assert.deepEqual(guest.last(), { type: "left" });
  assert.equal(state.sessions.blue, undefined);
});

test("ホストの明示的な退出で待機中・試合中の部屋を閉じる", () => {
  for (const start of [false, true]) {
    const { host, connect, elapse, spins } = game();
    const guest = connect();
    if (start) host.send({ type: "startGame" });
    host.receive({ type: "leave" });
    assert.deepEqual(host.last(), { type: "left" });
    assert.deepEqual(guest.last(), { type: "roomClosed" });
    assert.deepEqual(connect().joined, { type: "roomClosed" });
    elapse(120_000);
    assert.deepEqual(spins, []);
  }
});
