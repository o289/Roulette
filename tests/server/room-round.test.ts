import assert from 'node:assert/strict';
import test from 'node:test';
import type { RoomMessage, RoomRequest } from '../../shared/protocol.ts';
import type { WheelPhysicsState } from '../../src/game/wheel/wheel-physics.ts';
import { createRoomState, type RoomState } from '../../server/core/room/room-state.ts';
import { createRoom } from '../../server/core/room/room-service.ts';

const MOVING_WHEEL: WheelPhysicsState = {
  elapsed: 0.5, spinning: true, finished: false, result: null,
  ball: { x: 0.26, y: 0.05, z: 0 }, ballRotation: { x: 0, y: 0, z: 0, w: 1 },
  ballSpeed: 0.5, rotorAngle: 0.2, rotorSpeed: 0.3, localRadius: 0.26, relativeSpeed: 0.4,
};

function join(room: ReturnType<typeof createRoom>, token?: string, startRound?: (id: number) => void) {
  const messages: RoomMessage[] = [];
  const connection = room.connect((message) => messages.push(message), startRound);
  const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
  const latest = () => {
    const message = messages.at(-1);
    assert.ok(message);
    return message;
  };
  const snapshot = () => {
    const message = latest();
    assert.ok(message.type === 'state' || message.type === 'joined');
    return message.state;
  };
  const rejected = () => {
    const message = latest();
    assert.equal(message.type, 'error');
    assert.equal(message.code, 'rejected');
  };
  send({ type: 'join', token });
  const joined = latest();
  assert.equal(joined.type, 'joined');
  return { send, disconnect: connection.disconnect, token: joined.token, latest, snapshot, rejected };
}

test('server sends a shared settlement plan, waits for playback, and applies balances once', () => {
  const room = createRoom();
  const starts: number[] = [];
  const startRound = (id: number) => starts.push(id);
  const a = join(room, undefined, startRound);
  const b = join(room, undefined, startRound);
  const openingA = a.snapshot().held;
  const openingB = b.snapshot().held;
  const place = { type: 'place', roundId: 1, betId: 'straight:0', values: [10] } as const satisfies RoomRequest;
  a.send(place);
  b.send({ ...place, betId: 'straight:11' });

  assert.equal(room.advance('result'), null);
  a.send({ type: 'start', roundId: 1 });
  const accepted = a.latest();
  assert.equal(accepted.type, 'state');
  assert.equal(accepted.accepted, 'start');
  assert.equal(b.snapshot().round.phase, 'closed');
  assert.equal(b.snapshot().bets.length, 2);
  b.send({ type: 'start', roundId: 1 });
  b.rejected();
  assert.deepEqual(starts, [1]);
  a.send({ type: 'undo', roundId: 1 });
  a.rejected();
  b.send(place);
  b.rejected();

  assert.deepEqual(room.advance('spin'), { id: 1, phase: 'spinning' });
  assert.equal(room.advance('result'), null);
  const moving = MOVING_WHEEL;
  room.publishWheel(0, moving);
  assert.equal(a.latest().type, 'state');
  room.publishWheel(1, moving);
  assert.deepEqual(a.latest(), b.latest());
  assert.equal(a.latest().type, 'wheel');
  const midSpin = join(room);
  assert.deepEqual(midSpin.snapshot().wheel, moving);
  midSpin.disconnect();
  a.disconnect();
  const settled = { ...moving, elapsed: 1, spinning: false, finished: true, result: 0 };
  room.publishWheel(1, settled);
  assert.deepEqual(room.advance('result'), { id: 1, phase: 'result', number: 0 });
  assert.equal(room.advance('result'), null);
  const resumed = join(room, a.token);
  assert.deepEqual(resumed.snapshot().round, b.snapshot().round);
  assert.deepEqual(resumed.snapshot().wheel, settled);
  assert.equal(resumed.snapshot().bets.length, 2);
  assert.equal(resumed.snapshot().held[10], openingA[10] - 1);
  assert.equal(room.beginSettlement(), true);
  const plan = resumed.snapshot().settlement;
  assert.ok(plan);
  assert.deepEqual(b.snapshot().settlement, plan);
  assert.equal(plan.winning[0].bet.id, 'straight:0');
  assert.equal(plan.winning[0].players[0].amount, 350);
  assert.equal(plan.losing[0].bet.id, 'straight:11');
  resumed.send({ type: 'settlementDone', roundId: 1 });
  resumed.send({ type: 'settlementDone', roundId: 1 });
  b.send({ type: 'settlementDone', roundId: 2 });
  assert.equal(b.snapshot().round.phase, 'settling');
  b.send({ type: 'settlementDone', roundId: 1 });
  assert.deepEqual(resumed.snapshot().round, { id: 2, phase: 'open' });
  assert.deepEqual(resumed.snapshot().bets, []);
  assert.equal(resumed.snapshot().settlement, null);
  assert.deepEqual(resumed.snapshot().held, { ...openingA, 10: openingA[10] + 5, 100: openingA[100] + 3 });
  assert.deepEqual(b.snapshot().held, { ...openingB, 10: openingB[10] - 1 });

  room.expireSettlement(1);
  resumed.send(place);
  resumed.rejected();
  resumed.send({ ...place, roundId: 2 });
  assert.equal(b.snapshot().bets.length, 1);
});

