import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { MAX_BALANCE } from "../../shared/games/grand-seven/rules.ts";
import { startTable } from "./helpers/grand-seven.ts";

/** 行動順の最初の人が、1枚目を受け取り、残りを順に引いた卓。所持5,000なので自動BETは500。 */
function handOf(first: GrandSevenFace, ...draws: GrandSevenFace[]) {
  const table = startTable();
  const [me, other] = table.state().order as ["red" | "blue", "red" | "blue"];
  table.stack([first, "n09", ...draws]);
  table.turn(me);
  table.draw(me, draws.length);
  return { table, me, other };
}

test("倍率は数字と加算の合計で、基礎倍率はなく、3と7なら10倍になる", () => {
  const { table, me } = handOf("n03", "n07");
  assert.equal(table.player(me).multiplier, 10);
  assert.equal(table.player(me).payout, 5_000);
  const added = handOf("n03", "n07", "plus04");
  assert.equal(added.table.player(added.me).multiplier, 14);
  assert.equal(added.table.player(added.me).payout, 7_000);
});

test("数字0だけで確定すると、配当は0になる", () => {
  const { table, me } = handOf("n00");
  table.turn(me);
  table.ok(me, { type: "cashOut" });
  const { event } = table.nextEvent("cashOut");
  assert.equal(event.multiplier, 0);
  assert.equal(event.payout, 0);
  assert.equal(table.player(me).status, "cashedOut");
  assert.equal(table.player(me).balance, 4_500);
});

test("×2は、後から得たカードの分も2倍にする", () => {
  const { table, me } = handOf("n03", "times2");
  assert.equal(table.player(me).multiplier, 6);
  table.stack(["n07"]);
  table.draw(me);
  assert.equal(table.player(me).multiplier, 20);
  table.stack(["plus04"]);
  table.draw(me);
  assert.equal(table.player(me).multiplier, 28);
});

test("確定BET100で64倍なら6,400、GRAND SEVENで12,800、×2も持つと25,600になる", () => {
  // 自動BETの下限が250なので、部屋では確定BET500で、同じ64倍・128倍・256倍を確かめる。
  const normal = handOf("n00", "plus10", "n12", "n11", "n10", "n09", "n08", "n04");
  // 7種類目の n04 で GRAND SEVEN になる。
  assert.equal(normal.table.player(normal.me).status, "grandSeven");
  assert.equal(normal.table.player(normal.me).multiplier, 128);
  assert.equal(normal.table.player(normal.me).payout, 64_000);

  const plain = handOf("n00", "plus10", "n12", "n11", "n10", "n09", "n08");
  // 6種類は 0+12+11+10+9+8+10 = 60倍。+4を足して64倍にする。
  plain.table.stack(["plus04"]);
  plain.table.draw(plain.me);
  assert.equal(plain.table.player(plain.me).multiplier, 64);
  assert.equal(plain.table.player(plain.me).payout, 32_000);

  const doubled = handOf("n00", "plus10", "times2", "n12", "n11", "n10", "n09", "n08", "n04");
  assert.equal(doubled.table.player(doubled.me).multiplier, 256);
  assert.equal(doubled.table.player(doubled.me).payout, 128_000);
});

test("追加BETの前と後に得た倍率は、すべての確定BETに掛かる", () => {
  const { table, me } = handOf("n00", "n02", "n03", "n04", "n05", "n06");
  assert.equal(table.player(me).multiplier, 20);
  table.turn(me);
  table.stack(["plus04", "n07"]);
  table.bet(me, 250);
  table.ok(me, { type: "draw" });
  assert.equal(table.player(me).payout, (500 + 250) * 24);
  table.turn(me);
  table.bet(me, 250);
  table.ok(me, { type: "draw" });
  assert.equal(table.player(me).status, "grandSeven");
  assert.equal(table.player(me).bet, 1_000);
  assert.equal(table.player(me).multiplier, (27 + 4) * 2);
  assert.equal(table.player(me).payout, 1_000 * 62);
});

test("配当を足した所持は999兆を超えず、超える分は切り捨てる", () => {
  const table = startTable({ settings: { initialChips: 20_000, rounds: 10 } });
  const draws: GrandSevenFace[] = ["plus10", "plus08", "plus06", "plus04", "plus02", "times2"];
  draws.push("n12", "n11", "n10", "n09", "n08", "n07");
  let capped = false;
  for (let round = 1; round <= 8 && !capped; round++) {
    table.until((state) => state.round === round && state.step?.event.type === "roundStart");
    table.deal({ red: "n00", blue: "n09" }, draws);
    table.turn("red", true);
    const before = table.player("red");
    table.draw("red", draws.length);
    // 数字57 + 加算30 = 87倍に、×2と GRAND SEVEN の2倍が掛かる。
    assert.equal(table.player("red").multiplier, 348);
    const settled = table.nextEvent("settlement").state;
    const expected = before.balance + before.bet * 348;
    assert.equal(table.player("red", settled).balance, Math.min(expected, MAX_BALANCE));
    capped = expected > MAX_BALANCE;
  }
  assert.equal(capped, true, "上限に届かなかった");
});
