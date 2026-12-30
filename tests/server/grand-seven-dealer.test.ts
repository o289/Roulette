import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { grandSevenEffectMs } from "../../shared/games/grand-seven/effect-timing.ts";
import { drawsOf, startTable, type Plan } from "./helpers/grand-seven.ts";

/** 全員が1枚目で確定した後の、ディーラーの番。清算まで進める。 */
function dealerRound(dealer: readonly GrandSevenFace[]) {
  const table = startTable();
  table.stack(["n02", "n03"], dealer);
  for (const owner of table.state().order as ("red" | "blue")[]) {
    table.turn(owner);
    table.ok(owner, { type: "cashOut" });
  }
  const reveal = table.nextEvent("dealerReveal");
  const settled = table.nextEvent("settlement");
  const after = table.steps.filter(
    ({ seq, event }) => seq > reveal.seq && seq < settled.seq && event.type === "draw",
  );
  return {
    table,
    reveal,
    settled,
    dealer: settled.state.dealer,
    drawn: after.map(({ event }) => event.card.face as GrandSevenFace),
    results: after.map(({ event }) => event.result as string),
  };
}

const bust: Plan = { deal: "n07", draws: ["n07"], end: "none" };
const toSeven: Plan = {
  deal: "n00",
  draws: ["n01", "n02", "n03", "n04", "n05", "n06"],
  end: "none",
};

test("裏のカードの中身は公開まで、状態にも出来事にも含まれず(識別子だけ)、合計にも入らない", () => {
  const table = startTable();
  table.stack(["n02", "n03"], ["n10", "plus08"]);
  const [first, second] = table.state().order as ("red" | "blue")[];
  for (const owner of [first!, second!]) {
    table.turn(owner);
    assert.equal(table.state().dealer.total, 10);
    assert.equal(table.state().dealer.hole?.face, null);
    assert.ok(table.state().dealer.hole?.id);
    table.ok(owner, { type: "cashOut" });
  }
  const reveal = table.nextEvent("dealerReveal");
  for (const seat of table.seats.values()) {
    const before = seat.replies.filter(
      (reply) => reply.type === "state" && (reply.state.step?.seq ?? 0) < reveal.seq,
    );
    assert.ok(before.length > 0);
    assert.equal(JSON.stringify(before).includes("plus08"), false);
  }
  assert.equal(reveal.event.card.face, "plus08");
  assert.equal(reveal.state.dealer.hole, null);
  assert.equal(reveal.state.dealer.total, 18);

  // 裏の札の待ち時間と結果から、種類が分からない(届いた内容だけで決まる)。
  for (const cards of [
    ["n10", "plus08"],
    ["n10", "times2"],
    ["n07", "n07"],
  ] as const) {
    const other = startTable();
    other.stack(["n02", "n03"], cards);
    other.until((state) => state.phase === "turn");
    const hidden = other.steps.find(
      ({ event }) => event.type === "draw" && event.card.face === null,
    )!;
    assert.equal(hidden.event.result, "kept", cards.join());
    assert.equal(
      hidden.state.readyAt,
      hidden.startedAt + grandSevenEffectMs(hidden.event),
      cards.join(),
    );
  }
});

test("全員がバーストかGRAND SEVENなら、裏を公開するだけで引かない", () => {
  for (const plans of [
    { red: bust, blue: { deal: "n08", draws: ["n08"], end: "none" } as Plan },
    { red: toSeven, blue: bust },
  ]) {
    const table = startTable();
    table.playRound(plans, ["n02", "n03", "n04"]);
    assert.equal(table.steps.filter(({ event }) => event.type === "dealerReveal").length, 1);
    assert.equal(drawsOf(table.steps, (event) => event.to === "dealer").length, 2);
    const { dealer, deck } = table.state();
    assert.equal(dealer.total, 5);
    assert.equal(deck.dealer, 89);
  }
});

