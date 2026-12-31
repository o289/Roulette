import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { drawsOf, startTable, type Step } from "./helpers/grand-seven.ts";

type Owner = "red" | "blue" | "green";
const TO_SIX: GrandSevenFace[] = ["n02", "n03", "n04", "n05", "n06"];

/** 2人の卓で、行動順の最初の人の番。 */
function firstTurn(first: GrandSevenFace, after: readonly GrandSevenFace[] = []) {
  const table = startTable();
  const [me, other] = table.state().order as [Owner, Owner];
  table.stack([first, "n12", ...after]);
  table.turn(me);
  return { table, me, other };
}

/** 次の出来事は、前の出来事の演出が終わってから始まる。 */
function assertNoOverlap(steps: readonly Step[]) {
  steps.slice(1).forEach((step, index) => {
    const previous = steps[index]!;
    assert.ok(
      step.startedAt >= previous.startedAt + grandSevenEffectMs(previous.event),
      `${previous.event.type} の演出中に ${step.event.type} が始まった`,
    );
  });
}

test("行動順は毎ラウンドPLAYER 1から6の順になる", () => {
  const table = startTable({ humans: 6, settings: { rounds: 10 } });
  const rounds = new Set<number>();
  for (let count = 0; table.state().phase !== "finished"; count++) {
    assert.ok(count < 20_000);
    const { round, order } = table.state();
    assert.deepEqual(
      order,
      ["red", "blue", "green", "black", "gold", "purple"],
      `ラウンド${round}`,
    );
    rounds.add(round);
    table.run();
  }
  assert.equal(rounds.size, 10);
  const seats = ["red", "blue", "green", "black", "gold", "purple"];
  // 清算の結果と、最初の1枚の配布も、毎ラウンド同じ順になる。
  const settlements = table.steps.filter(({ event }) => event.type === "settlement");
  assert.equal(settlements.length, 10);
  for (const { event } of settlements)
    assert.deepEqual(
      event.results.map((entry: any) => entry.owner),
      seats,
    );
  const dealt = drawsOf(table.steps, (event) => event.source === "deal" && event.to !== "dealer");
  assert.deepEqual(
    dealt.map((event) => event.to),
    Array(10).fill(seats).flat(),
  );
});

test("空いた席は飛ばして、残りの人がPLAYER番号の順になる", () => {
  const table = startTable({ humans: 3, settings: { rounds: 5 } });
  table.finish();
  table.seats.get("blue")!.disconnect();
  table.ok("red", { type: "rematch" });
  const rounds = new Set<number>();
  for (let count = 0; table.state().phase !== "finished"; count++) {
    assert.ok(count < 20_000);
    const { round, order } = table.state();
    assert.deepEqual(order, ["red", "green"], `ラウンド${round}`);
    rounds.add(round);
    table.run();
  }
  assert.equal(rounds.size, 5);
});

test("行動順に1枚ずつ配り、ディーラーに表1枚と裏1枚を配ってから、最初の人の番になる", () => {
  const table = startTable({ humans: 3 });
  const order = table.state().order;
  table.stack(["n02", "n03", "n04"], ["n10", "n09"]);
  table.until((state) => state.phase === "turn");
  const draws = drawsOf(table.steps);
  assert.deepEqual(
    draws.map(({ to, source, card }) => [to, source, card.face]),
    [
      [order[0], "deal", "n02"],
      [order[1], "deal", "n03"],
      [order[2], "deal", "n04"],
      ["dealer", "deal", "n10"],
      ["dealer", "deal", null],
    ],
  );
  assert.equal(table.state().active, order[0]);
});

test("ディーラーは、特殊カードが出ても、数字・加算・×2が2枚になるまで引く", () => {
  for (const [cards, total] of [
    [["second", "n05", "freeze", "plus02"], 5],
    [["freeze", "times2", "second", "n05"], 0],
  ] as const) {
    const table = startTable();
    table.stack(["n02", "n03"], cards);
    table.until((state) => state.phase === "turn");
    const dealt = drawsOf(table.steps, (event) => event.to === "dealer");
    assert.equal(dealt.length, 4);
    const { dealer } = table.state();
    assert.ok(dealer.hole, "裏の札がある");
    assert.equal(dealer.total, total);
  }
});

