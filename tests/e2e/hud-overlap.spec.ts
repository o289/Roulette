import { expect, test } from "@playwright/test";
import {
  createRoomFromEntrance,
  enterGame,
  expectClearOfBetBoard,
  joinRoomFromEntrance,
  readRoomId,
  selectGameMode,
  walkToGame,
} from "./helpers/prod-flow.ts";

// BET受付中の画面で、順位表や中央の表示が、BET盤とチップ置き場を隠さないことを確かめる。
test.setTimeout(300_000);

const CASES = [
  // 順位表が最も長くなる形(人間1人 + NPC 5人)。
  { mode: "SIMPLE", npcs: 5, selectors: [".ranked-leaderboard"] },
  { mode: "JEWEL RACE", npcs: 1, selectors: [".ranked-leaderboard", ".jewel-counter"] },
  { mode: "TARGET RACE", npcs: 1, selectors: [".ranked-leaderboard", ".target-race-goal"] },
];

for (const { mode, npcs, selectors } of CASES) {
  test(`${mode}: BET受付中の表示が、BET盤にかからない`, async ({ page }) => {
    await createRoomFromEntrance(page);
    await walkToGame(page, "roulette");
    await enterGame(page, page.getByRole("button", { name: "NPCを追加" }));
    await selectGameMode(page, mode, { longestBetTime: true });
    for (let count = 0; count < npcs; count++) {
      await page.getByRole("button", { name: "NPCを追加" }).dispatchEvent("click");
      await expect(page.getByText(`NPC 0${count + 1}`).first()).toBeVisible({ timeout: 30_000 });
    }
    const start = page.getByRole("button", { name: "ゲーム開始" });
    await expect(start).toBeEnabled({ timeout: 30_000 });
    await start.dispatchEvent("click");
    await expect(page.getByRole("button", { name: "100のコインを追加" })).toBeVisible({
      timeout: 90_000,
    });
    for (const selector of selectors) await expectClearOfBetBoard(page, selector);
  });
}

test("BLUFF: BET受付中の順位表と、うそつきへの表示が、BET盤にもヘッダーにもかからない", async ({
  page,
  browser,
}) => {
  // BLUFF は3人から開始できる。2人目の画面は、描画の負荷を抑えるため小さくする。
  const guestContext = await browser.newContext({ viewport: { width: 400, height: 225 } });
  try {
    await createRoomFromEntrance(page);
    const roomId = await readRoomId(page);
    await walkToGame(page, "roulette");
    const start = page.getByRole("button", { name: "ゲーム開始" });
    await page.setViewportSize({ width: 640, height: 360 });
    await enterGame(page, start);
    await page.setViewportSize({ width: 1280, height: 720 });
    await selectGameMode(page, "BLUFF");
    const guest = await guestContext.newPage();
    await joinRoomFromEntrance(guest, roomId, guest.getByText("ホストのゲーム開始を待っています"));
    await page.getByRole("button", { name: "NPCを追加" }).dispatchEvent("click");
    await expect(start).toBeEnabled({ timeout: 120_000 });
    await start.dispatchEvent("click");
    await expectClearOfBetBoard(page, ".ranked-leaderboard");

    // うそつきへの表示は、抽選で選ばれた1人にだけ出る。誰が選ばれても確かめられるように、
    // 同じクラスの要素を置いて、CSS が決める位置を調べる。
    const boxes = await page.evaluate(() => {
      const secret = document.createElement("aside");
      secret.className = "bluff-secret";
      secret.textContent = "THE LIAR · 当選 00";
      document.querySelector("main")?.append(secret);
      const result = {
        secret: secret.getBoundingClientRect().toJSON() as DOMRect,
        header: [...document.querySelectorAll("*")]
          .find(
            (node) =>
              node.childElementCount === 0 && /^卓 [A-Z0-9]{6} · /.test(node.textContent ?? ""),
          )
          ?.getBoundingClientRect()
          .toJSON() as DOMRect | undefined,
      };
      secret.remove();
      return result;
    });
    expect(boxes.header, "画面上部の卓の表示が見つからない").toBeDefined();
    const header = boxes.header!;
    const coversHeader =
      boxes.secret.left < header.right &&
      boxes.secret.right > header.left &&
      boxes.secret.top < header.bottom &&
      boxes.secret.bottom > header.top;
    expect(coversHeader, "うそつきへの表示がヘッダーに重なっている").toBe(false);
  } finally {
    await guestContext.close();
  }
});
