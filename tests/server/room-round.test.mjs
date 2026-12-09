import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../server/core/room/room-service.ts';

function join(room, token, startRound) {
  let message;
  const connection = room.connect((next) => { message = next; }, startRound);
  const send = (request) => connection.receive(JSON.stringify(request));
  send({ type: 'join', token });
  assert.equal(message.type, 'joined');
  return { send, disconnect: connection.disconnect, token: message.token, latest: () => message };
}

test('manual rounds lock wagers, settle once, and retain balances on reconnect', () => {
  const room = createRoom();
  const starts = [];
  const startRound = (id) => starts.push(id);
  const a = join(room, undefined, startRound);
  const b = join(room, undefined, startRound);
  const openingA = a.latest().state.held;
  const openingB = b.latest().state.held;
  const place = { type: 'place', roundId: 1, betId: 'straight:0', values: [10] };
  a.send(place);
  b.send({ ...place, betId: 'straight:11' });

  assert.equal(room.advance('result'), null);
  a.send({ type: 'start', roundId: 1 });
  assert.equal(a.latest().accepted, 'start');
  assert.equal(b.latest().state.round.phase, 'closed');
  assert.equal(b.latest().state.bets.length, 2);
  b.send({ type: 'start', roundId: 1 });
  assert.equal(b.latest().code, 'rejected');
  assert.deepEqual(starts, [1]);
  a.send({ type: 'undo', roundId: 1 });
  assert.equal(a.latest().code, 'rejected');
  b.send(place);
  assert.equal(b.latest().code, 'rejected');

  assert.deepEqual(room.advance('spin'), { id: 1, phase: 'spinning' });
  assert.equal(room.advance('result'), null);
  const moving = { elapsed: 0.5, spinning: true, finished: false, result: null };
  room.publishWheel(0, moving);
  assert.equal(a.latest().type, 'state');
  room.publishWheel(1, moving);
  assert.deepEqual(a.latest(), b.latest());
  assert.equal(a.latest().type, 'wheel');
  const midSpin = join(room);
  assert.deepEqual(midSpin.latest().state.wheel, moving);
  midSpin.disconnect();
  a.disconnect();
  const settled = { ...moving, elapsed: 1, spinning: false, finished: true, result: 0 };
  room.publishWheel(1, settled);
  assert.deepEqual(room.advance('result'), { id: 1, phase: 'result', number: 0 });
  assert.equal(room.advance('result'), null);
  const resumed = join(room, a.token);
  assert.deepEqual(resumed.latest().state.round, b.latest().state.round);
  assert.deepEqual(resumed.latest().state.wheel, settled);
  assert.deepEqual(resumed.latest().state.bets, []);
  assert.deepEqual(resumed.latest().state.held, { ...openingA, 10: openingA[10] + 5, 100: openingA[100] + 3 });
  assert.deepEqual(b.latest().state.held, { ...openingB, 10: openingB[10] - 1 });

  assert.deepEqual(room.advance('next'), { id: 2, phase: 'open' });
  resumed.send(place);
  assert.equal(resumed.latest().code, 'rejected');
  resumed.send({ ...place, roundId: 2 });
  assert.equal(b.latest().state.bets.length, 1);
});

test('a timed-out spin can be retried without opening BET', () => {
  const room = createRoom();
  const player = join(room, undefined, () => {});
  player.send({ type: 'start', roundId: 1 });
  room.advance('spin');
  room.failSpin(1);
  assert.equal(player.latest().state.round.phase, 'retry');
  assert.equal(room.advance('result'), null);
  player.send({ type: 'start', roundId: 1 });
  assert.equal(room.advance('spin').phase, 'spinning');
});
