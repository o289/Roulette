import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { startTable, type Table } from "./helpers/grand-seven.ts";

type Owner = "red" | "blue";
/** 1枚目 n00 に続けて引くと、数字6種類(合計20)になる。 */
const TO_SIX: GrandSevenFace[] = ["n02", "n03", "n04", "n05", "n06"];

/** 行動順の最初の人の番。1枚目は n00、相手は n12。 */
function firstTurn(after: readonly GrandSevenFace[] = TO_SIX, initialChips = 5_000 as const) {
  const table = startTable({ settings: { initialChips } });
  const [me, other] = table.state().order as [Owner, Owner];
  table.stack(["n00", "n12", ...after]);
  table.turn(me);
  return { table, me, other };
}

/** 数字6種類を持って、追加BETできる番。 */
function sixNumbers(...next: GrandSevenFace[]) {
  const made = firstTurn([...TO_SIX, ...next]);
  made.table.draw(made.me, TO_SIX.length);
  made.table.turn(made.me);
  return made;
}

/** ラウンド1で所持の全部を失わせる(所持2,500から、残す額を指定する)。 */
function losingAllBut(table: Table, rest: number) {
  table.deal({ red: "n00", blue: "n12" }, [...TO_SIX, "n06"]);
  table.turn("red", true);
  table.draw("red", TO_SIX.length);
  table.turn("red");
  table.bet("red", 2_250 - rest);
  table.ok("red", { type: "draw" });
  assert.equal(table.player("red").status, "bust");
  table.nextEvent("roundStart");
  return table.nextEvent("roundStart");
}

test("ラウンドの開始で、所持の10%(5単位に切り捨て)が自動BETされ、累計BETに足される", () => {
  const table = startTable();
  const { event, state } = table.nextEvent("roundStart");
  assert.deepEqual(
    [...event.bets].sort((a: any, b: any) => a.owner.localeCompare(b.owner)),
    [
      { owner: "blue", amount: 500 },
      { owner: "red", amount: 500 },
    ],
  );
  for (const entry of state.players) {
    assert.equal(entry.balance, 4_500);
    assert.equal(entry.bet, 500);
    assert.equal(entry.autoBet, 500);
    assert.equal(entry.totalBet, 500);
  }
  table.deal({ red: "n00", blue: "n12" }, [...TO_SIX, "n06"]);
  table.turn("red", true);
  table.draw("red", TO_SIX.length);
  table.turn("red");
  table.bet("red", 255);
  table.ok("red", { type: "draw" });
  const next = table.nextEvent("roundStart").state;
  // 4,500 - 255 = 4,245 の10%は 424.5。5単位に切り捨てる。
  assert.equal(table.player("red", next).autoBet, 420);
  assert.equal(table.player("red", next).balance, 4_245 - 420);
  assert.equal(table.player("red", next).totalBet, 500 + 255 + 420);
});

test("10%が250未満なら250をBETし、所持が250未満や0でも参加でき、不足分は後で回収しない", () => {
  for (const rest of [0, 100]) {
    const table = startTable({ settings: { initialChips: 2_500 } });
    const second = losingAllBut(table, rest).state;
    const me = table.player("red", second);
    assert.equal(me.autoBet, 250, `残り${rest}`);
    assert.equal(me.balance, 0, `残り${rest}`);
    assert.equal(me.totalBet, 250 + (2_250 - rest) + 250, `残り${rest}`);
    // 勝てば配当の全額を受け取る。場が補った分は引かれない。
    table.deal({ red: "n12", blue: "n00" }, [], ["n05", "n06", "n05"]);
    table.turn("red", true);
    table.ok("red", { type: "cashOut" });
    assert.equal(table.player("red", table.nextEvent("settlement").state).balance, 250 * 12);
  }
});

