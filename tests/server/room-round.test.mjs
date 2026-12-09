import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../server/core/room/room-service.ts';

function join(room, token) {
  let message;
  const connection = room.connect((next) => { message = next; });
  const send = (request) => connection.receive(JSON.stringify(request));
  send({ type: 'join', token });
  assert.equal(message.type, 'joined');
  return { send, disconnect: connection.disconnect, token: message.token, latest: () => message };
}

test('manual rounds lock wagers, settle once, and retain balances on reconnect', () => {
  let draws = 0;
  const room = createRoom(() => { draws++; return 0; });
  const a = join(room);
  const b = join(room);
  const openingA = a.latest().state.held;
  const openingB = b.latest().state.held;
  const place = { type: 'place', roundId: 1, betId: 'straight:0', values: [10] };
  a.send(place);
  b.send({ ...place, betId: 'straight:11' });

  assert.equal(room.advance('result'), null);
  assert.deepEqual(room.advance('close'), { id: 1, phase: 'closed' });
  assert.equal(b.latest().state.bets.length, 2);
  a.send({ type: 'undo', roundId: 1 });
  assert.equal(a.latest().code, 'rejected');
  b.send(place);
  assert.equal(b.latest().code, 'rejected');

  assert.deepEqual(room.advance('spin'), { id: 1, phase: 'spinning' });
  a.disconnect();
  assert.deepEqual(room.advance('result'), { id: 1, phase: 'result', number: 0 });
  assert.equal(room.advance('result'), null);
  assert.equal(draws, 1);
  const resumed = join(room, a.token);
  assert.deepEqual(resumed.latest().state.round, b.latest().state.round);
  assert.deepEqual(resumed.latest().state.bets, []);
  assert.deepEqual(resumed.latest().state.held, { ...openingA, 10: openingA[10] + 5, 100: openingA[100] + 3 });
  assert.deepEqual(b.latest().state.held, { ...openingB, 10: openingB[10] - 1 });

  assert.deepEqual(room.advance('next'), { id: 2, phase: 'open' });
  resumed.send(place);
  assert.equal(resumed.latest().code, 'rejected');
  resumed.send({ ...place, roundId: 2 });
  assert.equal(b.latest().state.bets.length, 1);
});
