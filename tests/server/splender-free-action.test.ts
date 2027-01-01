// 仕様テスト(Issue #218)。SPLENDER ROULETTE の配当と、コインの当たりで行動代がタダになる条件を固定する。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  commandMatch,
  createMatch,
  expireMatch,
  finishSpin,
  type Match,
} from "../../server/core/games/splender-roulette/state.ts";
import {
  evaluateBets,
  returnMultiplier,
  type Bet,
} from "../../server/core/games/splender-roulette/betting.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  SPLENDER_GEMS,
  type SplenderAction,
  type SplenderAsset,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { boardBets, getBoardBet } from "../../shared/games/common/board/board-model.ts";
import { purseTotal } from "../../shared/games/common/chip-purse.ts";
import { makeDenominations } from "../../shared/games/common/state/roulette-settlement.ts";

const random = () => 0.42;
const seats: SplenderSeat[] = [
  { id: "red", name: "赤", connected: true },
  { id: "blue", name: "青", connected: true },
];
const outsideId = (label: string) =>
  boardBets("jewelry").find((bet) => bet.type === "outside" && bet.label === label)!.id;
const RED = outsideId("RED");
const BLACK = outsideId("BLACK");
const EVEN = outsideId("EVEN");
const RED_POCKET = 1;
const BLACK_POCKET = 2;
const RUBY_POCKET = 38;

type Placement = [betId: string, asset: SplenderAsset, amount: number];

function open() {
  const match = createMatch("free", defaultSplenderSettings(), seats, 1000, random, splenderNpc);
  // どの金額のBETも置けるように、各額面を多めに持たせる。
  for (const player of match.players) {
    player.balance.coin = { 2.5: 0, 5: 100, 10: 100, 25: 100, 100: 100, 500: 20, 1000: 20 };
    for (const gem of SPLENDER_GEMS) player.balance[gem] = 400;
    player.balance.wild = 400;
  }
  return match;
}

const now = (match: Match) => match.deadline! - 1;
const expire = (match: Match) => assert(expireMatch(match, match.deadline!, random, splenderNpc));
const coins = (match: Match) => purseTotal(match.players[0].balance.coin);

function act(match: Match, id: "red" | "blue", action: SplenderAction) {
  assert(commandMatch(match, id, { type: "action", action }, now(match), random));
}

/** 赤のBETを置いて出目を確定し、赤の手番まで進める。`blueBets` は青のBET。 */
function playToRedTurn(
  match: Match,
  redBets: Placement[],
  pocket: number,
  blueBets: Placement[] = [],
) {
  for (const [id, bets] of [
    ["red", redBets],
    ["blue", blueBets],
  ] as const) {
    for (const [betId, asset, amount] of bets)
      assert(
        commandMatch(
          match,
          id,
          {
            type: "place",
            betId,
            bet:
              asset === "coin"
                ? { asset, values: makeDenominations(amount) }
                : { asset, count: amount },
          },
          now(match),
          random,
        ),
      );
    assert(commandMatch(match, id, { type: "confirmBet" }, now(match), random));
  }
  if (match.phase === "locked") {
    expire(match);
    assert(finishSpin(match, pocket, now(match) + 10_000));
    expire(match);
    expire(match);
  }
  assert.equal(match.phase, "choosing");
  // 外れた赤は、BETしなかった青の後になる。青の手番は、宝石獲得で終わらせる。
  if (match.active === "blue") {
    act(match, "blue", { type: "takingGems", colors: ["ruby"] });
    expire(match);
  }
  assert.equal(match.active, "red");
}

/** 赤の行動で減ったコインの額。 */
function paid(match: Match, action: SplenderAction) {
  const before = coins(match);
  act(match, "red", action);
  return before - coins(match);
}

const take: SplenderAction = { type: "takingGems", colors: ["ruby"] };
const coinBet = (betId: string, amount: number): Bet => ({
  id: betId,
  owner: "red",
  betId,
  asset: "coin",
  amount,
  values: makeDenominations(amount),
});

test("SPLENDERの全宝石BETは利益5倍、宝石1点は利益35倍で戻る", () => {
  assert.equal(evaluateBets([coinBet("all-jewels", 100)], RUBY_POCKET).payout, 600);
  assert.equal(evaluateBets([coinBet("straight:38", 100)], RUBY_POCKET).payout, 3600);
});

test("万能宝石は、全宝石なら3倍、宝石1点なら18倍が戻る", () => {
  const multiplier = (betId: string) => returnMultiplier(getBoardBet(betId, "jewelry")!, "wild");
  assert.equal(multiplier("all-jewels"), 3);
  assert.equal(multiplier("straight:38"), 18);
});