test("配っている間は、追加BETもCASH OUTも断る", () => {
  const table = startTable();
  table.stack(["n02", "n03"]);
  let checked = 0;
  while (table.state().phase !== "turn") {
    for (const owner of ["red", "blue"] as const) {
      const { mine } = table.seats.get(owner)!.state();
      assert.equal(mine.canBet, false);
      assert.equal(mine.canCashOut, false);
      assert.equal(table.sendNow(owner, { type: "betChip", value: 1000 }), false);
      assert.equal(table.sendNow(owner, { type: "cashOut" }), false);
    }
    checked++;
    table.run();
  }
  assert.ok(checked >= 4);
  assert.ok(
    table.state().players.every((entry) => entry.status === "playing" && entry.bet === 500),
  );
});

test("自分の番は引くか確定を選び、確定・バースト・GRAND SEVENで次の人に移る", () => {
  const table = startTable({ humans: 3 });
  const [first, second, third] = table.state().order as [Owner, Owner, Owner];
  table.stack(["n12", "n06", "n00", "n11", "n06", "n01", "n02", "n03", "n04", "n05", "n07"]);
  table.turn(first);
  table.draw(first);
  assert.equal(table.turn(first).active, first);
  table.ok(first, { type: "cashOut" });
  table.turn(second);
  table.draw(second);
  assert.equal(table.player(second).status, "bust");
  table.turn(third);
  table.draw(third, 6);
  assert.equal(table.player(third).status, "grandSeven");
  table.nextEvent("settlement");
});

test("番でない人、数字カードがない確定、挑戦を終えた人の操作は断る", () => {
  const { table, me, other } = firstTurn("plus02", ["n05"]);
  assert.equal(table.command(other, { type: "draw" }), false);
  assert.equal(table.command(other, { type: "cashOut" }), false);
  assert.equal(table.seats.get(me)!.state().mine.canCashOut, false);
  assert.equal(table.command(me, { type: "cashOut" }), false);
  table.draw(me);
  table.turn(me);
  table.ok(me, { type: "cashOut" });
  table.turn(other);
  const before = table.state().players;
  for (const type of ["draw", "cashOut"] as const)
    assert.equal(table.command(me, { type }), false, type);
  assert.deepEqual(table.state().players, before);
});

test("持っている数字と同じ数字を引くとバーストし、ほかの人は続ける", () => {
  const { table, me, other } = firstTurn("n07", ["n07", "n02"]);
  table.draw(me);
  assert.equal(table.steps.at(-1)!.event.result, "bust");
  assert.equal(table.player(me).status, "bust");
  assert.equal(table.player(me).bustCard?.face, "n07");
  table.turn(other);
  assert.equal(table.player(other).status, "playing");
  table.draw(other);
  assert.equal(table.player(other).numbers.length, 2);
});

test("7種類目でGRAND SEVENになって番が終わり、同じラウンドで2人以上が達成できる", () => {
  const { table, me, other } = firstTurn("n00", [
    ...TO_SIX,
    "n07",
    ...(["n01", "n02", "n03", "n04", "n05", "n06"] as const),
  ]);
  table.draw(me, 6);
  assert.equal(table.player(me).status, "grandSeven");
  table.turn(other);
  table.draw(other, 6);
  assert.equal(table.player(other).status, "grandSeven");
  assert.equal(table.player(other).numbers.length, 7);
  const settled = table.nextEvent("settlement");
  assert.ok(settled.event.results.every((entry: any) => entry.result === "win"));
});

test("番の時間切れは未確定BETを消し、確定できれば確定する", () => {
  const { table, me } = firstTurn("n00", TO_SIX);
  table.draw(me, 5);
  table.turn(me);
  table.bet(me, 1_000);
  const { deadline } = table.state();
  table.nextEvent("cashOut");
  assert.equal(table.clock.now(), deadline);
  assert.equal(table.player(me).status, "cashedOut");
  assert.equal(table.player(me).bet, 500);
  assert.equal(table.player(me).balance, 4_500);
  assert.equal(table.seats.get(me)!.state().mine.pendingBet, 0);
});

