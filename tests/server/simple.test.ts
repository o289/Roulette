import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../server/core/room/room-service.ts';
import { createWaitingRoomState } from '../../server/core/room/room-state.ts';
import { rankPlayers } from '../../server/core/game-modes/simple/rules.ts';
import { SIMPLE } from '../../shared/game-modes/simple.ts';
import { selectGameMode, readGameSettings } from '../../shared/game-modes/settings.ts';
import { closeBetting } from '../../server/core/game-modes/deathmatch/rules.ts';
import { ELIMINATION_MS, FINAL_ROUND_MS, SHOWDOWN_MS, STANDINGS_MS } from '../../shared/round-timing.ts';
import type { RoomCommand, RoomMessage, RoomRequest } from '../../shared/protocol.ts';
import { createPlayerRound } from '../../src/game/state/player-chip-wallet.ts';
import { chooseSimplePlan } from '../../server/core/game-modes/simple/npc-strategy.ts';

const defaults = selectGameMode(undefined, SIMPLE);
const redBet = 'outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36';

function setup() {
  let time = 10;
  const token = crypto.randomUUID();
  const pending = new Map<() => void, number>();
  const state = createWaitingRoomState(token);
  const room = createRoom(state, undefined, { now: () => time, random: () => .1, npcRandom: () => .265 });
  room.bindRoundDriver({
    after(delay, run) {
      pending.set(run, time + delay);
      return () => pending.delete(run);
    },
    playRound() {},
  });
  function advance(ms: number) {
    const end = time + ms;
    for (;;) {
      const next = [...pending].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      time = next[1];
      pending.delete(next[0]);
      next[0]();
    }
    time = end;
  }
  function connect(session?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const request = (input: RoomRequest) => connection.receive(JSON.stringify(input));
    request({ type: 'join', token: session });
    return {
      request, last: () => messages.at(-1),
      send: (command: RoomCommand) => request({ ...command, roundId: state.round.id }),
    };
  }
  function settle(number: number) {
    const id = state.round.id;
    room.advance('spin');
    room.publishWheel(id, { elapsed: 25, finished: true, spinning: false, result: number,
      ball: { x: .26, y: .05, z: 0 }, ballRotation: { x: 0, y: 0, z: 0, w: 1 },
      ballSpeed: 0, rotorAngle: .2, rotorSpeed: 0, localRadius: .26, relativeSpeed: 0 });
    room.advance('result');
    room.beginSettlement();
    room.expireSettlement(id);
    return id;
  }
  const host = connect(token);
  host.send({ type: 'updateSettings', settings: { ...defaults, values: { ...defaults.values, rounds: 3, betDurationSeconds: 15 } } });
  return { host, connect, room, state, pending, advance, settle, time: () => time };
}

test('SIMPLE settings reuse the three supported wheels and start with ten rounds by default', () => {
  assert.equal(defaults.values.rounds, 10);
  for (const variant of ['european', 'american', 'jewelry'] as const) {
    assert.deepEqual(readGameSettings({ ...defaults, variant }), { ...defaults, variant });
  }
  assert.equal(readGameSettings({ ...defaults, values: { ...defaults.values, rounds: 4 } }), null);
});

