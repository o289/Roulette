import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { createMatch } from "../../server/core/games/splender-roulette/state.ts";
import {
  createSplenderRoom,
  newSplenderRoom,
} from "../../server/core/games/splender-roulette/room.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  type SplenderPhase,
  type SplenderReply,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";

// フェーズA(Issue #60): SPLENDER ROULETTE の「再戦」を受け付ける条件を、今の動作のまま固定する。
// ROULETTE と同じ結果表示を導入するとき、サーバーの再戦の仕様は変えない。
const random = () => 0.42;
const clock = { now: Date.now, after: () => () => {}, every: () => () => {} };
const seats: SplenderSeat[] = [
  { id: "red", name: "ホスト", connected: true },
  { id: "blue", name: "参加者", connected: true },
];

/** 2人の人間が接続している部屋を、指定したフェーズの試合で作る。 */
function roomIn(phase: SplenderPhase) {
  const checkpoint = newSplenderRoom("host-token");
  checkpoint.members.push({ id: "blue", token: "guest-token", name: "参加者" });
  checkpoint.match = createMatch(
    "game-1",
    defaultSplenderSettings(),
    seats,
    Date.now(),
    random,
    splenderNpc,
  );
  checkpoint.match.phase = phase;
  const room = createSplenderRoom(checkpoint, clock, () => {}, random);
  const host: SplenderReply[] = [];
  const guest: SplenderReply[] = [];
  const hostConnection = room.connect((reply) => host.push(reply));
  const guestConnection = room.connect((reply) => guest.push(reply));
  const join = (token: string) => JSON.stringify({ type: "join", name: "参加者", token });
  hostConnection.receive(join("host-token"));
  guestConnection.receive(join("guest-token"));
  const latest = (list: SplenderReply[]) =>
    [...list].reverse().find((message) => message.type === "state")!.state;
  const rematchFrom = (connection: typeof hostConnection, list: SplenderReply[]) => {
    const state = latest(list);
    list.length = 0;
    connection.receive(
      JSON.stringify({
        type: "command",
        gameId: state.gameId,
        round: state.round,
        revision: state.revision,
        command: { type: "rematch" },
      }),
    );
  };
  return { room, host, guest, hostConnection, guestConnection, latest, rematchFrom };
}

test("再戦: ホストは、試合終了(finished)のときに新しい試合を始められる", () => {
  const t = roomIn("finished");
  t.rematchFrom(t.hostConnection, t.host);
  const next = t.latest(t.host);
  assert.notEqual(next.gameId, "game-1");
  assert.equal(next.phase, "betting");
  t.room.dispose();
});

test("再戦: ホストは、無効試合(invalid)のときにも新しい試合を始められる", () => {
  const t = roomIn("invalid");
  t.rematchFrom(t.hostConnection, t.host);
  assert.notEqual(t.latest(t.host).gameId, "game-1");
  t.room.dispose();
});

test("再戦: ゲストが送っても、試合終了後でも始まらず、拒否される", () => {
  const t = roomIn("finished");
  t.rematchFrom(t.guestConnection, t.guest);
  assert(t.guest.some((reply) => reply.type === "error"));
  assert.equal(t.latest(t.guest).gameId, "game-1");
  assert.equal(t.latest(t.guest).phase, "finished");
  t.room.dispose();
});

for (const phase of ["betting", "choosing", "payout"] as const) {
  test(`再戦: ホストが送っても、試合中(${phase})は始まらない`, () => {
    const t = roomIn(phase);
    t.rematchFrom(t.hostConnection, t.host);
    assert.equal(t.latest(t.host).gameId, "game-1");
    assert.equal(t.latest(t.host).phase, phase);
    t.room.dispose();
  });
}