test("時間切れで確定できない時(数字がない、追加BETの後)は、1枚引く", () => {
  const none = firstTurn("plus02", ["n05"]);
  none.table.run();
  assert.equal(none.table.player(none.me).numbers.length, 1);
  assert.equal(none.table.player(none.me).status, "playing");

  const added = firstTurn("n00", [...TO_SIX, "plus02", "plus04"]);
  added.table.draw(added.me, 5);
  added.table.turn(added.me);
  added.table.bet(added.me, 250);
  added.table.ok(added.me, { type: "draw" });
  added.table.turn(added.me);
  added.table.run();
  assert.equal(added.table.player(added.me).bonuses.length, 2);
  assert.equal(added.table.player(added.me).status, "playing");
});

test("制限時間は選ぶたびに、演出が終わった時刻から数える", () => {
  for (const turnSeconds of [15, 60] as const) {
    const table = startTable({ settings: { turnSeconds } });
    const [me] = table.state().order as [Owner];
    table.stack(["n00", "n12", "n02", "n03"]);
    table.until((state) => state.phase === "turn");
    const last = table.steps.at(-1)!;
    const first = table.state();
    assert.ok(first.readyAt >= last.startedAt + grandSevenEffectMs(last.event));
    assert.equal(first.deadline, first.readyAt + turnSeconds * 1_000);
    table.clock.advanceTo(first.readyAt + 5_000);
    table.ok(me, { type: "draw" });
    const step = table.steps.at(-1)!;
    const next = table.turn(me);
    assert.equal(next.readyAt, step.startedAt + grandSevenEffectMs(step.event));
    assert.equal(next.deadline, next.readyAt + turnSeconds * 1_000);
  }
});

test("演出中の操作は断り、画面の通知がなくても、演出の長さの後に次へ進む", () => {
  const { table, me } = firstTurn("n00", ["n02", "n03"]);
  table.ok(me, { type: "draw" });
  assert.equal(table.sendNow(me, { type: "draw" }), false);
  assert.equal(table.sendNow(me, { type: "cashOut" }), false);
  assert.equal(table.player(me).numbers.length, 2);
  assert.ok(table.state().readyAt > table.clock.now());
  table.clock.advanceTo(table.state().readyAt);
  assert.equal(table.sendNow(me, { type: "draw" }), true);
  // ここから先は、何も送らなくても最後まで進む。
  table.finish();
  assertNoOverlap(table.steps);
});

test("NPCの番と強制ドローは、前の演出が終わるまで始まらない", () => {
  const table = startTable({
    humans: 1,
    npcs: ["gambler", "aggressive", "cautious"],
    settings: { rounds: 5 },
  });
  table.stack(["three", "three", "three"]);
  table.finish();
  assert.ok(drawsOf(table.steps, (event) => event.source === "flipThree").length >= 3);
  assert.ok(
    drawsOf(table.steps, (event) => event.to !== "red" && event.to !== "dealer").length > 0,
  );
  assertNoOverlap(table.steps);
});

test("次のラウンドでは手札・BET・倍率・SECOND CHANCE・FREEZE・処理待ち・ディーラー・出現履歴が消え、所持と累計BETは残る", () => {
  const { table, me } = firstTurn("n00", ["second", "freeze", "plus02", "times2"]);
  table.draw(me, 4);
  table.turn(me);
  assert.equal(table.player(me).frozen, true);
  table.ok(me, { type: "cashOut" });
  const settled = table.nextEvent("settlement").state;
  // 清算では卓の札を消さない。次のラウンドの開始でリセットする。
  const kept = table.player(me, settled);
  assert.deepEqual([kept.numbers.length, kept.bonuses.length, kept.actions.length], [1, 1, 1]);
  assert.ok(kept.double && kept.secondChance);
  assert.ok(settled.dealer.numbers.length > 0);
  const next = table.nextEvent("roundStart").state;
  assert.equal(next.round, 2);
  for (const entry of next.players) {
    const before = table.player(entry.id as Owner, settled);
    assert.deepEqual(
      [entry.numbers, entry.bonuses, entry.actions, entry.double, entry.secondChance],
      [[], [], [], null, null],
    );
    assert.equal(entry.bustCard, null);
    assert.equal(entry.frozen, false);
    assert.equal(entry.pendingFlipThree, 0);
    assert.equal(entry.status, "playing");
    assert.equal(entry.multiplier, 0);
    assert.equal(entry.payout, 0);
    assert.equal(entry.result, null);
    assert.equal(entry.bet, entry.autoBet);
    assert.equal(entry.balance, before.balance - entry.autoBet);
    assert.equal(entry.totalBet, before.totalBet + entry.autoBet);
  }
  const { dealer } = next;
  assert.deepEqual([dealer.numbers, dealer.bonuses, dealer.hole, dealer.total], [[], [], null, 0]);
  assert.equal(next.discard, 0);
  assert.deepEqual(next.deck, { player: 91, dealer: 91 });
});