test("追加BETは、自分の番で数字が6種類(0も1種類)の時だけできる", () => {
  const { table, me, other } = firstTurn();
  table.draw(me, TO_SIX.length - 1);
  table.turn(me);
  assert.equal(table.player(me).numbers.length, 5);
  assert.equal(table.seats.get(me)!.state().mine.canBet, false);
  assert.equal(table.command(me, { type: "betChip", value: 1000 }), false);
  table.draw(me);
  table.turn(me);
  assert.equal(table.seats.get(me)!.state().mine.canBet, true);
  assert.equal(table.seats.get(other)!.state().mine.canBet, false);
  assert.equal(table.command(other, { type: "betChip", value: 1000 }), false);
  assert.equal(table.command(me, { type: "betChip", value: 1000 }), true);
});

test("SECOND CHANCEを持つ間、FREEZEの間、所持が250未満の時は、追加BETできない", () => {
  const assertCannot = (table: Table, owner: Owner) => {
    table.turn(owner);
    assert.equal(table.player(owner).numbers.length, 6);
    assert.equal(table.seats.get(owner)!.state().mine.canBet, false);
    assert.equal(table.command(owner, { type: "betChip", value: 100 }), false);
    assert.equal(table.seats.get(owner)!.state().mine.pendingBet, 0);
  };
  for (const special of ["second", "freeze"] as const) {
    const { table, me } = firstTurn([special, ...TO_SIX]);
    table.draw(me, TO_SIX.length + 1);
    assertCannot(table, me);
  }
  const table = startTable({ settings: { initialChips: 2_500 } });
  // 400 を残すと、次の自動BET(250)の後の所持は150になる。
  losingAllBut(table, 400);
  assert.equal(table.player("red").balance, 150);
  table.deal({ red: "n00", blue: "n12" }, TO_SIX);
  table.turn("red", true);
  table.draw("red", TO_SIX.length);
  assertCannot(table, "red");
});

test("追加BETは5・10・25・100・500・1,000で積め、所持を超えては積めない", () => {
  const { table, me } = sixNumbers();
  const mine = () => table.seats.get(me)!.state().mine;
  assert.equal(mine().maxBet, 4_500);
  // 同じ回の番号の betChip は、2回とも積まれる(回の番号は、引く・確定の区切り)。
  const seat = table.seats.get(me)!;
  const { gameId, decision, readyAt } = seat.state();
  table.clock.advanceTo(readyAt);
  const chip = { type: "betChip", value: 100 };
  seat.receive({ type: "command", gameId, decision, command: chip });
  seat.receive({ type: "command", gameId, decision, command: chip });
  assert.equal(mine().pendingBet, 200);
  table.ok(me, { type: "clearBet" });
  for (const value of [5, 10, 25, 100, 500, 1000] as const)
    table.ok(me, { type: "betChip", value });
  assert.equal(mine().pendingBet, 1_640);
  assert.equal(mine().maxBet, 4_500 - 1_640);
  table.bet(me, 4_500 - 1_640);
  assert.equal(mine().maxBet, 0);
  assert.equal(table.command(me, { type: "betChip", value: 5 }), false);
  assert.equal(mine().pendingBet, 4_500);
});

test("未確定の追加BETは1つ戻すことと全部消すことができ、所持と累計BETは変わらない", () => {
  const { table, me } = sixNumbers();
  const mine = () => table.seats.get(me)!.state().mine;
  const unchanged = () => {
    assert.equal(table.player(me).balance, 4_500);
    assert.equal(table.player(me).bet, 500);
    assert.equal(table.player(me).totalBet, 500);
  };
  const { deadline, readyAt } = table.state();
  table.clock.advanceTo(readyAt + 5_000);
  const sameDeadline = () => assert.equal(table.state().deadline, deadline);
  table.ok(me, { type: "betChip", value: 1000 });
  sameDeadline();
  table.ok(me, { type: "betChip", value: 100 });
  unchanged();
  table.ok(me, { type: "undoBet" });
  sameDeadline();
  assert.equal(mine().pendingBet, 1_000);
  table.ok(me, { type: "betChip", value: 10 });
  table.ok(me, { type: "clearBet" });
  sameDeadline();
  assert.equal(mine().pendingBet, 0);
  unchanged();
});

