// 配当の後の精算表。だれがいくら賭けて、いくら戻り、手持ちがいくらになったかを出す。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { RoomMessage, RoomRequest } from "../../shared/protocol.ts";
import type { SplenderPublicPlayer } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../shared/games/common/state/chip-model.ts";
import { planSettlement } from "../../shared/games/common/state/roulette-settlement.ts";
import { roulettePayoutRows, showsPayoutSummary } from "../../src/games/roulette/payout-rows.ts";
import { splenderPayoutRows } from "../../src/games/splender-roulette/payout-rows.ts";
import { withPayoutSummary } from "../../src/games/common/presentation/payout-summary/payout-summary-flow.ts";
import { presentPayout } from "../../src/games/splender-roulette/payout-report.ts";

const [first, second, third] = Object.keys(CHIP_OWNERS) as ChipOwner[];

const stake = (id: string, owner: ChipOwner, betId: string) => ({
  id,
  batchId: id,
  owner,
  betId,
  amount: 10,
});

/** 0 が当たり。first は当たりと外れに10ずつ、second は外れに10、third は賭けていない。 */
const rouletteRows = (self: ChipOwner) =>
  roulettePayoutRows({
    plan: planSettlement(
      [
        stake("1", first, "straight:0"),
        stake("2", first, "straight:11"),
        stake("3", second, "straight:11"),
      ],
      0,
    ),
    players: [first, second, third],
    self,
    holdings: { [first]: 1340, [second]: 990, [third]: 1000 },
    name: (owner) => owner,
  });

const amounts = (rows: ReturnType<typeof rouletteRows>) =>
  rows.map(({ owner, bet, back, change, holding }) => [owner, bet, back, change, holding]);

test("精算表: 当たりと外れの賭けから、BET・戻り・増減を人ごとに合計する", () => {
  assert.deepEqual(amounts(rouletteRows(first)).slice(0, 2), [
    [first, 20, 360, 340, 1340],
    [second, 10, 0, -10, 990],
  ]);
});

test("精算表: 自分の行を先頭にする", () => {
  assert.deepEqual(
    rouletteRows(second).map((row) => [row.owner, row.self]),
    [
      [second, true],
      [first, false],
      [third, false],
    ],
  );
});

test("精算表: 賭けていない人は「BETなし」にする", () => {
  assert.deepEqual(amounts(rouletteRows(first))[2], [third, null, null, null, 1000]);
});

const player = (id: ChipOwner, coin: number, ruby: number): SplenderPublicPlayer => ({
  id,
  name: id,
  connected: true,
  balance: {
    coin: purseFromTotal(coin),
    diamond: 0,
    sapphire: 0,
    emerald: 0,
    ruby,
    onyx: 0,
  } as SplenderPublicPlayer["balance"],
  owned: [],
  reserved: [],
  discountStage: 0,
  points: 0,
  totalBet: 0,
  ready: true,
});

test("精算表: SPLENDER のコインは、賭け金を含む戻りから増減を出す", () => {
  const rows = splenderPayoutRows({
    settlements: [
      { owner: first, asset: "coin", stake: 100, payout: 3600 },
      { owner: first, asset: "coin", stake: 100, payout: 0 },
    ],
    players: [player(first, 15_800, 0)],
    self: first,
  });
  assert.deepEqual(amounts(rows), [[first, 200, 3600, 3400, 15_800]]);
});

test("精算表: SPLENDER の宝石の賭けは、個数で表示する", () => {
  const rows = splenderPayoutRows({
    settlements: [{ owner: first, asset: "ruby", stake: 4, payout: 12 }],
    players: [player(first, 5000, 20)],
    self: first,
  });
  assert.equal(rows[0]?.asset, "ruby");
  assert.deepEqual(amounts(rows), [[first, 4, 12, 8, 20]]);
});

function join(room: ReturnType<typeof createRoom>) {
  const messages: RoomMessage[] = [];
  const connection = room.connect(
    (message) => messages.push(message),
    () => {},
  );
  const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
  send({ type: "join" } as RoomRequest);
  return {
    send,
    snapshot() {
      const message = messages.at(-1);
      assert.ok(message && (message.type === "state" || message.type === "joined"));
      return message.state;
    },
  };
}

test("精算表: 精算中の部屋の状態に、全員の配当後の手持ちが入る", () => {
  const room = createRoom();
  const a = join(room);
  const b = join(room);
  const total = (held: Record<string, number>) =>
    Object.entries(held).reduce((sum, [value, count]) => sum + Number(value) * count, 0);
  const openingA = total(a.snapshot().held);
  const openingB = total(b.snapshot().held);
  const owners = [a.snapshot().owner, b.snapshot().owner];
  a.send({ type: "place", roundId: 1, betId: "straight:0", values: [10] });
  b.send({ type: "place", roundId: 1, betId: "straight:11", values: [10] });
  assert.equal(a.snapshot().holdings, undefined);
  a.send({ type: "start", roundId: 1 });
  room.advance("spin");
  room.publishWheel(1, {
    elapsed: 1,
    spinning: false,
    finished: true,
    result: 0,
    ball: { x: 0.26, y: 0.05, z: 0 },
    ballRotation: { x: 0, y: 0, z: 0, w: 1 },
    ballSpeed: 0,
    rotorAngle: 0,
    rotorSpeed: 0,
    localRadius: 0.26,
    relativeSpeed: 0,
  });
  room.advance("result");
  assert.equal(room.beginSettlement(), true);
  assert.deepEqual(b.snapshot().holdings, {
    [owners[0]!]: openingA + 350,
    [owners[1]!]: openingB - 10,
  });
});

/** 配当の演出と精算表を、好きな時に終わらせられる画面。 */
function payoutScreen(hidden: boolean) {
  const log: string[] = [];
  let closeSummary = () => {};
  presentPayout({
    status: "ready",
    hidden: () => hidden,
    watchHidden: () => () => {},
    play: withPayoutSummary(
      async () => void log.push("chips"),
      () =>
        new Promise<void>((resolve) => {
          log.push("summary");
          closeSummary = resolve;
        }),
    ),
    cancel: () => {},
    report: () => log.push("report"),
  });
  return { log, closeSummary: () => closeSummary() };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("精算表: 表を見せ終わるまで、見終わりを知らせない", async () => {
  const screen = payoutScreen(false);
  await settle();
  assert.deepEqual(screen.log, ["chips", "summary"]);
  screen.closeSummary();
  await settle();
  assert.deepEqual(screen.log, ["chips", "summary", "report"]);
});

test("精算表: 裏のタブでは、表を待たずにすぐ知らせる", () => {
  assert.deepEqual(payoutScreen(true).log, ["report"]);
});

test("精算表: BLUFF とプラクティスでは、表を出さない", () => {
  assert.equal(showsPayoutSummary({ mode: "simple", practicing: false }), true);
  assert.equal(showsPayoutSummary({ mode: "bluff", practicing: false }), false);
  assert.equal(showsPayoutSummary({ mode: "simple", practicing: true }), false);
});
