import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  commandMatch,
  expireMatch,
  matchView,
} from "../../server/core/games/splender-roulette/state.ts";
import { SPLENDER_SCENARIOS } from "../../src/app/dev-lab/splender-scenarios.ts";

const create = (name: string) => {
  const scenario = SPLENDER_SCENARIOS.find((entry) => entry.name === name);
  assert.ok(scenario, `シナリオ「${name}」がない`);
  return scenario.create();
};
/** 画面に渡すのと同じ、公開状態。`red` は「あなた」。 */
const view = (name: string) => matchView(create(name), "red", "red", Date.now());

test("「貴族の選択中」は、あなたが2枚以上の貴族から選ぶ状態になる", () => {
  const state = view("貴族の選択中");
  assert.equal(state.phase, "choosingNoble");
  assert.equal(state.active, "red");
  const me = state.players.find(({ id }) => id === "red")!;
  const candidates = state.nobles.filter(
    (noble) =>
      noble &&
      noble.requirements.every(
        ({ kind, cards }) => me.owned.filter((card) => card.discount === kind).length >= cards,
      ),
  );
  assert.ok(candidates.length >= 2);
});

test("「貴族の獲得」は、あなたが貴族を獲得している状態になる", () => {
  const state = view("貴族の獲得");
  assert.equal(state.phase, "takingNoble");
  assert.equal(state.active, "red");
});

test("「他人の手番」は、アクション選択で、手番が相手になる", () => {
  const state = view("他人の手番");
  assert.equal(state.phase, "choosing");
  assert.equal(state.active, "blue");
});

test("「救済の直前」は、そのラウンドが終わると、あなたに救済が起きる", () => {
  const match = create("救済の直前");
  const me = () => match.players.find(({ id }) => id === "red")!;
  assert.equal(me().rescues.length, 0);
  for (let step = 0; step < 6 && match.phase !== "betting"; step++)
    expireMatch(match, match.deadline!, Math.random, splenderNpc);
  assert.equal(me().rescues.length, 1);
});

test("「予約済み」は、あなたの予約札が3枚ある状態になる", () => {
  const me = view("予約済み").players.find(({ id }) => id === "red")!;
  assert.equal(me.reserved.length, 3);
});

test("「予約済み」は、予約札を宝石で購入できる", () => {
  const match = create("予約済み");
  const me = () => match.players.find(({ id }) => id === "red")!;
  const cardId = me().reserved[0].card.id;
  const cost = me().reserved[0].card.gemCost;
  commandMatch(
    match,
    "red",
    { type: "action", action: { type: "buying", cardId, regularGems: cost } },
    Date.now(),
    Math.random,
  );
  assert.ok(me().owned.some(({ id }) => id === cardId));
});

test("「6人」は、6人の対戦になる", () => {
  assert.equal(view("6人").players.length, 6);
});

test("「切断中」は、接続の切れた人がいる状態になる", () => {
  assert.ok(view("切断中").players.some((player) => !player.connected));
});

test("「無効試合」は、無効になった状態になる", () => {
  assert.equal(view("無効試合").phase, "invalid");
});

test("「試合終了」は、順位が決まった状態になる", () => {
  const state = view("試合終了");
  assert.equal(state.phase, "finished");
  assert.equal(state.ranks?.filter(({ rank }) => rank === 1).length, 1);
});

test("同じシナリオは、毎回同じ市場と貴族の配置になる", () => {
  const faces = () => {
    const state = view("他人の手番");
    return JSON.stringify([state.market, state.nobles], (key, value) =>
      key === "id" ? undefined : value,
    );
  };
  assert.equal(faces(), faces());
});