test("数字が4種類になるまで引き、その後は合計30以上で止まる", () => {
  const low = dealerRound(["n12", "n11", "n02", "n03", "n04", "n05"]);
  assert.deepEqual(low.drawn, ["n02", "n03", "n04"]);
  assert.equal(low.dealer.total, 32);
  assert.equal(low.dealer.status, "stood");
  // 30を超えていても、4種類になるまでは引く。
  const high = dealerRound(["n12", "n11", "n10", "n02", "n05"]);
  assert.deepEqual(high.drawn, ["n10", "n02"]);
  assert.equal(high.dealer.total, 35);
  // ちょうど30で止まる。
  const exact = dealerRound(["n12", "n11", "n03", "n04", "n05"]);
  assert.deepEqual(exact.drawn, ["n03", "n04"]);
  assert.equal(exact.dealer.total, 30);
});

test("数字が6種類なら30以上でも引き、7種類で止まる", () => {
  const made = dealerRound(["n02", "n03", "n04", "n05", "n06", "n12", "n07", "n08"]);
  assert.deepEqual(made.drawn, ["n04", "n05", "n06", "n12", "n07"]);
  assert.equal(made.dealer.numbers.length, 7);
  assert.equal(made.dealer.status, "grandSeven");
});

test("合計は、数字と加算の合計に×2を掛けた値になる", () => {
  const made = dealerRound(["n10", "plus04", "times2", "n02", "n03", "n04", "n05"]);
  assert.deepEqual(made.drawn, ["times2", "n02", "n03", "n04"]);
  assert.equal(made.dealer.total, (10 + 2 + 3 + 4 + 4) * 2);
  assert.equal(made.dealer.double?.face, "times2");
});

test("重複でバーストし、SECOND CHANCEがあれば1回無効にする。最初の表と裏の重複は公開の時に判定する", () => {
  const plain = dealerRound(["n05", "n06", "n05", "n08"]);
  assert.deepEqual(plain.drawn, ["n05"]);
  assert.equal(plain.dealer.status, "bust");

  const saved = dealerRound(["second", "n05", "n06", "n05", "n10", "n11"]);
  assert.deepEqual(saved.drawn, ["n05", "n10", "n11"]);
  assert.equal(saved.results[0], "secondChance");
  assert.equal(saved.dealer.total, 32);
  assert.equal(saved.dealer.secondChance, null);

  const pair = dealerRound(["n07", "n07", "n08"]);
  assert.equal(pair.reveal.event.result, "bust");
  assert.equal(pair.dealer.status, "bust");
  assert.deepEqual(pair.drawn, []);
  for (const { seq, state } of pair.table.steps)
    if (seq < pair.reveal.seq) assert.notEqual(state.dealer.status, "bust");

  const rescued = dealerRound(["second", "n07", "n07", "n12", "n11", "n10"]);
  assert.equal(rescued.reveal.event.result, "secondChance");
  assert.ok(rescued.reveal.event.used);
  assert.notEqual(rescued.dealer.status, "bust");
  assert.deepEqual(rescued.drawn, ["n12", "n11", "n10"]);
});

test("ディーラーの番のFLIP THREEは止まる条件に関係なく3枚引き、バーストかGRAND SEVENで止め、中のFLIP THREEは後で処理する", () => {
  // 2枚目で条件(4種類、30以上)を満たしても、3枚目まで引く。
  const all = dealerRound(["n12", "n11", "three", "n10", "n09", "plus02", "plus04"]);
  assert.deepEqual(all.drawn, ["three", "n10", "n09", "plus02"]);
  assert.equal(all.dealer.total, 44);

  const busted = dealerRound(["n12", "n11", "three", "n12", "n02", "n03"]);
  assert.deepEqual(busted.drawn, ["three", "n12"]);
  assert.equal(busted.dealer.status, "bust");

  const seven = dealerRound(["n00", "n01", "n02", "n03", "n04", "three", "n05", "n06", "n07"]);
  assert.deepEqual(seven.drawn, ["n02", "n03", "n04", "three", "n05", "n06"]);
  assert.equal(seven.dealer.status, "grandSeven");

  const nested = dealerRound([
    ...(["n02", "n03", "three", "three", "plus02", "plus04", "n04", "n05", "n12"] as const),
    "n11",
  ]);
  assert.deepEqual(nested.drawn, ["three", "three", "plus02", "plus04", "n04", "n05", "n12"]);
  assert.equal(nested.dealer.total, 32);
});