test("規定ラウンドの清算の後にゲームが終わり、それまでは次のラウンドに進む", () => {
  const table = startTable({ settings: { rounds: 5 } });
  const state = table.finish();
  const types = table.steps
    .map(({ event }) => event.type)
    .filter((type) => ["roundStart", "settlement", "finished"].includes(type));
  assert.deepEqual(types, [...Array(5).fill(["roundStart", "settlement"]).flat(), "finished"]);
  assert.equal(state.round, 5);
  assert.equal(state.settings.rounds, 5);
  assert.equal(state.finishedAt, table.steps.at(-1)!.startedAt);
});

test("勝者は所持が最も多い人で、同じなら累計BETが多い人、両方同じなら同順位になる", () => {
  const cases = [
    { balances: [9_000, 4_000, 3_000], totals: [500, 900, 900], ranks: [1, 2, 3] },
    { balances: [4_000, 4_000, 3_000], totals: [500, 900, 900], ranks: [2, 1, 3] },
    { balances: [4_000, 4_000, 3_000], totals: [900, 900, 500], ranks: [1, 1, 3] },
  ];
  const owners = ["red", "blue", "green"] as const;
  for (const { balances, totals, ranks } of cases) {
    const table = startTable({ humans: 3, settings: { rounds: 5 } });
    // 最終ラウンドの開始の状態を作り、全員がバーストして、所持を変えずに終える。
    table.match().round = 5;
    owners.forEach((owner, index) => {
      const entry = table.match().players.find((player: any) => player.id === owner);
      entry.balance = balances[index];
      entry.totalBet = totals[index];
    });
    table.playRound({
      red: { deal: "n07", draws: ["n07"], end: "none" },
      blue: { deal: "n08", draws: ["n08"], end: "none" },
      green: { deal: "n09", draws: ["n09"], end: "none" },
    });
    const finished = table.nextEvent("finished");
    assert.deepEqual(
      owners.map((owner) => table.player(owner, finished.state).rank),
      ranks,
    );
    assert.deepEqual(
      [...finished.event.winners].sort(),
      owners.filter((_, index) => ranks[index] === 1).sort(),
    );
  }
});

test("演出の長さは出来事ごとに決まり、BUSTはドロー込みの3.8秒になる", () => {
  const draw = (face: GrandSevenFace, result: string, source = "turn") =>
    grandSevenEffectMs({
      type: "draw",
      to: "red",
      source,
      result,
      card: { id: "1", face },
    } as never);
  assert.deepEqual(
    [
      draw("n07", "kept"),
      draw("n07", "bust"),
      draw("plus02", "kept"),
      draw("times2", "kept"),
      draw("freeze", "kept"),
      draw("n07", "secondChance"),
      draw("n07", "kept", "flipThree"),
    ],
    [1_700, 3_800, 2_700, 3_200, 2_100, 3_200, 1_500],
  );
  // 部屋の締切も、この長さの分だけ遅れる。
  const { table, me, other } = firstTurn("n07", ["n07"]);
  table.draw(me);
  const bust = table.steps.at(-1)!;
  table.turn(other);
  const state = table.state();
  assert.equal(state.readyAt, bust.startedAt + 3_800);
  assert.equal(state.deadline, state.readyAt + 30_000);
});
