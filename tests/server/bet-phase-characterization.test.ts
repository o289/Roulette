// 特性テスト(Issue #103 フェーズA)。
// ROULETTE と SPLENDER ROULETTE の「BETフェーズ」の、いまの動作を、そのまま固定する。
// 親Issue #102 で、BETの処理を共通のモジュールへ移すとき、動作が変わっていないことを確かめるために使う。
// 期待値は、実装を変えずに、いまの動作を見て決めた(仕様の変更ではない)。
// 既存のテストが固定している内容(宝石区分の排他、資産の固定、コインの額面、両替)は、ここでは繰り返さない。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import {
  commandMatch,
  createMatch,
  expireMatch,
  matchView,
} from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import { type SplenderSeat } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { BET_CLOSE_MS } from "../../shared/round-timing.ts";

// ---------- ROULETTE(台帳。`server/core/games/roulette/bets.ts` の `applyBetCommand`) ----------

const place = (betId: string, values: readonly (1 | 10 | 100 | 1000)[]) =>
  ({ type: "place", betId, values }) as const;

test("ROULETTE: 置くと、額面ごとの保有から引かれ、同じ組(batchId)で台帳に入る", () => {
  const start = createPlayerRound();
  const next = applyBetCommand(start, "red", place("straight:17", [100, 10, 10]));
  assert.notEqual(next, start);
  assert.equal(next.wallets.red.held[100], start.wallets.red.held[100] - 1);
  assert.equal(next.wallets.red.held[10], start.wallets.red.held[10] - 2);
  assert.equal(next.wallets.red.held[1], start.wallets.red.held[1]);
  assert.equal(next.bets.length, 3);
  assert.deepEqual(
    next.bets.map(({ owner, betId, amount }) => [owner, betId, amount]),
    [
      ["red", "straight:17", 100],
      ["red", "straight:17", 10],
      ["red", "straight:17", 10],
    ],
  );
  assert.equal(new Set(next.bets.map(({ batchId }) => batchId)).size, 1);
  assert.deepEqual(next.wallets.red.selected, []);
  // 他のプレイヤーの保有は変わらない。
  assert.deepEqual(next.wallets.blue.held, start.wallets.blue.held);
});

test("ROULETTE: 置けないBETは、台帳を変えずに、同じ台帳を返す", () => {
  const start = createPlayerRound();
  const tooMany = Array.from({ length: start.wallets.red.held[1000] + 1 }, () => 1000 as const);
  for (const command of [
    place("straight:99", [10]), // 存在しないBET先
    place("straight:17", []), // 空の列
    place("straight:17", tooMany), // 保有を超える枚数
    place("straight:17", [5 as never]), // 額面にない値
  ]) {
    assert.equal(applyBetCommand(start, "red", command), start);
  }
  // `unlimited`(練習モード)は、保有を超えても置ける。保有は変わらない。
  const unlimited = applyBetCommand(start, "red", place("straight:17", tooMany), true);
  assert.equal(unlimited.bets.length, tooMany.length);
  assert.deepEqual(unlimited.wallets.red.held, start.wallets.red.held);
});

test("ROULETTE: 取り消しは、そのプレイヤーの最後に置いた組を戻し、他人のBETは戻さない", () => {
  const start = createPlayerRound();
  let ledger = applyBetCommand(start, "red", place("straight:1", [100]));
  ledger = applyBetCommand(ledger, "blue", place("straight:2", [10]));
  ledger = applyBetCommand(ledger, "red", place("straight:3", [10, 10]));
  const undone = applyBetCommand(ledger, "red", { type: "undo" });
  assert.deepEqual(
    undone.bets.map(({ owner, betId }) => [owner, betId]),
    [
      ["red", "straight:1"],
      ["blue", "straight:2"],
    ],
  );
  assert.equal(undone.wallets.red.held[10], start.wallets.red.held[10]);
  assert.equal(undone.wallets.red.held[100], start.wallets.red.held[100] - 1);
  assert.deepEqual(undone.wallets.blue, ledger.wallets.blue);
  // 置いたBETがないプレイヤーの取り消しは、何も変えない。
  assert.equal(applyBetCommand(start, "red", { type: "undo" }), start);
});

