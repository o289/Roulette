import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { PHASE_ANNOUNCE_MS } from "../../shared/games/splender-roulette/splender-roulette.ts";
import {
  createMatch,
  commandMatch,
  expireMatch,
  finishSpin,
  invalidateMatch,
  matchView,
} from "../../server/core/games/splender-roulette/state.ts";
import {
  applyAction,
  discountedCost,
  eligibleNobles,
} from "../../server/core/games/splender-roulette/actions.ts";
import {
  assetAmount,
  canAddBet,
  emptyBalance,
  evaluateBets,
  returnMultiplier,
  type Bet,
} from "../../server/core/games/splender-roulette/betting.ts";
import { dealNobles, drawSplenderCard } from "../../server/core/games/splender-roulette/market.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  createSplenderRoom,
  newSplenderRoom,
  newSplenderRoomFromSeed,
} from "../../server/core/games/splender-roulette/room.ts";
import {
  purseFromTotal,
  purseTotal,
  type ChipPurse,
} from "../../shared/games/common/chip-purse.ts";
import { makeDenominations } from "../../shared/games/common/state/roulette-settlement.ts";
import { getBoardBet, boardBets } from "../../shared/games/common/board/board-model.ts";
import {
  SPLENDER_GEMS,
  type SplenderReply,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import type { CardFace, CardLevel } from "../../shared/games/splender-roulette/card-face.ts";

const random = () => 0.42;
const sit: SplenderSeat[] = [
  { id: "red", name: "赤", connected: true },
  { id: "blue", name: "青", connected: true },
];
const open = () => createMatch("game", defaultSplenderSettings(), sit, 1000, random, splenderNpc);
const card = (id: string, level: CardLevel = 1, points = 1): CardFace => ({
  id,
  level,
  points,
  discount: "ruby",
  gemCost: { ruby: 12, diamond: 3 },
  coinCost: level === 1 ? 500 : 1500,
});
const bet = (betId: string, asset: Bet["asset"], amount = 1): Bet => ({
  id: betId,
  owner: "red",
  betId,
  asset,
  amount,
  ...(asset === "coin" ? { values: makeDenominations(amount) } : {}),
});
const coinsOf = (player: { balance: { coin: ChipPurse } }) => purseTotal(player.balance.coin);
// 小さな額面のBETを置くため、初期コイン(合計は同じ)を細かい額面に両替した状態にする。
const smallChips = (): ChipPurse => ({ 2.5: 0, 5: 100, 10: 40, 25: 40, 100: 6, 500: 1, 1000: 7 });
const withSmallChips = (game: ReturnType<typeof open>) => {
  for (const player of game.players) player.balance.coin = smallChips();
};
const placeCommand = (betId: string, asset: Bet["asset"], amount: number) =>
  ({
    type: "place",
    betId,
    bet: asset === "coin" ? { asset, values: makeDenominations(amount) } : { asset, count: amount },
  }) as const;
const outside = boardBets("jewelry").find(
  (target) => target.type === "outside" && target.label === "RED",
)!;
const dozen = boardBets("jewelry").find((target) => target.type === "dozen")!;

function toActions(match: ReturnType<typeof open>, pocket = 1) {
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  // 誰もBETしていないラウンドは、回転と配当を飛ばす。
  if (match.players.every(({ bets }) => !bets.length)) {
    assert(["choosing", "betweenRounds"].includes(match.phase), match.phase);
    return;
  }
  if (match.phase === "locked") assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "spinning");
  assert(finishSpin(match, pocket, 40_000 + match.round * 100_000));
  assert(!finishSpin(match, pocket, 40_001 + match.round * 100_000));
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "payout");
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
}

test("SPLENDERの配当は、演出の終わりが届かなければ、60秒で次の手番へ進む", () => {
  const game = open();
  assert(commandMatch(game, "red", placeCommand("straight:1", "coin", 1000), 1100, random));
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  if (game.phase === "locked") assert(expireMatch(game, game.deadline!, random, splenderNpc));
  assert(finishSpin(game, 1, 40_000));
  const resultDeadline = game.deadline!;
  assert(expireMatch(game, resultDeadline, random, splenderNpc));
  assert.equal(game.phase, "payout");
  assert.equal(game.deadline! - resultDeadline, 60_000);
});