test('SIMPLE updates rankings after settlement and grants a full countdown after FINAL ROUND', () => {
  const { host, connect, state, advance, settle, time } = setup();
  const guest = connect();
  host.send({ type: 'startGame' });
  const bet = () => {
    for (const player of [host, guest]) {
      player.send({ type: 'place', betId: redBet, values: [100, 100, 100] });
      player.send({ type: 'confirmBet' });
    }
    assert.equal(state.round.phase, 'closed');
  };
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5000);
  bet();
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5000);
  settle(1);
  assert.equal(state.deathmatch?.competition?.standings[0].assets, 5300);
  assert.equal(state.deathmatch?.competition?.presentation?.kind, 'standings');
  advance(STANDINGS_MS);
  bet();
  settle(1);
  advance(STANDINGS_MS);
  assert.equal(state.deathmatch?.competition?.presentation?.kind, 'finalRound');
  assert.equal(state.deathmatch?.endsAt, null);
  host.send({ type: 'place', betId: redBet, values: [100] });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  advance(FINAL_ROUND_MS);
  assert.equal(state.deathmatch?.endsAt, time() + 15000);
  assert.equal(state.deathmatch?.roundNumber, 3);
  assert.equal(state.deathmatch?.minimumBet, 250);
  bet();
  settle(1);
  advance(STANDINGS_MS);
  assert.equal((state.round as { phase: string }).phase, 'finished');
  assert.deepEqual(state.deathmatch?.result, { kind: 'draw', winners: ['red', 'blue'] });
  assert.equal(state.deathmatch?.competition?.settledRounds, 3);
  assert.ok(state.statistics?.maxPayout);
  assert.equal(state.deathmatch?.players.blue?.totalBet, 900);
});

test('a short bankroll wagers only the missing amount and stays alive while its balance is positive', () => {
  const { host, connect, state } = setup();
  connect();
  host.send({ type: 'startGame' });
  state.ledger = createPlayerRound((owner) => owner === 'red' ? { 1: 3, 10: 3, 100: 0, 1000: 0 } : state.ledger.wallets[owner].held);
  const prior = state.deathmatch!;
  const match = { ...prior, players: { ...prior.players, red: { ...prior.players.red!, assets: 33 } } };
  const closed = closeBetting(match, state.ledger, () => 0);
  assert.equal(closed?.match.players.red?.stake, 33);
  assert.equal(closed?.match.players.red?.autoBet, 33);
  const npc = chooseSimplePlan({ match, owner: 'red', bets: [], variant: 'jewelry', personality: 'strategic', now: 20 }, () => .3, 30, () => true);
  assert.equal(npc?.best.wagers.reduce((sum, { amount }) => sum + amount, 0), 33);
});

test('rematch keeps configured NPCs, rejects old exits and resets participants and results', () => {
  const { host, state, connect, advance, settle } = setup();
  const guest = connect();
  host.send({ type: 'addNpc' });
  host.send({ type: 'startGame' });
  const oldNpc = state.npcs?.green?.personality;
  state.deathmatch = { ...state.deathmatch!, players: { ...state.deathmatch!.players,
    red: { ...state.deathmatch!.players.red!, assets: 100 },
    blue: { ...state.deathmatch!.players.blue!, assets: 100 },
    green: { ...state.deathmatch!.players.green!, assets: 100 },
  } };
  state.ledger = createPlayerRound(() => ({ 1: 0, 10: 0, 100: 1, 1000: 0 }));
  host.send({ type: 'place', betId: 'straight:1', values: [100] });
  guest.send({ type: 'place', betId: 'straight:2', values: [100] });
  host.send({ type: 'confirmBet' });
  guest.send({ type: 'confirmBet' });
  advance(15000);
  const old = settle(1);
  advance(ELIMINATION_MS + SHOWDOWN_MS + STANDINGS_MS);
  assert.equal(state.round.phase, 'finished');
  guest.send({ type: 'rematch' });
  assert.deepEqual(guest.last(), { type: 'error', code: 'rejected' });
  guest.request({ type: 'leave', roundId: old });
  host.send({ type: 'rematch' });
  assert.equal((state.round as { phase: string }).phase, 'open');
  assert.equal(state.npcs?.green?.personality, oldNpc);
  assert.deepEqual(Object.keys(state.deathmatch!.players).sort(), ['green', 'red']);
  assert.equal(state.deathmatch?.roundNumber, 1);
  assert.equal(state.deathmatch?.result, null);
  assert.equal(state.deathmatch?.players.red?.assets, 5000);
  assert.equal(state.deathmatch?.players.green?.totalBet, 0);
  host.request({ type: 'leave', roundId: old });
  assert.deepEqual(host.last(), { type: 'error', code: 'rejected' });
  assert.equal(rankPlayers(state.deathmatch!).length, 2);
});
