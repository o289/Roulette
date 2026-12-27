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

test("チップの上限で拒否された時は、枚数と直し方を表示する", async () => {
  const { ChipLimitNotice } = await server.ssrLoadModule(
    "/src/games/roulette/presentation/chip-limit-notice/chip-limit-notice.tsx",
  );
  const html = renderToStaticMarkup(createElement(ChipLimitNotice));
  assert.match(html, /role="alert"/);
  assert.match(html, /盤に置けるチップは50枚までです/);
  assert.match(html, /今の操作は置かれていません/);
  assert.match(html, /1つ戻す/);
});

test("上限のエラーには、その試合の枚数が表示される", async () => {
  const { ChipLimitNotice } = await server.ssrLoadModule(
    "/src/games/roulette/presentation/chip-limit-notice/chip-limit-notice.tsx",
  );
  const html = renderToStaticMarkup(createElement(ChipLimitNotice, { limit: 300 }));
  assert.match(html, /盤に置けるチップは300枚までです/);
});