test("SPLENDERは専用の初期資産、全レベルの生成確率、15枚の市場、重複なしの貴族を持つ", () => {
  const game = open();
  assert.deepEqual(
    game.market.map((row) => row.length),
    [6, 5, 4],
  );
  assert.deepEqual(game.players[0].balance.coin, purseFromTotal(10000));
  assert(
    game.players.every(({ balance }) =>
      Object.values(balance)
        .slice(1)
        .every((amount) => amount === 0),
    ),
  );
  assert.equal(game.settings.target, 15);
  assert.equal(game.settings.actionSeconds, 90);
  const cases = [
    [1, 0.69, 0, 50],
    [1, 0.7, 1, 100],
    [2, 0, 1, 150],
    [2, 0.21, 2, 200],
    [2, 0.42, 3, 275],
    [2, 0.63, 4, 375],
    [2, 0.83, 5, 500],
    [3, 0.1, 6, 300],
    [3, 0.3, 7, 400],
    [3, 0.6, 8, 550],
    [3, 0.8, 9, 900],
    [3, 0.93, 10, 1500],
  ] as const;
  for (const [level, roll, points, total] of cases) {
    for (let colors = 1; colors <= 5; colors++) {
      const values = [roll, (colors - 0.5) / 5];
      const deal = drawSplenderCard("test", level, () => values.shift() ?? 0.42);
      assert.equal(deal.points, points);
      assert.equal(Object.keys(deal.gemCost).length, colors);
      assert.equal(
        Object.values(deal.gemCost).reduce((sum, count) => sum + count, 0),
        total,
      );
      assert(Object.values(deal.gemCost).every((amount) => amount > 0));
    }
  }
  for (let count = 2; count <= 6; count++) {
    const nobles = dealNobles("test", count, random);
    assert.equal(nobles.length, count + 1);
    const doubles = nobles.filter((item) => item.requirements.length === 2);
    assert(Math.abs(doubles.length * 2 - nobles.length) <= 1);
    assert.equal(
      new Set(
        nobles.map(
          ({ requirements }) =>
            requirements
              .map(({ kind }) => kind)
              .sort()
              .join(",") + requirements[0].cards,
        ),
      ).size,
      nobles.length,
    );
  }
});

test("BETは資産とJewelry領域を固定し、通常宝石と万能宝石の配当を同じ資産に返す", () => {
  const balance = { ...emptyBalance(50), ruby: 30, wild: 12 };
  const inside = bet("straight:1", "ruby", 5);
  // BETを置いた分は保有から引かれるので、`inside` を置いた後の保有で判定する。
  const placed = { ...balance, ruby: 25 };
  assert(canAddBet([], inside, balance));
  assert(canAddBet([inside], bet(outside.id, "ruby"), placed));
  assert(!canAddBet([inside], bet(outside.id, "coin", 5), placed));
  assert(!canAddBet([inside], bet("all-jewels", "ruby"), placed));
  assert(!canAddBet([bet(outside.id, "ruby")], bet(dozen.id, "ruby"), { ...balance, ruby: 29 }));
  assert(!canAddBet([], bet(dozen.id, "wild"), balance));
  assert(canAddBet([inside], bet(inside.betId, "ruby", 25), placed));
  assert(!canAddBet([inside], bet(inside.betId, "ruby", 26), placed));
  assert(canAddBet([], bet("all-jewels", "wild"), balance));
  const actual = evaluateBets([inside], 1);
  assert.deepEqual(actual, {
    asset: "ruby",
    amount: 5,
    payout: 180,
    converted: 125,
    priority: 1,
    coins: { 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0 },
  });
  assert.equal(returnMultiplier(getBoardBet("straight:38", "jewelry")!, "wild"), 18);
  assert.equal(evaluateBets([bet("straight:1", "wild", 12)], 1).payout, 216);
});

test("時間切れは配置済みBETのみ確定し、配当と累計を一度だけ処理する", () => {
  const game = open();
  withSmallChips(game);
  assert(commandMatch(game, "red", placeCommand("straight:1", "coin", 25), 1100, random));
  assert(commandMatch(game, "red", { type: "undo" }, 1100, random));
  assert(commandMatch(game, "red", placeCommand("straight:1", "coin", 10), 1100, random));
  assert(commandMatch(game, "blue", { type: "confirmBet" }, 1150, random));
  assert(!commandMatch(game, "blue", placeCommand(outside.id, "coin", 5), 1160, random));
  toActions(game);
  assert.equal(coinsOf(game.players[0]), 10350);
  assert.equal(game.players[0].totalBet, 10);
  assert.equal(coinsOf(game.players[1]), 10000);
  assert.equal(game.active, "red");
});

