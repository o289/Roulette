// 仕様テスト(Issue #53 フェーズA)。
// SPLENDER ROULETTE のコインを ROULETTE と同じ額面別の枚数で持つ仕様を固定する。
// 実装は Issue #55(フェーズC)で入れた。
import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import {
  commandMatch,
  createMatch,
  expireMatch,
  finishSpin,
  matchView,
} from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import { type SplenderSeat } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";

// 実装前はモジュールが存在しないため、型の解決を避けて動的に読み込む。
const PURSE_MODULE: string = "../../shared/games/common/chip-purse.ts";
const purseModule = () => import(PURSE_MODULE);
const DENOMINATIONS = [1000, 100, 10, 1] as const;
type Purse = Record<1 | 10 | 100 | 1000, number>;
const purse = (counts: Partial<Purse>): Purse => ({ 1: 0, 10: 0, 100: 0, 1000: 0, ...counts });
const total = (value: Purse) => DENOMINATIONS.reduce((sum, d) => sum + d * value[d], 0);

const random = () => 0.42;
const sit: SplenderSeat[] = [
  { id: "red", name: "赤", connected: true },
  { id: "blue", name: "青", connected: true },
];
const open = () => createMatch("game", defaultSplenderSettings(), sit, 1000, random, splenderNpc);
// 新しい残高の形は、フェーズCで型を定義するまで緩く扱う。
type LoosePlayer = { balance: Record<string, unknown>; rescueStreak: number };
const seatOf = (match: ReturnType<typeof open>, index: number) =>
  match.players[index] as unknown as LoosePlayer;
const mine = (match: ReturnType<typeof open>, id: "red" | "blue" = "red") =>
  matchView(match, id, "red", 1000).players.find((player) => player.id === id)!;
// 新しい通信の形(Issue #52 の確定仕様)。型はフェーズCで定義するため、ここでは緩く扱う。
const place = (betId: string, bet: unknown) => ({ type: "place", betId, bet }) as never;

test("初期コインは大きい額面から順に割り振られる", async () => {
  const { purseFromTotal } = await purseModule();
  assert.deepEqual(purseFromTotal(10000), purse({ 1000: 10 }));
  assert.deepEqual(purseFromTotal(5000), purse({ 1000: 5 }));
  assert.deepEqual(purseFromTotal(100000), purse({ 1000: 100 }));
  assert.deepEqual(purseFromTotal(1234), purse({ 1000: 1, 100: 2, 10: 3, 1: 4 }));
  assert.deepEqual(purseFromTotal(0), purse({}));
});

test("支払いは、ちょうど払えるなら額面の枚数どおりに払い、おつりは出ない", async () => {
  const { payFromPurse } = await purseModule();
  const result = payFromPurse(purse({ 100: 4, 10: 5 }), 450)!;
  assert.deepEqual(result.paid, purse({ 100: 4, 10: 5 }));
  assert.deepEqual(result.change, purse({}));
  assert.deepEqual(result.purse, purse({}));
});

test("支払いで、ちょうど払えないときは超過が最小になるよう払い、おつりを大きい額面から返す", async () => {
  const { payFromPurse } = await purseModule();
  // 450 を払うが 100 が5枚しかない場合は、500 を払い、10×5 が戻る。
  const result = payFromPurse(purse({ 100: 5 }), 450)!;
  assert.deepEqual(result.paid, purse({ 100: 5 }));
  assert.deepEqual(result.change, purse({ 10: 5 }));
  assert.deepEqual(result.purse, purse({ 10: 5 }));
  // 1000 しかない場合は 1000 を払い、おつりは大きい額面から順に返る。
  const big = payFromPurse(purse({ 1000: 2 }), 250)!;
  assert.deepEqual(big.paid, purse({ 1000: 1 }));
  assert.deepEqual(big.change, purse({ 100: 7, 10: 5 }));
  assert.deepEqual(big.purse, purse({ 1000: 1, 100: 7, 10: 5 }));
});

test("支払いは、同じ超過額なら、大きい額面から順に使い、枚数が最も少ない組み合わせを選ぶ", async () => {
  const { payFromPurse } = await purseModule();
  assert.deepEqual(
    payFromPurse(purse({ 1000: 1, 100: 10 }), 500)!.paid,
    purse({ 100: 5 }),
    "1000 を使うと超過するので、ちょうど払える 100×5 を選ぶ",
  );
  assert.deepEqual(
    payFromPurse(purse({ 100: 1, 10: 10 }), 100)!.paid,
    purse({ 100: 1 }),
    "ちょうど払える組み合わせのうち、枚数が最も少ない 100×1 を選ぶ",
  );
  assert.deepEqual(
    payFromPurse(purse({ 1000: 1, 100: 3 }), 1000)!.paid,
    purse({ 1000: 1 }),
    "大きい額面から順に使う",
  );
});

