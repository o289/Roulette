import { expect, type Locator, type Page } from "@playwright/test";

/** 3D の盤面は、描画面(canvas)の中の位置で選ぶ。基準にしたのは、1280×720 の画面。 */
const BASE = { width: 1280, height: 720 } as const;

/** 基準の位置(1280×720)を、今の画面の大きさでの位置に直す。 */
function toViewport(page: Page, point: { x: number; y: number }): [number, number] {
  const size = page.viewportSize() ?? BASE;
  return [(point.x / BASE.width) * size.width, (point.y / BASE.height) * size.height];
}

/** 入口の扉を開けて、部屋を作成し、カジノの地図に入るまで進める。 */
export async function createRoomFromEntrance(page: Page): Promise<void> {
  await page.goto("/?demo=prod");
  // 扉のボタンは、キーボードで押す。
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

/** 地図の吹き出しを押して、ゲームの説明画面を開く。 */
export async function openGame(page: Page, gameId: "roulette" | "splender-roulette") {
  const name = gameId === "roulette" ? "ROULETTE" : "SPLENDER ROULETTE";
  await page.getByRole("button", { name, exact: true }).dispatchEvent("click");
  await expect(page.getByRole("dialog", { name, exact: true })).toBeVisible();
}

/**
 * 説明画面の「ゲームに入る」を押して、待機画面を開く。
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
/** SPLENDER で、選んだチップの山が置かれる位置。ここから盤へドラッグして、BETを置く。 */
export const SPLENDER_CHIP_PILE = { x: 640, y: 505 } as const;

/** 基準の位置で、押したまま動かして離す。 */
export async function dragBoard(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Promise<void> {
  await page.mouse.move(...toViewport(page, from));
  await page.mouse.down();
  await page.mouse.move(...toViewport(page, to), { steps: 5 });
  await page.mouse.up();
}

/** 3D の盤面の枠を、基準の位置で押す。 */
export async function clickBoard(page: Page, point: { x: number; y: number }): Promise<void> {
  const [x, y] = toViewport(page, point);
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
}