test("行動順は宝石的中、コイン的中、NO BET、コイン外れ、宝石外れの順", () => {
  const seats: SplenderSeat[] = [
    ...sit,
    { id: "green", connected: true, name: "緑" },
    { id: "black", connected: true, name: "黒" },
    { id: "purple", connected: true, name: "紫" },
  ];
  const game = createMatch("order", defaultSplenderSettings(), seats, 1000, random, splenderNpc);
  withSmallChips(game);
  game.players[0].balance.ruby = 10;
  game.players[4].balance.ruby = 10;
  for (const [id, pocket, asset] of [
    ["red", "straight:1", "ruby"],
    ["blue", "straight:1", "coin"],
    ["black", "straight:2", "coin"],
    ["purple", "straight:2", "ruby"],
  ] as const)
    assert(commandMatch(game, id, placeCommand(pocket, asset, 10), 1001, random));
  toActions(game);
  assert.deepEqual(game.order, ["red", "blue", "green", "black", "purple"]);
});

test("カード予約は先払い、3枚上限、非公開判定、同じレベルの補充を適用する", () => {
  const game = open();
  const player = game.players[0];
  const first = game.market[0][0];
  const next = (level: CardLevel) => card("next", level);
  assert(applyAction(player, game.market, { type: "reserving", cardId: first.id }, next));
  assert.equal(coinsOf(player), 9250);
  assert.equal(player.balance.wild, 1);
  assert.equal(game.market[0][0].id, "next");
  assert(applyAction(player, game.market, { type: "reserving", deck: 1 }, () => card("secret")));
  assert(applyAction(player, game.market, { type: "reserving", deck: 1 }, () => card("other")));
  assert(!applyAction(player, game.market, { type: "reserving", deck: 1 }, () => card("excess")));
  assert.match(JSON.stringify(matchView(game, "red", "red", 1200)), /secret/);
  const guest = JSON.parse(JSON.stringify(matchView(game, "blue", "red", 1200)));
  assert.deepEqual(guest.players[0].reserved[1], { level: 1, hidden: true });
  assert(!JSON.stringify(guest).includes("secret"));
  player.balance.coin = purseFromTotal(0);
  player.balance.ruby = 12;
  player.balance.diamond = 3;
  assert(applyAction(player, game.market, { type: "buying", cardId: "secret" }, next));
  assert.equal(coinsOf(player), 0);
  assert.equal(player.reserved.length, 2);
  assert.match(JSON.stringify(matchView(game, "blue", "red", 1200)), /secret/);
});

test("宝石2方式、割引5段階、万能宝石を優先する支払いを適用し過剰支払いは拒否する", () => {
  const game = open();
  const player = game.players[0];
  const draw = () => card("replacement");
  assert(applyAction(player, game.market, { type: "takingGems", colors: ["ruby"] }, draw));
  assert(
    applyAction(
      player,
      game.market,
      { type: "takingGems", colors: ["emerald", "onyx", "diamond"] },
      draw,
    ),
  );
  assert.equal(coinsOf(player), 9500);
  assert.equal(player.balance.ruby, 20);
  assert.equal(player.balance.diamond, 10);
  assert(
    !applyAction(
      player,
      game.market,
      { type: "takingGems", colors: ["emerald", "emerald", "diamond"] },
      draw,
    ),
  );
  player.balance.coin = purseFromTotal(80000);
  for (let stage = 0; stage < 4; stage++)
    assert(applyAction(player, game.market, { type: "upgrading" }, draw));
  assert.equal(coinsOf(player), 5000);
  assert(!applyAction(player, game.market, { type: "upgrading" }, draw));
  player.owned.push(card("owned"));
  player.balance.wild = 12;
  const target = card("target");
  game.market[0][0] = target;
  assert.equal(discountedCost(player, target).ruby, 7);
  assert(
    !applyAction(
      player,
      game.market,
      { type: "buying", cardId: "target", regularGems: { ruby: 8 } },
      draw,
    ),
  );
  assert(
    applyAction(
      player,
      game.market,
      { type: "buying", cardId: "target", regularGems: { ruby: 0, diamond: 0 } },
      draw,
    ),
  );
  assert.equal(player.balance.ruby, 20);
  assert.equal(player.balance.wild, 2);
});