test("支払いは、合計が足りないとき、価格が0のときの扱いが決まっている", async () => {
  const { payFromPurse } = await purseModule();
  assert.equal(payFromPurse(purse({ 100: 4 }), 450), null);
  assert.equal(payFromPurse(purse({}), 1), null);
  const free = payFromPurse(purse({ 100: 2 }), 0)!;
  assert.deepEqual(free.paid, purse({}));
  assert.deepEqual(free.purse, purse({ 100: 2 }));
});

test("支払いは、あらゆる組み合わせで合計が保たれ、超過が最小になる", async () => {
  const { payFromPurse } = await purseModule();
  for (let c1000 = 0; c1000 <= 2; c1000++)
    for (let c100 = 0; c100 <= 4; c100++)
      for (let c10 = 0; c10 <= 4; c10++)
        for (let c1 = 0; c1 <= 3; c1++) {
          const held = purse({ 1000: c1000, 100: c100, 10: c10, 1: c1 });
          const sums = new Set<number>();
          for (let a = 0; a <= c1000; a++)
            for (let b = 0; b <= c100; b++)
              for (let c = 0; c <= c10; c++)
                for (let d = 0; d <= c1; d++) sums.add(a * 1000 + b * 100 + c * 10 + d);
          for (const price of [0, 1, 7, 50, 99, 250, 450, 1000, 1234, 2500]) {
            const result = payFromPurse(held, price);
            const best = [...sums].filter((sum) => sum >= price).sort((a, b) => a - b)[0];
            if (best === undefined) {
              assert.equal(result, null, JSON.stringify({ held, price }));
              continue;
            }
            assert(result, JSON.stringify({ held, price }));
            assert.equal(total(result.paid), best, "超過が最小");
            assert.equal(total(result.change), best - price);
            assert.equal(total(result.purse), total(held) - price, "合計が保たれる");
            for (const d of DENOMINATIONS)
              assert(result.purse[d] >= 0 && result.paid[d] <= held[d]);
          }
        }
});

test("SPLENDERの初期コインは額面の枚数で持ち、救済は初期コインの半額が同じ割り振りで加わる", () => {
  const game = open();
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 10 }));
  assert.equal(mine(game).balance.ruby, 0);
  // コインも宝石もない状態で、3ラウンド続けて行動できないと、初期コインの半額(5000)が付与される。
  seatOf(game, 0).balance.coin = purse({});
  seatOf(game, 0).rescueStreak = 2;
  let guard = 0;
  while (game.phase !== "betweenRounds" && guard++ < 60) {
    if (game.phase === "spinning") finishSpin(game, 1, 60_000);
    else expireMatch(game, game.deadline!, random, splenderNpc);
  }
  assert.equal(game.phase, "betweenRounds");
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 5 }));
});

test("コインのBETは額面を置いた分だけ保有から引かれ、戻すと元に戻る", () => {
  const game = open();
  assert(
    commandMatch(game, "red", place("straight:1", { asset: "coin", values: [1000] }), 1000, random),
  );
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 9 }));
  const view = matchView(game, "red", "red", 1000);
  assert.deepEqual(
    view.bets.map(({ asset, betId }) => [asset, betId]),
    [["coin", "straight:1"]],
  );
  assert(commandMatch(game, "red", { type: "undo" }, 1000, random));
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 10 }));
});

test("コインのBETは、保有していない額面と、空の列を拒否する", () => {
  const game = open();
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "coin", values: [100] }), 1000, random),
  );
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "coin", values: [] }), 1000, random),
  );
  assert(
    !commandMatch(
      game,
      "red",
      place("straight:1", { asset: "coin", values: Array(11).fill(1000) }),
      1000,
      random,
    ),
  );
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "coin", values: [5] }), 1000, random),
  );
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 10 }));
});

