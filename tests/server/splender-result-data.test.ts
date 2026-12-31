import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import { createMatch, matchView } from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  SPLENDER_GEMS,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import type { CardFace } from "../../shared/games/splender-roulette/card-face.ts";

// フェーズA(Issue #60): 結果の順位表に出す項目(順位、プレイヤー名、ポイント、宝石の数(種類別)、
// 所有カード(Lv別))が、SPLENDER ROULETTE の公開状態から、どの視点でも取得できることを固定する。
const seats: SplenderSeat[] = [
  { id: "red", name: "ホスト", connected: true },
  { id: "blue", name: "参加者", connected: true },
];
const ownedCard = (id: string, level: 1 | 2 | 3): CardFace => ({
  id,
  level,
  points: 1,
  discount: "ruby",
  gemCost: { ruby: 1 },
  coinCost: 100,
});

test("結果の順位表に使う項目が、勝者でも他のプレイヤーの視点でも公開状態から取れる", () => {
  const game = createMatch("g", defaultSplenderSettings(), seats, 1000, () => 0.42, splenderNpc);
  game.players[0].points = 15;
  game.players[0].balance.ruby = 3;
  game.players[0].balance.diamond = 1;
  game.players[0].owned = [ownedCard("a", 1), ownedCard("b", 1), ownedCard("c", 3)];
  game.players[1].points = 9;
  game.ranks = [
    { id: "red", rank: 1 },
    { id: "blue", rank: 2 },
  ];
  game.phase = "finished";
  for (const viewer of ["red", "blue"] as const) {
    const view = matchView(game, viewer, "red", 2000);
    assert.deepEqual(view.ranks, game.ranks);
    const winner = view.players.find(({ id }) => id === "red")!;
    assert.equal(winner.name, "ホスト");
    assert.equal(winner.points, 15);
    // 宝石は種類ごとの個数
    assert.equal(winner.balance.ruby, 3);
    assert.equal(winner.balance.diamond, 1);
    for (const gem of SPLENDER_GEMS) assert.equal(typeof winner.balance[gem], "number");
    // 所有カードはレベルを持つので、Lv別に数えられる
    const byLevel = [1, 2, 3].map(
      (level) => winner.owned.filter((card) => card.level === level).length,
    );
    assert.deepEqual(byLevel, [2, 0, 1]);
  }
});