test("未確定が1〜249の間はDRAWできず、250以上か0ならできる", () => {
  const { table, me } = sixNumbers("plus02", "plus04");
  const mine = () => table.seats.get(me)!.state().mine;
  assert.equal(mine().canDraw, true);
  for (const amount of [5, 245]) {
    table.bet(me, amount - mine().pendingBet);
    assert.equal(mine().canDraw, false, String(amount));
    assert.equal(table.command(me, { type: "draw" }), false, String(amount));
    assert.equal(table.player(me).bonuses.length, 0);
  }
  table.bet(me, 5);
  assert.equal(mine().pendingBet, 250);
  assert.equal(mine().canDraw, true);
  table.ok(me, { type: "draw" });
  assert.equal(table.player(me).bet, 750);
  table.turn(me);
  table.ok(me, { type: "draw" });
  assert.equal(table.player(me).bonuses.length, 2);
});

test("未確定BETがある間はCASH OUTできず、全部消せばできる", () => {
  const { table, me } = sixNumbers();
  const mine = () => table.seats.get(me)!.state().mine;
  table.bet(me, 100);
  assert.equal(mine().canCashOut, false);
  assert.equal(table.command(me, { type: "cashOut" }), false);
  // 断られても、未確定BETは消えない。
  assert.equal(mine().pendingBet, 100);
  table.ok(me, { type: "clearBet" });
  assert.equal(mine().canCashOut, true);
  table.ok(me, { type: "cashOut" });
  assert.equal(table.player(me).status, "cashedOut");
});

test("DRAWで追加BETが確定して1枚引き、取り消せなくなる", () => {
  const { table, me } = sixNumbers("plus02");
  table.bet(me, 300);
  table.ok(me, { type: "draw" });
  const step = table.steps.at(-1)!;
  assert.equal(step.event.type, "draw");
  assert.equal(step.event.addBet, 300);
  assert.equal(step.event.card.face, "plus02");
  table.turn(me);
  table.command(me, { type: "undoBet" });
  table.command(me, { type: "clearBet" });
  assert.equal(table.player(me).bet, 800);
  assert.equal(table.player(me).balance, 4_200);
  assert.equal(table.player(me).totalBet, 800);
  assert.equal(table.seats.get(me)!.state().mine.pendingBet, 0);
});

test("同じDRAWを2回送っても、引き落としとドローは1回だけになる", () => {
  const { table, me } = sixNumbers("plus02", "plus04");
  table.bet(me, 300);
  const seat = table.seats.get(me)!;
  const { gameId, decision, readyAt, deck } = seat.state();
  table.clock.advanceTo(readyAt);
  const message = { type: "command", gameId, decision, command: { type: "draw" } };
  seat.receive(message);
  seat.receive(message);
  table.clock.advanceTo(seat.state().readyAt);
  seat.receive(message);
  assert.equal(table.player(me).bet, 800);
  assert.equal(table.player(me).balance, 4_200);
  assert.equal(table.player(me).bonuses.length, 1);
  assert.equal(seat.state().deck.player, deck.player - 1);
});

test("追加BETを確定した後は、特殊カードや無効にした重複があってもCASH OUTできない", () => {
  const { table, me } = sixNumbers("plus02", "second", "n06");
  const refused = () => {
    table.turn(me);
    assert.equal(table.seats.get(me)!.state().mine.canCashOut, false);
    assert.equal(table.command(me, { type: "cashOut" }), false);
  };
  table.bet(me, 250);
  table.ok(me, { type: "draw" });
  refused();
  table.ok(me, { type: "draw" });
  refused();
  table.ok(me, { type: "draw" });
  assert.equal(table.steps.at(-1)!.event.result, "secondChance");
  refused();
  assert.equal(table.player(me).status, "playing");
});

test("バーストすると確定BETだけを失い、累計BETは残る", () => {
  const { table, me } = sixNumbers("n06");
  table.bet(me, 300);
  table.ok(me, { type: "draw" });
  assert.equal(table.player(me).status, "bust");
  const settled = table.nextEvent("settlement");
  assert.deepEqual(
    settled.event.results.find((entry: any) => entry.owner === me),
    { owner: me, result: "lose", received: 0 },
  );
  assert.equal(table.player(me, settled.state).balance, 4_200);
  assert.equal(table.player(me, settled.state).totalBet, 800);
});