test("宝石のBETは個数で送り、保有を超える個数と0個以下を拒否する", () => {
  const game = open();
  seatOf(game, 0).balance.ruby = 5;
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "ruby", count: 6 }), 1000, random),
  );
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "ruby", count: 0 }), 1000, random),
  );
  assert(
    !commandMatch(game, "red", place("straight:1", { asset: "ruby", count: 1.5 }), 1000, random),
  );
  assert(commandMatch(game, "red", place("straight:1", { asset: "ruby", count: 3 }), 1000, random));
  assert.equal(mine(game).balance.ruby, 2);
});

test("1ラウンドで使える資産は1種類だけで、万能宝石は外側の賭けに使えない", () => {
  const game = open();
  seatOf(game, 0).balance.ruby = 5;
  seatOf(game, 0).balance.wild = 5;
  assert(
    commandMatch(game, "red", place("straight:1", { asset: "coin", values: [1000] }), 1000, random),
  );
  assert(
    !commandMatch(game, "red", place("straight:2", { asset: "ruby", count: 1 }), 1000, random),
  );
  assert(commandMatch(game, "red", { type: "undo" }, 1000, random));
  assert(
    !commandMatch(game, "red", place("outside:red", { asset: "wild", count: 1 }), 1000, random),
  );
  assert(commandMatch(game, "red", place("straight:2", { asset: "wild", count: 1 }), 1000, random));
});

test("コインは、外側の別のマスにも続けて置ける", () => {
  const game = open();
  const coin = { asset: "coin", values: [1000] } as const;
  assert(
    commandMatch(
      game,
      "red",
      place("outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36", coin),
      1000,
      random,
    ),
  );
  assert(
    commandMatch(
      game,
      "red",
      place("outside:2-4-6-8-10-11-13-15-17-20-22-24-26-28-29-31-33-35", coin),
      1000,
      random,
    ),
  );
  assert.equal(total(mine(game).balance.coin as unknown as Purse), 8000);
});

test("当たったBETは、賭けた額面と配当が額面の枚数で保有へ戻る", () => {
  const game = open();
  // straight:1 は元の賭け金を含めて 36 倍が戻る。1000 を賭けて 1 が出たとき。
  assert(
    commandMatch(game, "red", place("straight:1", { asset: "coin", values: [1000] }), 1000, random),
  );
  assert(commandMatch(game, "blue", { type: "confirmBet" }, 1000, random));
  assert(commandMatch(game, "red", { type: "confirmBet" }, 1000, random));
  for (let step = 0; step < 3 && game.phase !== "spinning"; step++)
    expireMatch(game, game.deadline!, random, splenderNpc);
  assert(finishSpin(game, 1, 50_000));
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  const coin = mine(game).balance.coin as unknown as Purse;
  assert.equal(total(coin), 9000 + 36000, "賭けた 1000 と配当 35000 が戻る");
  assert.deepEqual(coin, purse({ 1000: 45 }), "配当は大きい額面から順に分けられる");
});

test("カード購入などの支払いは、額面の枚数から払い、おつりが戻る", async () => {
  const actions = await import("../../server/core/games/splender-roulette/actions.ts");
  const applyAction = actions.applyAction as (...args: unknown[]) => unknown;
  // 宝石3色を獲得する(250 コイン)。100×3 しかない場合は 300 を払い、10×5 が戻る。
  const account = {
    balance: {
      coin: purse({ 100: 3 }),
      ruby: 0,
      sapphire: 0,
      emerald: 0,
      diamond: 0,
      onyx: 0,
      wild: 0,
    },
    owned: [],
    reserved: [],
    discountStage: 0,
  };
  const result = applyAction(
    account,
    [[], [], []],
    { type: "takingGems", colors: ["ruby"] },
    () => ({}),
  );
  assert(result);
  assert.deepEqual(account.balance.coin, purse({ 10: 5 }));
  assert.equal(account.balance.ruby, 10);
});

test("両替は、同じ価値になる額面どうしでだけでき、端数が出る交換は拒否される", () => {
  const game = open();
  const exchange = (from: number, to: number, count: number) =>
    ({ type: "exchange", from, to, count }) as never;
  assert(commandMatch(game, "red", exchange(1000, 100, 2), 1000, random));
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 8, 100: 20 }));
  assert(!commandMatch(game, "red", exchange(100, 1000, 15), 1000, random), "15 枚は端数が出る");
  assert(!commandMatch(game, "red", exchange(100, 1000, 21), 1000, random), "保有を超える");
  assert(commandMatch(game, "red", exchange(100, 1000, 10), 1000, random));
  assert.deepEqual(mine(game).balance.coin, purse({ 1000: 9, 100: 10 }));
});
