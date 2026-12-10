import assert from 'node:assert/strict';
import test from 'node:test';
import { chipValue, exchangeStep, quoteExchange } from '../../src/game/state/chip-exchange.ts';
import { closeBetting, exchangeChips, finishRound, initialChips, minimumBet, startMatch, updateStake } from '../../server/core/game-modes/deathmatch/rules.ts';
import { BOARD_BETS } from '../../src/game/board/board-model.ts';
import { applyBetCommand } from '../../server/core/room/bets.ts';
import { createRoom } from '../../server/core/room/room-service.ts';
import { createWaitingRoomState } from '../../server/core/room/room-state.ts';
import { ELIMINATION_MS, SHOWDOWN_MS } from '../../shared/round-timing.ts';
import { DEFAULT_GAME_SETTINGS } from '../../shared/game-modes/settings.ts';
import type { RoomCommand, RoomMessage, RoomRequest } from '../../shared/protocol.ts';
import type { WheelPhysicsState } from '../../src/game/wheel/wheel-physics.ts';
import { createPlayerRound, updatePlayerRound } from '../../src/game/state/player-chip-wallet.ts';

const defaults = DEFAULT_GAME_SETTINGS.values;
const completedSpin: WheelPhysicsState = {
  elapsed: 20, spinning: false, finished: true, result: 0,
  ball: { x: 0.26, y: 0.05, z: 0 }, ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0, rotorAngle: 0.2, rotorSpeed: 0, localRadius: 0.26, relativeSpeed: 0,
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
      return () => { if (due === pending) due = undefined; };
    },
    playRound(id) { spins.push(id); },
  });

  function connect(joinToken?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const receive = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    const last = () => messages.at(-1);
    const snapshot = () => {
      const delivered = [...messages].reverse().find((message) => message.type === 'state' || message.type === 'joined');
      assert.ok(delivered);
      return delivered.state;
    };
    const send = (command: RoomCommand) => receive({ ...command, roundId: snapshot().round.id });
    receive({ type: 'join', token: joinToken });
    const joined = last();
    return { joined, last, snapshot, send, receive, disconnect: connection.disconnect };
  }

  return {
    room, state, spins, connect, host: connect(token),
    elapse(ms: number) {
      now += ms;
      if (due && now >= due.time) due.run();
    },
    showResult() {
      const id = state.round.id;
      assert.equal(room.advance('spin')?.phase, 'spinning');
      room.publishWheel(id, completedSpin);
      assert.equal(room.advance('result')?.phase, 'result');
      room.beginSettlement();
      return id;
    },
  };
}

test('derives every starting wallet and each stepped minimum from settings', () => {
  assert.deepEqual([2500, 5000, 10000, 20000].map(initialChips), [
    { 1: 30, 10: 27, 100: 12, 1000: 1 },
    { 1: 50, 10: 45, 100: 25, 1000: 2 },
    { 1: 100, 10: 90, 100: 50, 1000: 4 },
    { 1: 200, 10: 180, 100: 100, 1000: 8 },
  ]);
  assert.deepEqual([1, 2, 3, 4, 5].map((round) => minimumBet({ ...defaults, increaseInterval: 2 }, round)),
    [250, 250, 750, 750, 1250]);
  assert.deepEqual([1, 2, 3, 4].map((round) => minimumBet({ ...defaults, increaseInterval: 3 }, round)),
    [250, 250, 250, 1000]);
});

test('only the host launches with two to six players, and everyone receives the same settings', () => {
  const { host, connect, state } = game();
  host.send({ type: 'startGame' });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  const guest = connect();
  guest.send({ type: 'startGame' });
  assert.deepEqual(guest.last(), { type: 'error', code: 'rejected' });
  for (let index = 0; index < 4; index++) assert.equal(connect().joined?.type, 'joined');
  assert.deepEqual(connect().joined, { type: 'error', code: 'full' });
  host.receive({ type: 'startGame', roundId: 1, settings: { mode: 'deathmatch', values: { ...defaults, initialFunds: 9999 } } } as unknown as RoomRequest);
  assert.deepEqual(host.last(), { type: 'error', code: 'invalid' });
  const settings = { mode: 'deathmatch', values: { ...defaults, betDurationSeconds: 15, initialFunds: 2500 } } as const;
  host.send({ type: 'updateSettings', settings });
  host.send({ type: 'startGame' });
  assert.equal(state.room?.phase, 'playing');
  assert.deepEqual(host.snapshot().room?.settings, settings);
  assert.deepEqual(guest.snapshot().room?.settings, settings);
  assert.equal(state.deathmatch?.endsAt, 15_100);
  assert.equal(Object.keys(state.deathmatch?.players ?? {}).length, 6);
  assert.equal(chipValue(host.snapshot().held), 2500);
});