test("ディーラーの番のFREEZEは効果がなく、2枚目のSECOND CHANCEは捨てる", () => {
  const frozen = dealerRound(["n12", "n11", "freeze", "n03", "n04"]);
  assert.deepEqual(frozen.drawn, ["freeze", "n03", "n04"]);
  assert.ok(frozen.settled.state.players.every((entry) => !entry.frozen));

  const twice = dealerRound(["second", "n12", "n11", "second", "n03", "n04"]);
  assert.deepEqual(twice.drawn, ["second", "n03", "n04"]);
  assert.equal(twice.results[0], "discarded");
  assert.ok(twice.dealer.secondChance);
});

test("GRAND SEVENの人は必ず受け取り、ディーラーのGRAND SEVENにはほかの全員が負ける", () => {
  const table = startTable({ humans: 3 });
  const settled = table.playRound(
    {
      red: toSeven,
      blue: { deal: "n12", draws: ["n11", "n10", "n09"] },
      green: { deal: "n08" },
    },
    ["n02", "n03", "n04", "n05", "n06", "n12", "n07"],
  );
  assert.equal(settled.state.dealer.status, "grandSeven");
  const result = Object.fromEntries(
    settled.event.results.map((entry: any) => [entry.owner, [entry.result, entry.received]]),
  );
  assert.deepEqual(result, { red: ["win", 500 * 42], blue: ["lose", 0], green: ["lose", 0] });
});

test("ディーラーのバーストか倍率が上なら受け取り、同じならBET全額(場が補った分を含む)が戻り、下とバーストした人は失う", () => {
  const plans: Record<string, Plan> = {
    red: { deal: "n12", draws: ["n11", "n07"] }, // 30
    blue: { deal: "n12", draws: ["n11", "n08"] }, // 31
    green: { deal: "n05" },
    black: { deal: "n06", draws: ["n06"], end: "none" },
  };
  const round = (dealer: GrandSevenFace[]) => {
    const table = startTable({ humans: 4 });
    const settled = table.playRound(plans, dealer);
    return Object.fromEntries(
      settled.event.results.map((entry: any) => [entry.owner, [entry.result, entry.received]]),
    );
  };
  assert.deepEqual(round(["n12", "n11", "n03", "n04"]), {
    red: ["push", 500],
    blue: ["win", 500 * 31],
    green: ["lose", 0],
    black: ["lose", 0],
  });
  // 清算の結果は、各席の状態にも出る。
  const shown = startTable({ humans: 4 });
  const { state } = shown.playRound(plans, ["n12", "n11", "n03", "n04"]);
  assert.deepEqual(
    (["red", "blue", "green"] as const).map((owner) => {
      const { result, received } = shown.player(owner, state);
      return [result, received];
    }),
    [
      ["push", 500],
      ["win", 500 * 31],
      ["lose", 0],
    ],
  );
  assert.deepEqual(round(["n05", "n06", "n05"]), {
    red: ["win", 500 * 30],
    blue: ["win", 500 * 31],
    green: ["win", 500 * 5],
    black: ["lose", 0],
  });

  // 所持0で参加した人の引き分けは、場が補った250がそのまま戻る。
  const table = startTable({ settings: { initialChips: 2_500 } });
  table.deal({ red: "n00", blue: "n12" }, ["n02", "n03", "n04", "n05", "n06", "n06"]);
  table.turn("red", true);
  table.draw("red", 5);
  table.turn("red");
  table.bet("red", 2_250);
  table.ok("red", { type: "draw" });
  table.nextEvent("roundStart");
  const second = table.nextEvent("roundStart").state;
  assert.equal(table.player("red", second).balance, 0);
  table.deal({ red: "n12", blue: "n00" }, ["n11", "n07"], ["n12", "n11", "n03", "n04"]);
  table.turn("red", true);
  table.draw("red", 2);
  table.turn("red");
  table.ok("red", { type: "cashOut" });
  const settled = table.nextEvent("settlement");
  assert.deepEqual(
    settled.event.results.find((entry: any) => entry.owner === "red"),
    { owner: "red", result: "push", received: 250 },
  );
  assert.equal(table.player("red", settled.state).balance, 250);
});