test('a timed-out spin can be retried without opening BET', () => {
  const room = createRoom();
  const player = join(room, undefined, () => {});
  player.send({ type: 'start', roundId: 1 });
  room.advance('spin');
  room.failSpin(1);
  assert.equal(player.snapshot().round.phase, 'retry');
  assert.equal(room.advance('result'), null);
  player.send({ type: 'start', roundId: 1 });
  assert.equal(room.advance('spin')?.phase, 'spinning');
});

test('settlement timeout advances even without a playback acknowledgement', () => {
  const room = createRoom();
  const player = join(room, undefined, () => {});
  player.send({ type: 'place', roundId: 1, betId: 'straight:0', values: [10] });
  player.send({ type: 'start', roundId: 1 });
  room.advance('spin');
  room.publishWheel(1, { ...MOVING_WHEEL, spinning: false, finished: true, result: 0 });
  room.advance('result');
  assert.equal(room.beginSettlement(), true);
  room.expireSettlement(2);
  assert.equal(player.snapshot().round.phase, 'settling');
  room.expireSettlement(1);
  assert.deepEqual(player.snapshot().round, { id: 2, phase: 'open' });
  assert.equal(player.snapshot().held[100], 123);
});

test('a saved room restores the balance, wager and seat token', () => {
  let saved: RoomState | undefined;
  const original = createRoom(createRoomState(), (state) => { saved = structuredClone(state); });
  const player = join(original);
  player.send({ type: 'place', roundId: 1, betId: 'straight:11', values: [10] });
  assert.ok(saved);

  const restored = createRoom(saved);
  const resumed = join(restored, player.token);
  assert.equal(resumed.token, player.token);
  assert.deepEqual(resumed.snapshot(), player.snapshot());
});

test('a round with no bets waits for the table result marker and preserves the wallet', () => {
  const room = createRoom();
  const player = join(room, undefined, () => {});
  const opening = player.snapshot().held;
  player.send({ type: 'start', roundId: 1 });
  room.advance('spin');
  room.publishWheel(1, { ...MOVING_WHEEL, spinning: false, finished: true, result: 0 });
  room.advance('result');
  assert.equal(room.beginSettlement(), true);
  assert.deepEqual(player.snapshot().round, { id: 1, phase: 'settling', number: 0 });
  assert.deepEqual(player.snapshot().settlement, { winning: [], losing: [] });
  player.send({ type: 'settlementDone', roundId: 1 });
  assert.deepEqual(player.snapshot().round, { id: 2, phase: 'open' });
  assert.deepEqual(player.snapshot().held, opening);
});