test('confirmation aggregates separate bets and freezes only the confirmed player until everyone confirms', () => {
  const { host, connect, spins, state } = game();
  const guest = connect();
  host.send({ type: 'startGame' });
  assert.equal(state.deathmatch?.endsAt, 60_100);
  host.send({ type: 'confirmBet' });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  host.send({ type: 'place', betId: 'straight:0', values: [100, 100] });
  host.send({ type: 'place', betId: 'straight:11', values: [10, 10, 10, 10, 10] });
  host.send({ type: 'confirmBet' });
  assert.equal(state.round.phase, 'open');
  host.send({ type: 'undo' });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  host.send({ type: 'exchange', from: 1000, to: 100 });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  guest.send({ type: 'place', betId: 'straight:0', values: [1000] });
  guest.send({ type: 'confirmBet' });
  assert.equal(state.round.phase, 'closed');
  assert.deepEqual(spins, [2]);
  assert.equal(state.deathmatch?.players.red?.totalBet, 250);
  assert.equal(state.deathmatch?.players.blue?.totalBet, 1000);
});

test('deadline preserves manual wagers, funds the exact difference once and settles after playback', () => {
  const { host, connect, room, state, elapse, spins, showResult } = game();
  const guest = connect();
  host.send({ type: 'startGame' });
  host.send({ type: 'place', betId: 'straight:11', values: [100] });
  guest.send({ type: 'place', betId: 'straight:0', values: [1000] });
  elapse(60_000);
  assert.equal(state.round.phase, 'closed');
  assert.deepEqual(spins, [2]);
  assert.equal(state.deathmatch?.players.red?.autoBet, 150);
  assert.equal(state.deathmatch?.players.blue?.autoBet, 0);
  assert.equal(state.ledger.bets.filter(({ owner, betId }) => owner === 'red' && betId === 'straight:11').length, 1);
  assert.equal(new Set(state.ledger.bets.filter(({ owner, betId }) => owner === 'red' && betId !== 'straight:11').map(({ betId }) => betId)).size, 1);
  room.expireBetting(2);
  assert.deepEqual(spins, [2]);
  host.send({ type: 'undo' });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  const id = showResult();
  host.receive({ type: 'settlementDone', roundId: id });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.round.phase, 'settling');
  guest.receive({ type: 'settlementDone', roundId: id });
  assert.equal(state.deathmatch?.roundNumber, 2);
  assert.equal(host.snapshot().deathmatch?.minimumBet, 500);
  assert.equal(state.deathmatch?.players.red?.totalBet, 250);
  assert.equal(state.deathmatch?.players.red?.confirmed, false);
});

test('change preserves held value and generates only what is required to fund the selected spot', () => {
  const { match } = startMatch(defaults, ['red', 'blue'], 0);
  let ledger = createPlayerRound(() => ({ 1: 0, 10: 0, 100: 0, 1000: 1 }));
  const changed = exchangeChips(ledger, 'red', 1000, 100);
  assert.equal(chipValue(changed.wallets.red.held), 1000);
  assert.deepEqual(exchangeChips(changed, 'red', 100, 1000).wallets.red.held, ledger.wallets.red.held);
  const selected = BOARD_BETS.at(-1)!;
  const closed = closeBetting(match, ledger, () => 1 - Number.EPSILON);
  assert.ok(closed);
  ledger = closed.ledger;
  assert.ok(ledger.bets.every((chip) => chip.betId === selected.id));
  assert.deepEqual(ledger.wallets.red.held, { 1: 0, 10: 5, 100: 7, 1000: 0 });
  assert.equal(ledger.bets.filter(({ owner }) => owner === 'red').reduce((sum, chip) => sum + chip.amount, 0), 250);
});