test("コインの当たりが行動代以上なら、宝石獲得の費用が引かれない(黒に250で当たり、同額の250がタダ)", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 250]], BLACK_POCKET);
  assert.equal(paid(match, take), 0);
  assert.equal(match.players[0].balance.ruby, 420);
});

test("当たったマスが複数なら、置いたコインの合計が行動代以上でタダになる", () => {
  const match = open();
  playToRedTurn(
    match,
    [
      [BLACK, "coin", 150],
      [EVEN, "coin", 100],
    ],
    BLACK_POCKET,
  );
  assert.equal(paid(match, take), 0);
});

test("コインの賭けが外れたら、行動代がそのまま引かれる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 250]], RED_POCKET);
  assert.equal(paid(match, take), 250);
});

test("当たったマスの額が行動代より少なければ、行動代がそのまま引かれる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 245]], BLACK_POCKET);
  assert.equal(paid(match, take), 250);
});

test("外れたマスに置いた分は、タダになる上限に含めない", () => {
  const match = open();
  playToRedTurn(
    match,
    [
      [`straight:${BLACK_POCKET}`, "coin", 100],
      [RED, "coin", 200],
    ],
    BLACK_POCKET,
  );
  assert.equal(paid(match, take), 250);
});

test("赤と黒に同じ額を賭けて戻りが増えなければ、タダにならない", () => {
  const match = open();
  playToRedTurn(
    match,
    [
      [RED, "coin", 250],
      [BLACK, "coin", 250],
    ],
    RED_POCKET,
  );
  assert.equal(paid(match, take), 250);
});

test("宝石の賭けが当たっても、タダにならない", () => {
  for (const [betId, asset] of [
    [BLACK, "ruby"],
    [`straight:${BLACK_POCKET}`, "wild"],
  ] as const) {
    const match = open();
    playToRedTurn(match, [[betId, asset, 300]], BLACK_POCKET);
    assert.equal(paid(match, take), 250, asset);
  }
});

test("カードの購入は、当たった額が購入費以上ならタダになる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 500]], BLACK_POCKET);
  const card = match.market[0][0];
  assert.equal(paid(match, { type: "buying", cardId: card.id }), 0);
  assert.equal(match.players[0].owned[0]?.id, card.id);
});

test("カードの予約は、当たった額が予約費以上ならタダになる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 750]], BLACK_POCKET);
  assert.equal(paid(match, { type: "reserving", deck: 1 }), 0);
  assert.equal(match.players[0].reserved.length, 1);
});

test("割引の強化は、当たった額が強化費以上ならタダになる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 7500]], BLACK_POCKET);
  assert.equal(paid(match, { type: "upgrading" }), 0);
  assert.equal(match.players[0].discountStage, 1);
});

test("当たった額より高い行動は、値引きせず全額を払う", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 500]], BLACK_POCKET);
  assert.equal(paid(match, { type: "reserving", deck: 1 }), 750);
});

test("タダは、そのラウンドの手番だけで使える", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 250]], BLACK_POCKET);
  assert.equal(paid(match, take), 0);
  while (match.phase !== "betting") expire(match);
  // 次のラウンドは青だけが賭けて、赤は賭けない。
  playToRedTurn(match, [], BLACK_POCKET, [[`straight:${BLACK_POCKET}`, "coin", 100]]);
  assert.equal(paid(match, take), 250);
});

test("当たった額が行動代より大きくても、行動代はタダになる(黒に1000で当たり、250の宝石獲得)", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 1000]], BLACK_POCKET);
  assert.equal(paid(match, take), 0);
});

test("時間切れで代行された行動も、タダになる(黒に7500で当たり、コインが減らない)", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 7500]], BLACK_POCKET);
  const before = coins(match);
  expire(match);
  assert.ok(match.players[0].acted, "代行の行動が行われていない");
  assert.equal(coins(match), before);
});

test("カードの購入がタダになっても、宝石は払う", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 500]], BLACK_POCKET);
  const card = match.market[0][0];
  assert.equal(paid(match, { type: "buying", cardId: card.id }), 0);
  for (const gem of SPLENDER_GEMS)
    assert.equal(match.players[0].balance[gem], 400 - (card.gemCost[gem] ?? 0), gem);
});

test("市場のカードの予約も、当たった額が予約費以上ならタダになる", () => {
  const match = open();
  playToRedTurn(match, [[BLACK, "coin", 750]], BLACK_POCKET);
  const card = match.market[0][0];
  assert.equal(paid(match, { type: "reserving", cardId: card.id }), 0);
  assert.equal(match.players[0].reserved[0]?.card.id, card.id);
});
