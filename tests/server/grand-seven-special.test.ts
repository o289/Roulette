import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { DEALER_34, drawsOf, startTable, type Table } from "./helpers/grand-seven.ts";

type Owner = "red" | "blue";
const TO_SIX: GrandSevenFace[] = ["n02", "n03", "n04", "n05", "n06"];

/** 2人の卓で、行動順の最初の人の番。相手の1枚目は n12。 */
function firstTurn(first: GrandSevenFace, after: readonly GrandSevenFace[] = []) {
  const table = startTable();
  const [me, other] = table.state().order as [Owner, Owner];
  table.stack([first, "n12", ...after]);
  table.turn(me);
  return { table, me, other };
}

/** 数字6種類を持って、次に three を引く直前の番。 */
function sixThenThree(...forced: GrandSevenFace[]) {
  const made = firstTurn("n00", [...TO_SIX, "three", ...forced]);
  made.table.draw(made.me, 5);
  made.table.turn(made.me);
  return made;
}

const forcedDraws = (table: Table) => drawsOf(table.steps, (event) => event.source === "flipThree");
const types = (table: Table) => table.steps.map(({ event }) => event.type);
const betWindow = (table: Table) => table.until((state) => state.phase === "flipThreeBet");

test("SECOND CHANCEを持って重複を引くと自動で使い、BET・手札・倍率はそのままで、代わりは引かない", () => {
  const { table, me } = firstTurn("n07", ["second", "n07"]);
  table.draw(me);
  table.turn(me);
  const before = table.player(me);
  const held = before.secondChance!;
  const { deck } = table.state();
  table.ok(me, { type: "draw" });
  const { event } = table.steps.at(-1)!;
  assert.equal(event.result, "secondChance");
  assert.equal(event.used.id, held.id);
  table.turn(me);
  const after = table.player(me);
  assert.equal(after.secondChance, null);
  assert.deepEqual(after.numbers, before.numbers);
  assert.equal(after.multiplier, before.multiplier);
  assert.equal(after.bet, before.bet);
  assert.equal(after.status, "playing");
  assert.equal(table.state().deck.player, deck.player - 1);
});

test("SECOND CHANCEは1枚まで持て、2枚目は捨て、使った後はまた持てる", () => {
  const table = startTable({ humans: 3 });
  const [me] = table.state().order as [Owner];
  table.stack(["n07", "n12", "n11", "second", "second", "n07", "second"]);
  table.turn(me);
  table.draw(me);
  table.turn(me);
  const first = table.player(me).secondChance!;
  table.ok(me, { type: "draw" });
  assert.equal(table.steps.at(-1)!.event.result, "discarded");
  assert.equal(table.player(me).secondChance?.id, first.id);
  table.draw(me);
  assert.equal(table.player(me).secondChance, null);
  table.draw(me);
  assert.equal(table.steps.at(-1)!.event.result, "kept");
  assert.ok(table.player(me).secondChance);
});

test("自分で引いたFREEZEは自分だけに効き、引くことと確定はでき、次のラウンドで解ける", () => {
  const { table, me, other } = firstTurn("n00", ["freeze", "n02"]);
  table.draw(me);
  table.turn(me);
  assert.equal(table.player(me).frozen, true);
  assert.equal(table.player(other).frozen, false);
  assert.deepEqual(
    table.player(me).actions.map(({ face }) => face),
    ["freeze"],
  );
  table.draw(me);
  table.turn(me);
  assert.equal(table.player(me).numbers.length, 2);
  table.ok(me, { type: "cashOut" });
  table.nextEvent("roundStart");
  assert.equal(table.player(me, table.nextEvent("roundStart").state).frozen, false);
});

test("番で引いたFLIP THREEは自分が3枚引き、特殊カードも枚数に数える", () => {
  const { table, me } = firstTurn("n02", ["three", "plus02", "n03", "second", "n04"]);
  table.draw(me);
  const state = table.turn(me);
  const forced = forcedDraws(table);
  assert.deepEqual(
    forced.map(({ to, card }) => [to, card.face]),
    [
      [me, "plus02"],
      [me, "n03"],
      [me, "second"],
    ],
  );
  assert.equal(table.player(me, state).numbers.length, 2);
  assert.equal(table.steps.filter(({ state }) => state.phase === "flipThreeBet").length, 0);
});

