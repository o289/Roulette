import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, watchConsole } from "./helpers/console.ts";
import {
  SPLENDER_BOARD_17,
  SPLENDER_CHIP_PILE,
  createRoomFromEntrance,
  dragBoard,
  enterGame,
  joinRoomFromEntrance,
  readRoomId,
  openGame,
} from "./helpers/prod-flow.ts";

// 描画が遅い環境でも、BET → 回転 → 結果発表 → 配当 → アクション選択まで待てる長さ。
test.setTimeout(360_000);

test("SPLENDER ROULETTE: 入口から部屋を作り、2人で1ラウンド(BET・回転・結果発表・配当)が進む", async ({
  page,
  browser,
}) => {
  const watcher = watchConsole(page);
  // ここでは、招待された人が入る流れも確かめるため、2人で遊ぶ(1人 + NPCでも開始できる)。
  // 描画の負荷を抑えるため、2人目の画面は小さくする。
  const guestContext = await browser.newContext({ viewport: { width: 400, height: 225 } });
  try {
    await createRoomFromEntrance(page);
    const roomId = await readRoomId(page);
    await openGame(page, "splender-roulette");
    const start = page.getByRole("button", { name: "ゲーム開始" });
    // テーブルの準備は、全員が20秒以内に終える決まり。描画の遅い環境でも間に合うように、
    // 準備の間だけ、ホストの画面を小さくして、描画の負荷を下げる。
    await page.setViewportSize({ width: 640, height: 360 });
    await enterGame(page, start);
    await page.setViewportSize({ width: 1280, height: 720 });

    // ゲストは、ホストが待機画面に入った後、招待された参加者として入る。
    // 待機画面のある部屋へ入るので、フロアの移動(20秒の準備)はなく、待機画面が直接開く。
    const guest = await guestContext.newPage();
    await joinRoomFromEntrance(guest, roomId, guest.getByText("ホストのゲーム開始を待っています"));
    await expect(start).toBeEnabled({ timeout: 120_000 });
    await start.dispatchEvent("click");

    // BET: ホストはコインを選び、チップの山を盤面へドラッグして置き、確定する。ゲストは「NO BET」で確定する。
    const addChip = page.getByRole("button", { name: "1,000のコインを追加" });
    await expect(addChip).toBeEnabled({ timeout: 120_000 });
    await addChip.dispatchEvent("click");
    // 「NO BETを確定」に当たらないように、完全一致で探す。
    const confirm = page.getByRole("button", { name: "BET確定", exact: true });
    // カメラがBET盤へ寄り終わるまでは置けないので、置けるまでドラッグを繰り返す。
    // 置けた後は山がなくなるので、二重には置かれない。
    await expect(async () => {
      await dragBoard(page, SPLENDER_CHIP_PILE, SPLENDER_BOARD_17);
      await expect(confirm).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
    await confirm.dispatchEvent("click");
    // 受け付けられると操作欄が消える。BET受付の時間切れで進んだだけの成功を防ぐ。
    await expect(confirm).toBeHidden({ timeout: 10_000 });
    const guestConfirm = guest.getByRole("button", { name: "NO BETを確定", exact: true });
    await expect(guestConfirm).toBeVisible({ timeout: 120_000 });
    await guestConfirm.dispatchEvent("click");
    await expect(guestConfirm).toBeHidden({ timeout: 10_000 });

    // 1ラウンドが、決まった順番で進む。出目や勝敗は指定せず、段階が進むことだけを確認する。
    const phase = (text: RegExp) => page.getByText(text).first();
    await expect(phase(/ROUND 01・ルーレット回転/)).toBeVisible({ timeout: 90_000 });
    await expect(phase(/ROUND 01・結果発表/)).toBeVisible({ timeout: 120_000 });
    await expect(phase(/ROUND 01・配当/)).toBeVisible({ timeout: 90_000 });
    await expect(phase(/ROUND 01・アクション選択/)).toBeVisible({ timeout: 120_000 });

    expectNoConsoleErrors(watcher);
  } finally {
    await guestContext.close();
  }
});