test('only final placed bets count: undo and exchanges preserve assets', () => {
  const { match, ledger } = startMatch(defaults, ['red', 'blue'], 0);
  const placed = applyBetCommand(ledger, 'red', { type: 'place', betId: 'straight:0', values: [1000, 1000] });
  assert.equal(exchangeChips(placed, 'red', 1000, 100), placed);
  const undone = applyBetCommand(placed, 'red', { type: 'undo' });
  const closed = closeBetting(updateStake(match, undone, 'red'), undone, () => 0);
  assert.ok(closed);
  assert.equal(closed.match.players.red?.totalBet, 250);
});

test('elimination allows equality, freezes prior spectators and ranks the last simultaneous eliminations', () => {
  const { match } = startMatch(defaults, ['red', 'blue', 'green'], 0);
  const ledger = createPlayerRound((owner) => ({ 1: 0, 10: 0, 100: owner === 'red' ? 5 : owner === 'blue' ? 4 : 0, 1000: 0 }));
  const soleSurvivor = finishRound(match, ledger, defaults, 0);
  assert.equal(soleSurvivor.players.red?.eliminated, false);
  assert.equal(soleSurvivor.players.blue?.eliminated, true);
  assert.equal(soleSurvivor.players.green?.eliminated, true);
  assert.deepEqual(soleSurvivor.result, { kind: 'win', winners: ['red'] });

  const out = createPlayerRound((owner) => ({ 1: owner === 'red' ? 10 : 0, 10: 0, 100: 0, 1000: 0 }));
  const previous = { ...match, players: {
    red: { ...match.players.red!, totalBet: 250 },
    blue: { ...match.players.blue!, totalBet: 1000 },
    green: { ...match.players.green!, assets: 9999, totalBet: 9999, eliminated: true },
  } };
  const ranked = finishRound(previous, out, defaults, 0);
  assert.deepEqual(ranked.result, { kind: 'win', winners: ['red'] });
  assert.equal(ranked.players.green, previous.players.green);
  const zero = createPlayerRound(() => ({ 1: 0, 10: 0, 100: 0, 1000: 0 }));
  assert.deepEqual(finishRound(previous, zero, defaults, 0).result, { kind: 'win', winners: ['blue'] });
  assert.deepEqual(finishRound(match, zero, defaults, 0).result, { kind: 'draw', winners: ['red', 'blue', 'green'] });
});

test('spectators keep their seat without blocking later bets; results stop rounds and restart resets the match', () => {
  const { host, connect, room, state, showResult, elapse } = game();
  const guest = connect();
  const spectator = connect();
  host.send({ type: 'startGame' });
  host.send({ type: 'place', betId: 'straight:0', values: [1000] });
  guest.send({ type: 'place', betId: 'straight:0', values: [1000] });
  spectator.send({ type: 'place', betId: 'straight:11', values: [1000, 1000, ...Array<100>(25).fill(100), ...Array<10>(45).fill(10), ...Array<1>(50).fill(1)] });
  host.send({ type: 'confirmBet' });
  guest.send({ type: 'confirmBet' });
  spectator.send({ type: 'confirmBet' });
  room.expireSettlement(showResult());
  assert.equal(state.deathmatch?.players.green?.eliminated, true);
  spectator.send({ type: 'exchange', from: 10, to: 1 });
  assert.deepEqual(spectator.last(), { type: 'error', code: 'rejected' });
  assert.equal(host.snapshot().round.phase, 'elimination');
  assert.equal(state.deathmatch?.endsAt, null);
  assert.deepEqual(state.deathmatch?.elimination?.eliminated, ['green']);
  elapse(ELIMINATION_MS - 1);
  host.send({ type: 'place', betId: 'straight:0', values: [1000] });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  elapse(1);
  host.send({ type: 'place', betId: 'straight:0', values: [1000] });
  const holding = guest.snapshot().held;
  const all = ([1000, 100, 10, 1] as const).flatMap((value) => Array<typeof value>(holding[value]).fill(value));
  guest.send({ type: 'place', betId: 'straight:11', values: all });
  host.send({ type: 'confirmBet' });
  guest.send({ type: 'confirmBet' });
  assert.equal(state.round.phase, 'closed');
  room.expireSettlement(showResult());
  assert.equal(host.snapshot().round.phase, 'elimination');
  elapse(ELIMINATION_MS);
  assert.equal(state.room?.phase, 'finished');
  assert.deepEqual(state.deathmatch?.result, { kind: 'win', winners: ['red'] });
  assert.equal(state.deathmatch?.players.green?.totalBet, 5000);
  assert.equal(state.deathmatch?.players.green?.assets, 0);
  assert.equal(state.deathmatch?.endsAt, null);
  assert.ok(state.deathmatch?.finishedAt);
  assert.deepEqual(host.snapshot().statistics?.series.green, [{ round: 0, assets: 5000 }, { round: 1, assets: 0 }]);
  assert.deepEqual(host.snapshot().statistics?.series.red, [
    { round: 0, assets: 5000 }, { round: 1, assets: 40000 }, { round: 2, assets: 75000 },
  ]);
  assert.equal(host.snapshot().statistics?.maxPayout, 35000);
  host.send({ type: 'startGame' });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.result, null);
  assert.equal(state.deathmatch?.players.green?.eliminated, false);
  assert.equal(state.deathmatch?.players.green?.totalBet, 0);
  assert.equal(host.snapshot().statistics, undefined);
  assert.deepEqual(state.statistics?.series.green, [{ round: 0, assets: 5000 }]);
});