test("条件を満たす人はFLIP THREEの前に15秒の追加BETができ、DRAWで確定して始まる", () => {
  const { table, me } = sixThenThree("plus02", "plus04", "plus06");
  table.ok(me, { type: "draw" });
  const state = betWindow(table);
  assert.equal(state.active, me);
  assert.equal(state.deadline, state.readyAt + 15_000);
  table.clock.advanceTo(state.readyAt);
  const mine = () => table.seats.get(me)!.state().mine;
  assert.equal(mine().canBet, true);
  assert.equal(forcedDraws(table).length, 0);
  // 受付中は確定できない。
  assert.equal(mine().canCashOut, false);
  assert.equal(table.command(me, { type: "cashOut" }), false);
  // 245 では始められない。
  table.bet(me, 245);
  assert.equal(mine().canDraw, false);
  assert.equal(table.command(me, { type: "draw" }), false);
  assert.equal(forcedDraws(table).length, 0);
  // 積む、戻す、消すのどれでも、締切は延びない。
  table.clock.advanceTo(state.readyAt + 5_000);
  for (const command of [
    { type: "betChip", value: 5 },
    { type: "undoBet" },
    { type: "clearBet" },
  ] as const) {
    table.ok(me, command);
    assert.equal(table.state().deadline, state.deadline, command.type);
  }
  table.bet(me, 300);
  table.ok(me, { type: "draw" });
  table.turn(me);
  const forced = forcedDraws(table);
  assert.equal(forced.length, 3);
  assert.equal(forced[0]!.addBet, 300);
  assert.equal(table.player(me).bet, 800);
  assert.equal(table.player(me).balance, 4_200);
});

test("受付の時間切れは未確定BETを消して始め、条件を満たさない時とFREEZE中は受付がない", () => {
  const timeout = sixThenThree("plus02", "plus04", "plus06");
  timeout.table.ok(timeout.me, { type: "draw" });
  const state = betWindow(timeout.table);
  timeout.table.clock.advanceTo(state.readyAt);
  timeout.table.bet(timeout.me, 1_000);
  timeout.table.turn(timeout.me);
  assert.equal(forcedDraws(timeout.table).length, 3);
  assert.equal(timeout.table.player(timeout.me).bet, 500);
  assert.equal(timeout.table.player(timeout.me).balance, 4_500);
  assert.equal(timeout.table.seats.get(timeout.me)!.state().mine.pendingBet, 0);

  const few = firstTurn("n02", ["three", "plus02", "plus04", "plus06"]);
  few.table.draw(few.me);
  few.table.turn(few.me);
  const frozen = firstTurn("n00", [...TO_SIX, "freeze", "three", "plus02", "plus04", "plus06"]);
  frozen.table.draw(frozen.me, 7);
  frozen.table.turn(frozen.me);
  for (const { table } of [few, frozen]) {
    assert.equal(forcedDraws(table).length, 3);
    assert.equal(table.steps.filter(({ state }) => state.phase === "flipThreeBet").length, 0);
  }
});

test("強制ドロー中は確定と追加BETを断り、操作なしで進む", () => {
  const { table, me } = firstTurn("n02", ["three", "n03", "n04", "n05"]);
  table.draw(me);
  table.until(() => forcedDraws(table).length === 1);
  while (forcedDraws(table).length < 3) {
    const { mine } = table.seats.get(me)!.state();
    assert.equal(mine.canCashOut, false);
    assert.equal(mine.canBet, false);
    assert.equal(table.sendNow(me, { type: "cashOut" }), false);
    assert.equal(table.sendNow(me, { type: "betChip", value: 1000 }), false);
    table.run();
  }
  table.turn(me);
  assert.equal(table.player(me).numbers.length, 4);
});