test("貴族を複数から1人だけ選択し、獲得直後に勝利して追加ターンと救済を止める", () => {
  const game = open();
  toActions(game);
  const actor = game.players.find(({ id }) => id === game.active)!;
  actor.points = 12;
  actor.owned = SPLENDER_GEMS.flatMap((color) =>
    Array.from({ length: 5 }, (_, i) => ({ ...card(`${color}-${i}`), discount: color })),
  );
  assert.equal(eligibleNobles(actor, game.nobles).length, 3);
  assert(
    commandMatch(
      game,
      actor.id,
      { type: "action", action: { type: "takingGems", colors: ["diamond"] } },
      game.deadline! - 1,
      random,
    ),
  );
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  assert.equal(game.phase, "choosingNoble");
  const candidate = game.nobles[0]!;
  assert(
    !commandMatch(
      game,
      actor.id,
      { type: "noble", nobleId: "unknown" },
      game.deadline! - 1,
      random,
    ),
  );
  assert(
    commandMatch(
      game,
      actor.id,
      { type: "noble", nobleId: candidate.id },
      game.deadline! - 1,
      random,
    ),
  );
  assert.equal(game.nobles[0], null);
  assert.equal(actor.points, 15);
  assert.equal(game.finishedAt, undefined);
  const finishedNow = game.deadline!;
  assert(expireMatch(game, finishedNow, random, splenderNpc));
  assert.equal(game.phase, "finished");
  assert.equal(game.finishedAt, finishedNow);
  assert.equal(matchView(game, actor.id, actor.id, finishedNow + 1).finishedAt, finishedNow);
  assert.deepEqual(game.ranks?.[0], { id: actor.id, rank: 1 });
  assert(!invalidateMatch(game, Date.now()));
});

test("行動不能の救済は初回3ラウンド、次回4ラウンド、補充された資産は次ラウンドから使う", () => {
  const game = open();
  game.players[0].balance.coin = purseFromTotal(0);
  game.players[1].balance.coin = purseFromTotal(0);
  for (let i = 1; i <= 3; i++) {
    toActions(game);
    assert.equal(game.phase, "betweenRounds");
    if (i < 3) assert.equal(game.players[0].rescueStreak, i);
    assert(expireMatch(game, game.deadline!, random, splenderNpc));
  }
  const player = game.players[0];
  assert.deepEqual(player.balance.coin, purseFromTotal(5000));
  assert.deepEqual(player.rescues, [{ round: 3, coins: 5000 }]);
  for (const participant of game.players) participant.balance.coin = purseFromTotal(0);
  for (let i = 1; i <= 4; i++) {
    toActions(game);
    assert.equal(game.phase, "betweenRounds");
    if (i < 4) assert.equal(player.rescueStreak, i);
    assert(expireMatch(game, game.deadline!, random, splenderNpc));
  }
  assert.deepEqual(player.rescues, [
    { round: 3, coins: 5000 },
    { round: 7, coins: 5000 },
  ]);
});