test('bulk exchange quotes any pair and excludes selected coins from available stock', () => {
  const held = { 1: 1250, 10: 45, 100: 25, 1000: 2 };
  assert.equal(exchangeStep(1, 1000), 1000);
  assert.equal(exchangeStep(1000, 1), 1);
  assert.deepEqual(quoteExchange(held, 1, 1000, 1000, 250), {
    amount: 1000, received: 1, held: { ...held, 1: 250, 1000: 3 },
  });
  assert.equal(quoteExchange(held, 1, 1000, 1000, 251), null);
  assert.equal(quoteExchange(held, 1, 1000, 1001), null);
  for (const count of [0, -1, 0.5, NaN, Infinity, 3]) assert.equal(quoteExchange(held, 1000, 1, count), null);
  assert.equal(quoteExchange(held, 100, 100, 1), null);

  let ledger = createPlayerRound(() => held);
  ledger = updatePlayerRound(ledger, { type: 'select', owner: 'red', value: 1000 });
  assert.equal(exchangeChips(ledger, 'red', 1000, 1, 2), ledger);
  const changed = exchangeChips(ledger, 'red', 1000, 1, 1);
  assert.deepEqual(changed.wallets.red.selected, [1000]);
  assert.equal(chipValue(changed.wallets.red.held), chipValue(held));
  assert.equal(changed.wallets.blue, ledger.wallets.blue);
});

test('a bulk exchange is authoritative before the deadline and rejected at the deadline', () => {
  const { host, connect, state, elapse } = game();
  connect();
  host.send({ type: 'startGame' });
  host.send({ type: 'place', betId: 'straight:11', values: [100] });
  host.send({ type: 'exchange', from: 100, to: 10, count: 4 });
  assert.equal(host.snapshot().held[100], 20);
  assert.equal(host.snapshot().held[10], 85);
  assert.equal(state.deathmatch?.players.red?.stake, 100);
  assert.equal(state.deathmatch?.players.red?.totalBet, 0);
  elapse(60_000);
  const frozen = state.ledger;
  host.send({ type: 'exchange', from: 100, to: 10, count: 4 });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  assert.equal(state.ledger, frozen);
});

