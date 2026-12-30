import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { countFaces, drawsOf, expectedDeck, faceOf, startTable } from "./helpers/grand-seven.ts";

/** その人数で始めた直後の、2つの山札。 */
function decksFor(humans: number) {
  const table = startTable({ humans });
  const { player, dealer } = table.match().decks;
  return { table, player: [...player], dealer: [...dealer] };
}

const sizes = (humans: number) => {
  const { table, player, dealer } = decksFor(humans);
  assert.deepEqual(table.state().deck, { player: player.length, dealer: dealer.length });
  return { player, dealer };
};

test("2人と3人の山札は13を含まず、91枚と93枚になる", () => {
  for (const [humans, size] of [
    [2, 91],
    [3, 93],
  ] as const) {
    for (const deck of Object.values(sizes(humans))) {
      assert.equal(deck.length, size, `${humans}人`);
      assert.equal(countFaces(deck).n13, undefined, `${humans}人`);
    }
  }
});

test("4人・5人・6人の山札は13を13枚含み、107枚・109枚・110枚になる", () => {
  for (const [humans, size] of [
    [4, 107],
    [5, 109],
    [6, 110],
  ] as const) {
    for (const deck of Object.values(sizes(humans))) {
      assert.equal(deck.length, size, `${humans}人`);
      assert.equal(countFaces(deck).n13, 13, `${humans}人`);
    }
  }
});

test("数字カードは数字ごとの決まった枚数で、加算は各1枚、×2は1枚、FLIP THREEは3枚になる", () => {
  for (const humans of [2, 6]) {
    const expected = expectedDeck(humans);
    for (const deck of Object.values(sizes(humans))) {
      const counts = countFaces(deck);
      for (const face of Object.keys(expected).filter((key) => !["second", "freeze"].includes(key)))
        assert.equal(counts[face], expected[face], `${humans}人 ${face}`);
    }
  }
});

test("SECOND CHANCEは参加人数と同じ枚数、FREEZEは半分の切り上げになる", () => {
  for (const [humans, second, freeze] of [
    [2, 2, 1],
    [3, 3, 2],
    [4, 4, 2],
    [5, 5, 3],
    [6, 6, 3],
  ] as const) {
    for (const deck of Object.values(sizes(humans))) {
      const counts = countFaces(deck);
      assert.equal(counts.second, second, `${humans}人 SECOND CHANCE`);
      assert.equal(counts.freeze, freeze, `${humans}人 FREEZE`);
    }
  }
});

test("各ラウンドの始めに、プレイヤー用とディーラー用の山札を別々に作り直して混ぜ、前のカードを持ち越さない", () => {
  const { table, player, dealer } = decksFor(2);
  assert.notDeepEqual(player.map(faceOf), dealer.map(faceOf));
  table.nextEvent("roundStart");
  table.nextEvent("settlement");
  table.nextEvent("roundStart");
  const second = table.match().decks;
  for (const [deck, first] of [
    [second.player, player],
    [second.dealer, dealer],
  ] as const) {
    assert.deepEqual(countFaces(deck), expectedDeck(2));
    assert.notDeepEqual(deck.map(faceOf), first.map(faceOf));
  }
  assert.notDeepEqual(second.player.map(faceOf), second.dealer.map(faceOf));
  assert.deepEqual(table.state().deck, { player: 91, dealer: 91 });
  assert.equal(table.state().discard, 0);
});

test("配るカードの識別子は重ならず、山札の残り枚数は引いた分だけ減る", () => {
  const table = startTable({ humans: 3 });
  table.nextEvent("settlement");
  const draws = drawsOf(table.steps);
  assert.ok(draws.length >= 5);
  const ids = draws.map(({ card }) => card.id);
  assert.equal(new Set(ids).size, ids.length);
  const toDealer = draws.filter(({ to }) => to === "dealer").length;
  assert.deepEqual(table.state().deck, {
    player: 93 - (draws.length - toDealer),
    dealer: 93 - toDealer,
  });
});
