import assert from 'node:assert/strict';
import test from 'node:test';
import { createRoom } from '../../server/core/room/room-service.ts';
import { createWaitingRoomState } from '../../server/core/room/room-state.ts';
import type { RoomMessage, RoomRequest } from '../../shared/protocol.ts';

test('ホストが入室を開始し、各参加者の準備完了後にゲーム状態へ遷移する', () => {
  const hostToken = crypto.randomUUID();
  const state = createWaitingRoomState(hostToken);
  const room = createRoom(state);
  room.bindRoundDriver({ after: () => () => {}, playRound() {} });
  function connect(token?: string) {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message));
    const send = (value: Omit<Extract<RoomRequest, { type: 'place' }>, 'roundId'> | Record<string, unknown>) =>
      connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
    send({ type: 'join', token });
    return { messages, send };
  }
  const host = connect(hostToken);
  const guest = connect();
  guest.send({ type: 'enterGame', gameId: 'roulette', transitionId: 1 });
  assert.equal(state.floor.phase, 'floor');
  host.send({ type: 'enterGame', gameId: 'splender-roulette', transitionId: 1 });
  assert.equal(state.floor.status, 'idle');
  host.send({ type: 'enterGame', gameId: 'roulette', transitionId: 1 });
  assert.deepEqual(state.floor.required.length, 2);
  assert.equal(state.room?.phase, 'waiting');
  host.send({ type: 'gameReady', transitionId: 1 });
  assert.equal(state.floor.phase, 'transitioning');
  guest.send({ type: 'gameReady', transitionId: 1 });
  assert.equal(state.floor.phase, 'game');
  assert.equal(state.floor.status, 'ready');
  assert.equal(state.room?.phase, 'waiting');
  host.send({ type: 'returnToFloor', transitionId: 1 });
  assert.equal(state.floor.phase, 'floor');
  assert.equal(state.floor.status, 'idle');
});