test("強制ドロー中のバーストとGRAND SEVENは残りをやめ、処理待ちのFLIP THREEも捨てる", () => {
  const bust = firstTurn("n06", ["three", "three", "n06", "n02"]);
  bust.table.draw(bust.me);
  bust.table.nextEvent("flipThreeEnd");
  const seven = sixThenThree("three", "n07", "n08");
  seven.table.ok(seven.me, { type: "draw" });
  betWindow(seven.table);
  seven.table.nextEvent("flipThreeEnd");
  for (const [{ table, me }, status] of [
    [bust, "bust"],
    [seven, "grandSeven"],
  ] as const) {
    assert.equal(table.steps.at(-1)!.event.aborted, true);
    assert.equal(table.player(me).status, status);
    assert.equal(table.player(me).pendingFlipThree, 0);
    table.finish();
    const first = table.steps.filter(({ state }) => state.round === 1);
    assert.equal(first.filter(({ event }) => event.type === "flipThreeStart").length, 1);
    assert.equal(drawsOf(first, (event) => event.source === "flipThree").length, 2);
  }
});

test("強制ドロー中に無効にした重複は1回に数え、残りを続ける", () => {
  const { table, me } = firstTurn("n06", ["second", "three", "n06", "plus02", "plus04", "plus06"]);
  table.draw(me, 2);
  table.turn(me);
  assert.deepEqual(
    forcedDraws(table).map(({ card, result }) => [card.face, result]),
    [
      ["n06", "secondChance"],
      ["plus02", "kept"],
      ["plus04", "kept"],
    ],
  );
  assert.equal(table.player(me).status, "playing");
});

test("強制ドロー中のFLIP THREEは、今の3枚の後に引いた順で処理し、追加BETの受付を改めて設ける", () => {
  const { table, me } = sixThenThree("three", "plus02", "plus04", "plus06", "plus08", "plus10");
  table.ok(me, { type: "draw" });
  betWindow(table);
  table.until(() => forcedDraws(table).length === 1);
  // pendingFlipThree は、処理待ちの FLIP THREE の数(残りのドロー数ではない)。
  assert.equal(table.player(me).pendingFlipThree, 1);
  const second = betWindow(table);
  assert.equal(forcedDraws(table).length, 3);
  assert.equal(second.deadline, second.readyAt + 15_000);
  table.turn(me);
  assert.deepEqual(
    forcedDraws(table).map(({ card }) => card.face),
    ["three", "plus02", "plus04", "plus06", "plus08", "plus10"],
  );
  assert.deepEqual(
    types(table).filter((type) => type.startsWith("flipThree")),
    ["flipThreeStart", "flipThreeEnd", "flipThreeStart", "flipThreeEnd"],
  );
});

test("配布で引いたプレイヤーのFLIP THREEは、全員に配った後、ディーラーに配る前に処理する", () => {
  const table = startTable();
  const order = table.state().order;
  table.stack(["three", "n02", "n03", "n04", "n05"], DEALER_34);
  table.until((state) => state.phase === "turn");
  assert.deepEqual(
    drawsOf(table.steps).map(({ to, source }) => `${to}:${source}`),
    [
      `${order[0]}:deal`,
      `${order[1]}:deal`,
      `${order[0]}:flipThree`,
      `${order[0]}:flipThree`,
      `${order[0]}:flipThree`,
      "dealer:deal",
      "dealer:deal",
    ],
  );
});