test("別の接続で席を復元し、自主退出で無効試合になり、ホストは同じ設定で再戦できる", () => {
  const fakeClock = { now: Date.now, after: () => () => {}, every: () => () => {} };
  const room = createSplenderRoom(newSplenderRoom("host-token"), fakeClock, () => {}, random);
  const host: SplenderReply[] = [],
    guest: SplenderReply[] = [];
  const h = room.connect((reply) => host.push(reply));
  const g = room.connect((reply) => guest.push(reply));
  const join = (token: string | null) => JSON.stringify({ type: "join", name: "参加者", token });
  h.receive(join("host-token"));
  g.receive(join(null));
  const token = guest.find((message) => message.type === "joined")?.token;
  assert(token);
  const read = (list: SplenderReply[]) =>
    [...list].reverse().find((message) => message.type === "state")!.state;
  const send = (connection: typeof h, command: object, data: ReturnType<typeof read>) =>
    connection.receive(
      JSON.stringify({
        type: "command",
        gameId: data.gameId,
        round: data.round,
        revision: data.revision,
        command,
      }),
    );
  send(
    h,
    { type: "settings", settings: { ...defaultSplenderSettings(), npcPreferences: ["random"] } },
    read(host),
  );
  send(h, { type: "start" }, read(host));
  const firstGame = read(host);
  assert.equal(read(host).phase, "betting");
  send(
    g,
    { type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } },
    read(guest),
  );
  g.disconnect();
  assert.equal(read(host).players[1].connected, false);
  const recovered: SplenderReply[] = [];
  const next = room.connect((reply) => recovered.push(reply));
  next.receive(join(token));
  assert.equal(read(recovered).me, "blue");
  assert.equal(read(recovered).bets[0].amount, 1000);
  send(next, { type: "leave" }, read(recovered));
  assert.equal(read(host).phase, "invalid");
  assert.equal(read(host).ranks, null);
  send(h, { type: "rematch" }, read(host));
  const rematch = read(host);
  assert.notEqual(rematch.gameId, firstGame.gameId);
  assert.deepEqual(rematch.settings, firstGame.settings);
  assert.equal(
    rematch.players.find((player) => player.npc)?.npc,
    firstGame.players.find((player) => player.npc)?.npc,
  );
  assert(rematch.bets.every((value) => value.owner !== "red"));
  assert.deepEqual(rematch.players[0].balance.coin, purseFromTotal(10000));
  room.dispose();
});

test("共通ルーム統合では共通席tokenだけを認め、切断後も同じ席で再接続できる", () => {
  const fakeClock = { now: Date.now, after: () => () => {}, every: () => () => {} };
  const checkpoint = newSplenderRoomFromSeed({
    host: "red",
    members: [
      { id: "red", token: "common-host", name: "ホスト" },
      { id: "blue", token: "common-guest", name: "プレイヤー 2" },
    ],
    settings: { ...defaultSplenderSettings(), npcPreferences: ["random"] },
  });
  const room = createSplenderRoom(checkpoint, fakeClock, () => {}, random, true);
  const outsider: SplenderReply[] = [];
  room
    .connect((reply) => outsider.push(reply))
    .receive(JSON.stringify({ type: "join", name: "外部", token: null }));
  assert.deepEqual(outsider, [{ type: "error", code: "rejected" }]);
  assert.equal(checkpoint.members.length, 2);
  const host: SplenderReply[] = [];
  const hostConnection = room.connect((reply) => host.push(reply));
  hostConnection.receive(JSON.stringify({ type: "join", name: "偽ホスト", token: "common-host" }));
  const guest: SplenderReply[] = [];
  const first = room.connect((reply) => guest.push(reply));
  const currentState = (messages: SplenderReply[]) =>
    [...messages].reverse().find((reply) => reply.type === "state")?.state;
  const join = () => JSON.stringify({ type: "join", name: "偽名", token: "common-guest" });
  first.receive(join());
  const initial = currentState(guest);
  assert(initial);
  assert.equal(initial?.me, "blue");
  assert.equal(initial?.players.find((player) => player.id === "blue")?.name, "プレイヤー 2");
  first.receive(
    JSON.stringify({
      type: "command",
      gameId: initial!.gameId,
      round: initial!.round,
      revision: initial!.revision,
      command: { type: "start" },
    }),
  );
  assert(guest.some((reply) => reply.type === "error" && reply.code === "rejected"));
  assert.equal(currentState(guest)?.phase, "waiting");
  const hostWaiting = currentState(host)!;
  hostConnection.receive(
    JSON.stringify({
      type: "command",
      gameId: hostWaiting.gameId,
      round: hostWaiting.round,
      revision: hostWaiting.revision,
      command: { type: "start" },
    }),
  );
  const hostStarted = currentState(host);
  const guestStarted = currentState(guest);
  assert.equal(hostStarted?.phase, "betting");
  assert.equal(guestStarted?.phase, "betting");
  assert.equal(hostStarted?.gameId, guestStarted?.gameId);
  assert.equal(hostStarted?.players.length, 3);
  assert(hostStarted?.players.some((player) => player.npc));
  first.disconnect();
  const resumed: SplenderReply[] = [];
  room.connect((reply) => resumed.push(reply)).receive(join());
  assert.equal(resumed.find((reply) => reply.type === "state")?.state.me, "blue");
  assert.equal(checkpoint.members.length, 2);
  room.dispose();
});

