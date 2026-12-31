import assert from "node:assert/strict";
import { afterAll, test } from "vite-plus/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
});
afterAll(() => server.close());

const NAMES: Record<string, string> = {
  straight: "ストレート",
  split: "スプリット",
  street: "ストリート",
  corner: "コーナー",
  line: "シックスライン",
  dozen: "ダズン",
  column: "カラム",
  outside: "アウトサイド",
  zeroSplit: "ゼロスプリット",
  zeroTrio: "ゼロトリオ",
  zeroFour: "0-1-2-3",
  courtesy: "コーテシー・ベット",
  jewelPool: "全宝石BET",
};

test("どの盤のどのBETでも、当たり目の一覧に種類名が表示される", async () => {
  const { BetOutcomePanel } = await server.ssrLoadModule(
    "/src/games/common/presentation/bet-outcome/bet-outcome-panel.tsx",
  );
  const { boardBets } = await server.ssrLoadModule("/shared/games/common/board/board-model.ts");
  const missing: string[] = [];
  for (const variant of ["european", "american", "jewelry"])
    for (const bet of boardBets(variant)) {
      const html = renderToStaticMarkup(
        createElement(BetOutcomePanel, {
          bets: [{ id: "a", batchId: "a", owner: "red", betId: bet.id, amount: 100 }],
          owner: "red",
          variant,
        }),
      );
      const row = /<ul class="bet-outcome-bets"><li><span>(.*?)<small>/.exec(html)?.[1] ?? "";
      if (!row.includes(NAMES[bet.type]!)) missing.push(`${variant} ${bet.id}`);
    }
  assert.deepEqual(missing, []);
});
