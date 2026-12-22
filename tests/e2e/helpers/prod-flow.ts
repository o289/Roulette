import { expect, type Locator, type Page } from "@playwright/test";

/** 3D のフロアは、描画面(canvas)の中の位置で選ぶ。基準にしたのは、1280×720 の画面。 */
const BASE = { width: 1280, height: 720 } as const;

/** 画面の大きさに合わせて、基準の位置(1280×720)を、クリックする位置に直す。 */
async function clickBasePoint(page: Page, x: number, y: number): Promise<void> {
  const size = page.viewportSize() ?? BASE;
  const px = (x / BASE.width) * size.width;
  const py = (y / BASE.height) * size.height;
  await page.mouse.move(px, py);
  await page.mouse.click(px, py);
}

/** 入口の扉を開けて、部屋を作成し、カジノフロアに入るまで進める。 */
export async function createRoomFromEntrance(page: Page): Promise<void> {
  await page.goto("/?demo=prod");
  // 扉のボタンは、キーボード用に見えない形で置かれている。キーボードで押す。
  const door = page.getByRole("button", { name: "VIP専用扉を開く" });
  await door.focus();
  await door.press("Enter");
  const create = page.getByRole("button", { name: "部屋を作成" });
  await expect(create).toBeEnabled({ timeout: 60_000 });
  await create.dispatchEvent("click");
  await expect(page.getByRole("navigation", { name: "ルーム操作" })).toBeVisible({
    timeout: 60_000,
  });
}

function floorLocation(page: Page) {
  return page.locator(".casino-floor-view");
}

async function moveTo(page: Page, location: string, x: number, y: number): Promise<void> {
  await expect(async () => {
    await clickBasePoint(page, x, y);
    await expect(floorLocation(page)).toHaveAttribute("data-floor-location", location, {
      timeout: 4_000,
    });
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000] });
}

/** フロアの床の矢印を選んで、ゲームの看板の前まで移動する。 */
export async function walkToGame(page: Page, gameId: "roulette" | "splender-roulette") {
  await expect(floorLocation(page)).toHaveAttribute("data-floor-location", "hall:0", {
    timeout: 60_000,
  });
  // 矢印は、左がゲーム、中央が「奥へ」。ROULETTE は、最初の地点の左にある。
  if (gameId === "splender-roulette") await moveTo(page, "hall:1", 715, 410);
  await moveTo(page, `game:${gameId}`, 400, 485);
}

/**
 * 看板の「ゲームに入る」を押して、待機画面を開く。
 * サーバーは、全員が20秒以内にテーブルを準備できないと、読み込み失敗にして「再試行」を出す。
 * 描画の遅い環境でも、ホストが「再試行」を押せば進めるので、その操作も行う。
 */
export async function enterGame(page: Page, waitingScreen: Locator): Promise<void> {
  await page.getByRole("button", { name: "ゲームに入る" }).dispatchEvent("click");
  const retry = page.getByRole("button", { name: "再試行" });
  await expect(async () => {
    if (await retry.isVisible()) await retry.dispatchEvent("click");
    await expect(waitingScreen).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 120_000, intervals: [1_000, 2_000] });
}

/** NPC を1人追加して、ゲームを開始する(1人プレイで、サーバーのNPCと遊ぶ形)。 */
export async function addNpcAndStart(page: Page): Promise<void> {
  await page.getByRole("button", { name: "NPCを追加" }).dispatchEvent("click");
  const start = page.getByRole("button", { name: "ゲーム開始" });
  await expect(start).toBeEnabled({ timeout: 30_000 });
  await start.dispatchEvent("click");
}

/** 画面上部の「卓 XXXXXX · …」から、部屋のIDを読む。 */
export async function readRoomId(page: Page): Promise<string> {
  const header = page.getByText(/卓 [A-Z0-9]{6} · /).first();
  await expect(header).toBeVisible({ timeout: 60_000 });
  const match = /卓 ([A-Z0-9]{6}) · /.exec((await header.textContent()) ?? "");
  if (!match) throw new Error("部屋のIDを読み取れませんでした。");
  return match[1];
}

/**
 * 招待された参加者として、入口から部屋に入る(部屋のIDは、入力欄に入った状態で開く)。
 * `joined` は、入室が終わった画面で見えるもの。既定は、フロアの「ルーム操作」。
 * ホストがすでに待機画面にいる部屋へ入ると、フロアを通らず、待機画面が開く。
 */
export async function joinRoomFromEntrance(
  page: Page,
  roomId: string,
  joined: Locator = page.getByRole("navigation", { name: "ルーム操作" }),
): Promise<void> {
  await page.goto(`/?demo=prod&room=${roomId}`);
  const door = page.getByRole("button", { name: "VIP専用扉を開く" });
  await door.focus();
  await door.press("Enter");
  const join = page.getByRole("button", { name: "部屋に参加" });
  await expect(join).toBeEnabled({ timeout: 60_000 });
  await join.dispatchEvent("click");
  await page.getByRole("button", { name: "参加する" }).dispatchEvent("click");
  await expect(joined).toBeVisible({ timeout: 60_000 });
}

/** BET の盤面(1280×720 の画面での位置)。BET盤に寄った視点での、数字の 17 の枠。出目や勝敗には関係しない。 */
export const ROULETTE_BOARD_17 = { x: 608, y: 278 } as const;
export const SPLENDER_BOARD_17 = { x: 608, y: 278 } as const;

/** 3D の盤面の枠を、基準の位置で押す。 */
export async function clickBoard(page: Page, point: { x: number; y: number }): Promise<void> {
  await clickBasePoint(page, point.x, point.y);
}