test('waiting rooms synchronize only confirmed host settings, have no starting chips, and lock settings at launch', () => {
  const { host, connect, state } = game();
  assert.equal(chipValue(host.snapshot().held), 0);
  const guest = connect();
  const settings = { mode: 'deathmatch', values: { ...defaults, initialFunds: 10000, initialMinimumBet: 500 } } as const;
  guest.send({ type: 'updateSettings', settings });
  assert.deepEqual(guest.last(), { type: 'error', code: 'rejected' });
  assert.deepEqual(host.snapshot().room?.settings, DEFAULT_GAME_SETTINGS);
  host.send({ type: 'updateSettings', settings });
  assert.equal(host.snapshot().room?.phase, 'waiting');
  assert.deepEqual(guest.snapshot().room?.settings, settings);
  const nextGuest = connect();
  assert.deepEqual(nextGuest.snapshot().room?.settings, settings);
  assert.equal(chipValue(guest.snapshot().held), 0);
  host.send({ type: 'exchange', from: 1000, to: 100 });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  assert.equal(state.deathmatch, undefined);
  host.send({ type: 'startGame' });
  assert.equal(host.snapshot().deathmatch?.minimumBet, 500);
  assert.equal(chipValue(guest.snapshot().held), 10000);
  const playing = state.ledger;
  host.send({ type: 'startGame' });
  host.send({ type: 'updateSettings', settings: DEFAULT_GAME_SETTINGS });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  assert.equal(state.ledger, playing);
  assert.deepEqual(host.snapshot().room?.settings, settings);
});

test('an all-out settlement publishes one showdown event with just the latest players', () => {
  const { host, connect, room, state, showResult, elapse, spins } = game();
  const guest = connect();
  host.send({ type: 'startGame' });
  const all = [1000, 1000, ...Array<100>(25).fill(100), ...Array<10>(45).fill(10), ...Array<1>(50).fill(1)] as const;
  for (const member of [host, guest]) {
    member.send({ type: 'place', betId: 'straight:11', values: all });
    member.send({ type: 'confirmBet' });
  }
  const id = showResult();
  room.expireSettlement(id);
  const event = state.deathmatch?.elimination;
  assert.ok(event);
  assert.equal(event.survivors, 0);
  assert.deepEqual(event.eliminated, ['red', 'blue']);
  assert.deepEqual(state.deathmatch?.result, { kind: 'draw', winners: ['red', 'blue'] });
  room.expireSettlement(id);
  room.expireElimination(id - 1);
  elapse(ELIMINATION_MS + SHOWDOWN_MS - 1);
  assert.equal(state.deathmatch?.elimination, event);
  assert.equal(state.deathmatch?.endsAt, null);
  elapse(1);
  assert.equal(state.round.phase, 'finished');
  assert.equal(state.deathmatch?.elimination, undefined);
  room.expireElimination(id);
  assert.deepEqual(spins, [id]);
  assert.equal(state.deathmatch?.roundNumber, 1);
});

test('a guest explicitly leaves from waiting and frees the seat', () => {
  const { host, connect } = game();
  const guest = connect();
  guest.receive({ type: 'leave' });
  assert.deepEqual(guest.last(), { type: 'left' });
  assert.deepEqual(host.snapshot().players, ['red']);
  assert.equal(connect().snapshot().owner, 'blue');
});

test('a guest leaving during betting stops taking part in the match', () => {
  const { host, connect, state } = game();
  const guest = connect();
  const other = connect();
  host.send({ type: 'startGame' });
  guest.send({ type: 'place', betId: BOARD_BETS[0].id, values: [1000] });
  guest.receive({ type: 'leave' });
  assert.deepEqual(guest.last(), { type: 'left' });
  assert.equal(state.sessions.blue, undefined);
  assert.equal(state.deathmatch?.players.blue, undefined);
  assert.deepEqual(state.ledger.bets, []);
  assert.deepEqual(other.snapshot().players, ['red', 'green']);
  assert.equal(other.snapshot().room?.phase, 'playing');
  other.receive({ type: 'leave' });
  assert.equal(host.snapshot().room?.phase, 'finished');
  assert.deepEqual(host.snapshot().deathmatch?.result, { kind: 'win', winners: ['red'] });
});

test('explicit host departure closes the room in waiting and during a match', () => {
  for (const start of [false, true]) {
    const { host, connect, elapse, spins } = game();
    const guest = connect();
    if (start) host.send({ type: 'startGame' });
    host.receive({ type: 'leave' });
    assert.deepEqual(host.last(), { type: 'left' });
    assert.deepEqual(guest.last(), { type: 'roomClosed' });
    assert.deepEqual(connect().joined, { type: 'roomClosed' });
    elapse(120_000);
    assert.deepEqual(spins, []);
  }
});