test("ディーラーが配布で引いたFREEZEは全員に効き、FLIP THREEは行動順に1人ずつ、連鎖まで終えて次の人に移る", () => {
  const table = startTable();
  const order = table.state().order;
  table.stack(
    ["n09", "n10", "plus02", "three", "plus04", "plus06", "plus08", "plus10", "n02", "n03", "n04"],
    ["freeze", "three", "n05", "n06"],
  );
  table.until((state) => state.phase === "turn");
  assert.ok(table.state().players.every((entry) => entry.frozen));
  // ディーラーの特殊カードは、引いたその場で効く(FREEZE の時点で全員に、three の直後に強制ドロー)。
  const freeze = table.steps.find(
    ({ event }) => event.type === "draw" && event.card.face === "freeze",
  )!;
  assert.ok(freeze.state.players.every((entry) => entry.frozen));
  assert.deepEqual(
    drawsOf(table.steps).map(({ to, source }) => `${to}:${source}`),
    [
      `${order[0]}:deal`,
      `${order[1]}:deal`,
      "dealer:deal",
      "dealer:deal",
      ...Array(6).fill(`${order[0]}:flipThree`),
      ...Array(3).fill(`${order[1]}:flipThree`),
      "dealer:deal",
      "dealer:deal",
    ],
  );
  assert.deepEqual(
    forcedDraws(table).map(({ to, card }) => `${to}:${card.face}`),
    [
      ...["plus02", "three", "plus04", "plus06", "plus08", "plus10"].map(
        (face) => `${order[0]}:${face}`,
      ),
      ...["n02", "n03", "n04"].map((face) => `${order[1]}:${face}`),
    ],
  );

  // 配布中の FLIP THREE で挑戦を終えた人は、ディーラーの three でも引かず、番も来ない。
  const ended = startTable();
  const [out, rest] = ended.state().order as [Owner, Owner];
  ended.stack(["three", "n02", "n07", "n07", "n03", "n04", "n05"], ["three", "n10", "n09"]);
  ended.until((state) => state.phase === "turn");
  assert.equal(ended.player(out).status, "bust");
  assert.deepEqual(
    forcedDraws(ended).map(({ to, card }) => `${to}:${card.face}`),
    [`${out}:n07`, `${out}:n07`, `${rest}:n03`, `${rest}:n04`, `${rest}:n05`],
  );
  assert.equal(ended.state().active, rest);
});

test("最初の配布中は、数字6種類の人にディーラーのFLIP THREEが効いても、追加BETの受付を開かない", () => {
  const table = startTable();
  const [me, other] = table.state().order as [Owner, Owner];
  // 配布の three を続けて、配布の中で数字6種類にする。その後、ディーラーが three を引く。
  table.stack(
    [
      ...(["three", "n12", "n01", "n02", "three", "n03", "n04", "three", "n05", "n06"] as const),
      ...(["plus02", "plus04", "plus06", "plus08", "n11", "n10", "n09"] as const),
    ],
    ["three", "n10", "n09"],
  );
  while (table.state().phase !== "turn") {
    assert.notEqual(table.state().phase, "flipThreeBet");
    for (const owner of [me, other])
      assert.equal(table.seats.get(owner)!.state().mine.canBet, false);
    table.run();
  }
  assert.equal(table.steps.filter(({ state }) => state.phase === "flipThreeBet").length, 0);
  assert.deepEqual(
    forcedDraws(table)
      .filter(({ to }) => to === me)
      .map(({ card }) => card.face),
    [
      "n01",
      "n02",
      "three",
      "n03",
      "n04",
      "three",
      "n05",
      "n06",
      "plus02",
      "plus04",
      "plus06",
      "plus08",
    ],
  );
  assert.equal(table.player(me).numbers.length, 6);
  assert.equal(table.player(me).bet, table.player(me).autoBet);
});

test("番の途中のFLIP THREEは、始まる前と次を待つ間もphaseがdrawingで、対象の席がactiveになる", () => {
  const { table, me } = firstTurn("n02", ["three", "three", "n03", "n04", "n05", "n06", "n07"]);
  const assertDrawing = (seat: string) => {
    const { phase, active } = table.state();
    assert.deepEqual([phase, active], ["drawing", seat]);
  };
  // 番で three を引いた直後(発動の表示の前)。
  table.draw(me);
  assertDrawing(me);
  // 1つ目が終わり、処理待ちの2つ目を始める前。
  table.nextEvent("flipThreeEnd");
  assertDrawing(me);

  // ディーラーの番で引いた FLIP THREE も同じ。
  const dealer = startTable();
  dealer.stack(["n02", "n03"], ["n12", "n11", "three", "n02", "n03", "n04"]);
  for (const owner of dealer.state().order as Owner[]) {
    dealer.turn(owner);
    dealer.ok(owner, { type: "cashOut" });
  }
  dealer.until(
    (state) => state.step?.event.type === "draw" && state.step.event.card.face === "three",
  );
  assert.deepEqual([dealer.state().phase, dealer.state().active], ["drawing", "dealer"]);
});