test("すべてのNPC性格がBET制限を守り、目標を保持し、資産がないときはNO BETを選ぶ", () => {
  for (const personality of [
    "cautious",
    "balanced",
    "aggressive",
    "gambler",
    "strategic",
  ] as const) {
    const game = open();
    const player = game.players[0];
    player.npc = personality;
    player.balance.ruby = 230;
    player.balance.wild = 15;
    const decision = splenderNpc.bet(game, player, random);
    // NPC は金額を決める。コインは手持ちの額面で(おつり付きで)払えること、宝石は個数が足りること。
    if (decision) assert(decision.amount <= assetAmount(player.balance, decision.asset));
    assert(game.market.flat().some(({ id }) => id === player.goal));
    const action = splenderNpc.action(game, player, personality);
    assert(action);
    assert(
      applyAction(player, game.market, action, (level) => card("refill-" + personality, level)),
    );
    player.balance = emptyBalance();
    assert.equal(splenderNpc.bet(game, player, random), null);
  }
});

test("個人ターンの締切でバランス型が1回だけ代行し、貴族候補の時間切れは辞退しない", () => {
  const game = open();
  toActions(game);
  const actor = game.players.find(({ id }) => id === game.active)!;
  actor.owned = SPLENDER_GEMS.flatMap((color) =>
    Array.from({ length: 5 }, (_, i) => ({ ...card(`${color}-${i}`), discount: color })),
  );
  const lastAction = game.deadline!;
  assert(!expireMatch(game, lastAction - 1, random, splenderNpc));
  assert(expireMatch(game, lastAction, random, splenderNpc));
  assert(actor.acted);
  assert(!expireMatch(game, lastAction, random, splenderNpc));
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  assert.equal(game.phase, "choosingNoble");
  assert(expireMatch(game, game.deadline!, random, splenderNpc));
  assert.equal(game.phase, "takingNoble");
  assert.equal(game.nobles.filter(Boolean).length, 2);
  assert(actor.points >= 3);
});

test("NPC のコインのBETは、手持ちの額面から払い、置いた金額と保有の合計が保たれる", () => {
  let placed = 0;
  for (const personality of ["cautious", "balanced", "aggressive", "gambler"] as const) {
    const seats: SplenderSeat[] = [...sit.slice(0, 1), { ...sit[1], npc: personality }];
    const game = createMatch(
      "npc-bet",
      defaultSplenderSettings(),
      seats,
      1000,
      random,
      splenderNpc,
    );
    const npc = game.players[1];
    for (const bet of npc.bets) {
      placed++;
      const held = bet.asset === "coin" ? coinsOf(npc) : npc.balance[bet.asset];
      const initial = bet.asset === "coin" ? 10000 : 0;
      assert.equal(held + bet.amount, initial, "賭けた分だけ保有が減る");
      if (bet.asset === "coin")
        assert.deepEqual(bet.values, makeDenominations(bet.amount), "置くチップは大きい額面から順");
    }
  }
  assert(placed > 0, "少なくとも1人の NPC がBETを置く");
});

function toFirstTurn() {
  const match = open();
  toActions(match);
  assert.equal(match.phase, "choosing");
  return match;
}

test("SPLENDER: 配当の後の最初の手番は、案内の時間だけ締切が延びる", () => {
  const match = open();
  assert(commandMatch(match, "red", placeCommand("straight:1", "coin", 1000), 1100, random));
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  if (match.phase === "locked") assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert(finishSpin(match, 1, 40_000));
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  const paid = match.deadline!;
  assert(expireMatch(match, paid, random, splenderNpc));
  assert.equal(match.phase, "choosing");
  assert.equal(match.deadline! - paid, match.settings.actionSeconds * 1000 + PHASE_ANNOUNCE_MS);
});

test("SPLENDER: 2人目以降の手番の締切は、延びない", () => {
  const match = toFirstTurn();
  const first = match.active!;
  assert(
    commandMatch(
      match,
      first,
      { type: "action", action: { type: "takingGems", colors: ["ruby", "sapphire", "emerald"] } },
      match.deadline! - 1000,
      random,
    ),
  );
  const shown = match.deadline!;
  assert(expireMatch(match, shown, random, splenderNpc));
  assert.equal(match.phase, "choosing");
  assert.notEqual(match.active, first);
  assert.equal(match.deadline! - shown, match.settings.actionSeconds * 1000);
});
