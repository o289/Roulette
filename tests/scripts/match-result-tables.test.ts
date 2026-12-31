import assert from "node:assert/strict";
import { test, afterAll } from "vite-plus/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
afterAll(() => server.close());
const { MatchOutcome } = await server.ssrLoadModule(
  "/src/games/roulette/presentation/deathmatch/match-results.tsx",
);
const { SplenderMatchOutcome } = await server.ssrLoadModule(
  "/src/games/splender-roulette/splender-match-result.tsx",
);

/** 表の中身を、行ごとの文字列にする。 */
const rowTexts = (html: string) =>
  [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(([, row]) =>
    row
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );

test("DEATH MATCHの結果には、全員の結果・残存資産・累計BET額・最終状態を表示する", () => {
  const html = renderToStaticMarkup(
    createElement(MatchOutcome, {
      isHost: true,
      owner: "red",
      match: {
        roundNumber: 4,
        finishedAt: 0,
        result: { kind: "win", winners: ["red"] },
        players: {
          red: { assets: 8250, totalBet: 3250, eliminated: false },
          blue: { assets: 450, totalBet: 4200, eliminated: true },
        },
      },
      onReturnToWaiting() {},
      onVictory: () => undefined,
    }),
  );
  const rows = rowTexts(html);
  assert.match(rows[1], /WINNER 8,250 3,250 生存$/);
  assert.match(rows[2], /LOSER 450 4,200 脱落$/);
  assert.match(html, /7,450/);
});

test("SPLENDERの結果には、順位・ポイント・宝石・所有カードを表示する", () => {
  const html = renderToStaticMarkup(
    createElement(SplenderMatchOutcome, {
      isHost: true,
      owner: "red",
      finishedAt: 0,
      rows: [
        {
          id: "red",
          name: "ホスト",
          rank: 1,
          points: 15,
          gems: { ruby: 3, sapphire: 0, emerald: 0, diamond: 0, onyx: 0, wild: 2 },
          cards: { 1: 2, 2: 0, 3: 1 },
        },
      ],
      onReturnToWaiting() {},
      onVictory: () => undefined,
    }),
  );
  const [, row] = rowTexts(html);
  assert.match(row, /^1 ホスト 15 /);
  assert.match(row, /Lv1 2枚 Lv2 0枚 Lv3 1枚$/);
});
