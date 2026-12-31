import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { createMatch, matchView } from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import { type SplenderSeat } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import {
  splenderResultRows,
  splenderWinners,
} from "../../src/games/splender-roulette/splender-result.ts";
import type { CardFace } from "../../shared/games/splender-roulette/card-face.ts";

const seats: SplenderSeat[] = [
  { id: "red", name: "ホスト", connected: true },
  { id: "blue", name: "参加者", connected: true },
];
const card = (id: string, level: 1 | 2 | 3): CardFace => ({
  id,
  level,
  points: 1,
  discount: "ruby",
  gemCost: { ruby: 1 },
  coinCost: 100,
});

test("結果の順位表の表示データは、サーバーが決めた順位に従い、宝石は種類別、所有カードはLv別に数える", () => {
  const game = createMatch("g", defaultSplenderSettings(), seats, 1000, () => 0.42, splenderNpc);
  game.players[0].points = 15;
  game.players[0].balance.ruby = 3;
  game.players[0].balance.wild = 2;
  game.players[0].owned = [card("a", 1), card("b", 1), card("c", 3)];
  game.players[1].points = 9;
  game.ranks = [
    { id: "blue", rank: 2 },
    { id: "red", rank: 1 },
  ];
  game.phase = "finished";
  const rows = splenderResultRows(matchView(game, "blue", "red", 2000))!;
  // ranks の並びのまま(画面で並べ替えたり、順位を決め直したりしない)
  assert.deepEqual(
    rows.map(({ id, rank }) => [id, rank]),
    [
      ["blue", 2],
      ["red", 1],
    ],
  );
  const red = rows.find(({ id }) => id === "red")!;
  assert.equal(red.name, "ホスト");
  assert.equal(red.points, 15);
  assert.equal(red.gems.ruby, 3);
  assert.equal(red.gems.wild, 2);
  assert.equal(red.gems.sapphire, 0);
  assert.deepEqual(red.cards, { 1: 2, 2: 0, 3: 1 });
  assert.deepEqual(
    splenderWinners(rows).map(({ id }) => id),
    ["red"],
  );
});

test("順位が決まっていない(試合中)ときは、表示データを作らない", () => {
  const game = createMatch("g", defaultSplenderSettings(), seats, 1000, () => 0.42, splenderNpc);
  assert.equal(splenderResultRows(matchView(game, "red", "red", 2000)), null);
});