// ---------- ROULETTE(部屋。段階と命令の受け付け) ----------

function join(room: ReturnType<typeof createRoom>) {
  const messages: RoomMessage[] = [];
  const connection = room.connect(
    (message) => messages.push(message),
    () => {},
  );
  const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
  send({ type: "join" });
  const latest = () => messages.at(-1)!;
  // 拒否の後でも、最後に届いた状態を返す(拒否は、状態を変えない)。
  const snapshot = () => {
    const message = [...messages]
      .reverse()
      .find((item) => item.type === "state" || item.type === "joined");
    assert.ok(message && (message.type === "state" || message.type === "joined"));
    return message.state;
  };
  const rejected = () => {
    const message = latest();
    assert.equal(message.type, "error");
    assert.equal(message.type === "error" && message.code, "rejected");
  };
  return { send, snapshot, rejected, count: () => messages.length };
}

test("ROULETTE: 部屋は、BET受付中だけ置く・取り消すを受け付け、通常のBETには確定(confirmBet)がない", () => {
  const room = createRoom();
  room.bindRoundDriver({ after: () => () => {}, playRound: () => {} });
  const player = join(room);
  const opening = player.snapshot().held;

  player.send({ type: "place", roundId: 1, betId: "straight:17", values: [100] });
  assert.equal(player.snapshot().bets.length, 1);
  assert.equal(player.snapshot().held[100], opening[100] - 1);

  // 通常の卓(デスマッチ・練習ではない)には、確定がない。受け付けられない。
  player.send({ type: "confirmBet", roundId: 1 });
  player.rejected();
  assert.equal(player.snapshot().round.phase, "open");

  // 取り消すと、保有が戻る。もう一度取り消しても、何もない。
  player.send({ type: "undo", roundId: 1 });
  assert.equal(player.snapshot().bets.length, 0);
  assert.deepEqual(player.snapshot().held, opening);
  player.send({ type: "undo", roundId: 1 });
  player.rejected();

  // 古いラウンドの番号の命令は、受け付けられない。
  player.send({ type: "place", roundId: 99, betId: "straight:17", values: [10] });
  assert.equal(player.snapshot().bets.length, 0);

  // 締め切り(start)の後は、置く・取り消すを受け付けない。
  player.send({ type: "place", roundId: 1, betId: "straight:17", values: [10] });
  player.send({ type: "start", roundId: 1 });
  assert.equal(player.snapshot().round.phase, "closed");
  player.send({ type: "place", roundId: 1, betId: "straight:18", values: [10] });
  player.rejected();
  player.send({ type: "undo", roundId: 1 });
  player.rejected();
  assert.equal(player.snapshot().bets.length, 1);
});

// ---------- SPLENDER ROULETTE(`server/core/games/splender-roulette/state.ts` の `commandMatch`) ----------

const random = () => 0.42;
const sit: SplenderSeat[] = [
  { id: "red", name: "赤", connected: true },
  { id: "blue", name: "青", connected: true },
];
const open = () => createMatch("game", defaultSplenderSettings(), sit, 1000, random, splenderNpc);
const placeCoin = (betId: string, values: (1 | 10 | 100 | 1000)[]) =>
  ({ type: "place", betId, bet: { asset: "coin", values } }) as const;
const player = (match: ReturnType<typeof open>, id: "red" | "blue") =>
  match.players.find((record) => record.id === id)!;