test('practice is untimed, accepts unlimited chips and repeats after common settlement', () => {
  const { host, connect, state, spins, elapse, showResult } = game();
  const settings = { mode: 'practice', values: {} } as const;
  host.send({ type: 'updateSettings', settings });
  host.send({ type: 'startGame' });
  assert.equal(host.last()?.type, 'error');
  const guest = connect();
  host.send({ type: 'startGame' });
  const opening = host.snapshot().held;
  elapse(7_200_000);
  assert.equal(state.round.phase, 'open');
  assert.equal(state.deathmatch, undefined);
  host.send({ type: 'place', betId: 'invalid', values: [1000] });
  assert.equal(host.last()?.type, 'error');
  host.send({ type: 'place', betId: 'straight:0', values: [1000, 1000, 1000] });
  assert.equal(state.ledger.bets.length, 3);
  assert.deepEqual(host.snapshot().held, opening);
  host.send({ type: 'undo' });
  assert.equal(state.ledger.bets.length, 0);
  assert.deepEqual(host.snapshot().held, opening);
  host.send({ type: 'place', betId: 'straight:0', values: [1000, 1000, 1000] });
  host.send({ type: 'confirmBet' });
  host.send({ type: 'undo' });
  assert.equal(host.last()?.type, 'error');
  assert.deepEqual(spins, []);
  guest.send({ type: 'confirmBet' });
  assert.equal(spins.length, 1);
  const roundId = showResult();
  const payout = state.settlement?.winning[0]?.players[0];
  assert.equal(payout?.amount, 105_000);
  host.receive({ type: 'settlementDone', roundId });
  guest.receive({ type: 'settlementDone', roundId });
  assert.deepEqual(host.snapshot().practice, { confirmed: [], roundNumber: 2, playerCount: 2 });
  assert.deepEqual(host.snapshot().held, opening);
  assert.equal(state.ledger.bets.length, 0);
});

test('only the host can end practice mid-spin and start a fresh Death Match in the same room', () => {
  const { host, connect, state, room } = game();
  const guest = connect();
  host.send({ type: 'updateSettings', settings: { mode: 'practice', values: {} } });
  host.send({ type: 'startGame' });
  guest.receive({ type: 'endPractice' });
  assert.equal(guest.last()?.type, 'error');
  host.send({ type: 'confirmBet' });
  guest.send({ type: 'confirmBet' });
  assert.equal(room.advance('spin')?.phase, 'spinning');
  const oldRoundId = state.round.id;
  host.receive({ type: 'endPractice' });
  assert.equal(state.practice, undefined);
  assert.equal(state.room?.phase, 'waiting');
  assert.equal(state.settlement, null);
  room.publishWheel(oldRoundId, completedSpin);
  assert.equal(state.wheel, null);
  assert.deepEqual(guest.snapshot().players, ['red', 'blue']);
  host.send({ type: 'startGame' });
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(chipValue(host.snapshot().held), defaults.initialFunds);
  host.send({ type: 'place', betId: 'straight:0', values: [1000, 1000, 1000] });
  assert.equal(host.last()?.type, 'error');
});

test('ending practice during payout discards the plan and ignores late acknowledgements', () => {
  const { host, connect, state, room, showResult } = game();
  const guest = connect();
  host.send({ type: 'updateSettings', settings: { mode: 'practice', values: {} } });
  host.send({ type: 'startGame' });
  host.send({ type: 'place', betId: 'straight:0', values: [1000] });
  host.send({ type: 'confirmBet' });
  guest.send({ type: 'confirmBet' });
  const roundId = showResult();
  assert.ok(state.settlement?.winning.length);
  host.receive({ type: 'endPractice' });
  guest.receive({ type: 'settlementDone', roundId });
  room.expireSettlement(roundId);
  assert.equal(state.room?.phase, 'waiting');
  assert.equal(state.round.id, roundId + 1);
  assert.equal(state.practice, undefined);
  assert.equal(state.settlement, null);
  assert.deepEqual(state.ledger.bets, []);
  assert.equal(chipValue(host.snapshot().held), 0);
});