test("SPLENDER: 確定(confirmBet)は、本人だけを準備完了にし、全員が確定すると締め切って(locked)、BET_CLOSE_MS 後に回転へ進む", () => {
  const game = open();
  assert.equal(game.phase, "betting");
  assert.ok(game.deadline !== null && game.deadline > 1000);

  assert(commandMatch(game, "red", placeCoin("straight:1", [1000]), 1050, random));
  assert(commandMatch(game, "red", { type: "confirmBet" }, 1100, random));
  assert.equal(player(game, "red").ready, true);
  assert.equal(player(game, "blue").ready, false);
  assert.equal(game.phase, "betting");

  assert(commandMatch(game, "blue", { type: "confirmBet" }, 1200, random));
  assert.equal(game.phase, "locked");
  assert.equal(game.deadline, 1200 + BET_CLOSE_MS);
  assert(game.players.every(({ ready }) => ready));

  // 締め切りの時刻になると、回転(spinning)へ進む。回転中は、時間切れの遷移がない(deadline が null)。
  assert(expireMatch(game, 1200 + BET_CLOSE_MS, random, splenderNpc));
  assert.equal(game.phase, "spinning");
  assert.equal(game.deadline, null);
});

test("SPLENDER: 確定した人は、置く・取り消す・両替ができず、時間切れの後の命令も拒否される", () => {
  const game = open();
  assert(commandMatch(game, "red", placeCoin("straight:1", [1000]), 1100, random));
  assert(commandMatch(game, "red", { type: "confirmBet" }, 1150, random));
  const bets = player(game, "red").bets.length;
  assert(!commandMatch(game, "red", placeCoin("straight:2", [1000]), 1200, random));
  assert(!commandMatch(game, "red", { type: "undo" }, 1200, random));
  assert(
    !commandMatch(game, "red", { type: "exchange", from: 1000, to: 100, count: 1 }, 1200, random),
  );
  assert.equal(player(game, "red").bets.length, bets);
  // 確定していない人は、まだ置ける。
  assert(commandMatch(game, "blue", placeCoin("straight:2", [1000]), 1200, random));
  // 受付の期限(deadline)以降は、確定していない人の命令も拒否される。
  assert(!commandMatch(game, "blue", placeCoin("straight:3", [1000]), game.deadline!, random));
});

test("SPLENDER: 置いていない人の取り消しと、不正な形の置く命令は、拒否される(保有は変わらない)", () => {
  const game = open();
  const before = structuredClone(player(game, "red").balance);
  assert(!commandMatch(game, "red", { type: "undo" }, 1100, random));
  for (const bet of [
    { asset: "coin", values: [] },
    { asset: "coin", values: [5] },
    { asset: "ruby", count: 1 }, // 宝石を持っていない
    { asset: "ruby", count: 0 },
    { asset: "gold", count: 1 },
    null,
  ])
    assert(
      !commandMatch(
        game,
        "red",
        { type: "place", betId: "straight:1", bet } as never,
        1100,
        random,
      ),
    );
  assert(
    !commandMatch(
      game,
      "red",
      { type: "place", betId: "straight:99", bet: { asset: "coin", values: [10] } },
      1100,
      random,
    ),
  );
  assert.deepEqual(player(game, "red").balance, before);
  assert.equal(player(game, "red").bets.length, 0);
});

test("SPLENDER: 取り消しは、最後に置いたBETを、置いた順の逆に戻し、公開状態の自分のBETに反映される", () => {
  const game = open();
  const opening = structuredClone(player(game, "red").balance.coin);
  assert(commandMatch(game, "red", placeCoin("straight:1", [1000]), 1100, random));
  assert(commandMatch(game, "red", placeCoin("straight:2", [1000, 1000]), 1100, random));
  assert.deepEqual(
    matchView(game, "red", "red", 1100).bets.map(({ betId }) => betId),
    ["straight:1", "straight:2"],
  );
  assert(commandMatch(game, "red", { type: "undo" }, 1100, random));
  assert.deepEqual(
    matchView(game, "red", "red", 1100).bets.map(({ betId }) => betId),
    ["straight:1"],
  );
  assert(commandMatch(game, "red", { type: "undo" }, 1100, random));
  assert.deepEqual(player(game, "red").balance.coin, opening);
});
