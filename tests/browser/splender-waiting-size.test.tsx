// SPLENDER の本番の待機画面で、3D表示が画面いっぱいに出て、待機パネルが操作できることを確かめる。
// 本番の部屋の画面の部品とCSSを、本物のブラウザで描いて測る。3Dは使わず、卓は canvas だけの代わりにする。
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser/context";
import { DEFAULT_GAME_SETTINGS } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { Room } from "../../src/app/routes/room.tsx";
import type { EnteredRoom } from "../../src/network/room-client.ts";
import "../../src/styles/style.css";

// 本物の卓と同じく、渡された枠に canvas を入れ、枠の大きさに合わせて描画の大きさを変える。
// 見た目の大きさは、本物と同じく CSS だけで決まる(`setSize` の3番目の引数が false)。
vi.mock("../../src/games/splender-roulette/table-scene.ts", () => ({
  SplenderTableScene: class {
    readonly ready = Promise.resolve();
    private canvas = document.createElement("canvas");
    private observer: ResizeObserver;
    constructor(host: HTMLElement) {
      host.append(this.canvas);
      const resize = () => {
        this.canvas.width = Math.max(1, host.clientWidth);
        this.canvas.height = Math.max(1, host.clientHeight);
      };
      this.observer = new ResizeObserver(resize);
      this.observer.observe(host);
      resize();
    }
    dispose() {
      this.observer.disconnect();
      this.canvas.remove();
    }
  },
}));

afterEach(() => {
  cleanup();
  document.getElementById("root")?.remove();
});

/**
 * 本番の部屋の画面を開き、SPLENDER の専用卓の画面を出す。部屋へ送った内容を返す。
 * `started` は、共通ルームで試合が開始済みかどうか。
 */
async function openSplender(started: boolean) {
  const sent: { type: string }[] = [];
  let receive!: (message: RoomMessage) => void;
  const leave = vi.fn(() => true);
  const entry = {
    roomId: "ROOM42",
    connection: {
      send: (command: { type: string }) => {
        sent.push(command);
        return true;
      },
      leave,
      close() {},
    },
    subscribe(onMessage: (message: RoomMessage) => void) {
      receive = onMessage;
      return () => {};
    },
  } as unknown as EnteredRoom;
  // 本番と同じ `#root` の中に描く。
  const root = document.body.appendChild(
    Object.assign(document.createElement("div"), { id: "root" }),
  );
  render(<Room entry={entry} onLeave={() => {}} />, { container: root });
  await expect.poll(() => receive).toBeTruthy();
  receive({
    type: "state",
    state: {
      owner: "red",
      role: "host",
      host: "red",
      players: ["red"],
      round: { id: 1, phase: "open" },
      wheel: null,
      settlement: null,
      bets: [],
      held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
      room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
      floor: {
        phase: "game",
        transitionId: 1,
        targetGameId: "splender-roulette",
        status: "ready",
        required: [],
        ready: [],
        started,
      },
    } as unknown as RoomSnapshot,
  });
  await expect.poll(() => document.querySelector(".splender-table-stage canvas")).toBeTruthy();
  return { sent, leave };
}

/** 開始前の待機画面(左に待機パネルがある)を出す。 */
async function openWaiting() {
  const opened = await openSplender(false);
  await expect.element(page.getByRole("button", { name: "ゲーム開始" })).toBeVisible();
  return opened;
}

const box = (selector: string) => {
  const { left, top, width, height } = document.querySelector(selector)!.getBoundingClientRect();
  return { left, top, width, height };
};

test("SPLENDERの待機画面では、画面の大きさを変えても、3D表示が画面いっぱいに出る", async () => {
  await page.viewport(1280, 720);
  await openWaiting();
  // 大きくした後に、小さくする場合も確かめる。
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
    [1280, 720],
  ]) {
    await page.viewport(width, height);
    const full = { left: 0, top: 0, width, height };
    await expect
      .poll(() => box(".splender-table-stage"), { message: `${width}×${height} の枠` })
      .toEqual(full);
    await expect
      .poll(() => box(".splender-table-stage canvas"), { message: `${width}×${height} の canvas` })
      .toEqual(full);
    const canvas = document.querySelector<HTMLCanvasElement>(".splender-table-stage canvas")!;
    await expect
      .poll(() => [canvas.width, canvas.height], { message: `${width}×${height} の描画の大きさ` })
      .toEqual([width, height]);
  }
});

test("SPLENDERの待機画面では、左の待機パネルが3D表示の上にあり、操作できる", async () => {
  await page.viewport(1280, 720);
  const { sent, leave } = await openWaiting();
  const panel = document.querySelector(".splender-room-waiting")!;
  const area = panel.getBoundingClientRect();
  // パネルの下に3D表示があり、重なる所では、パネルが手前になる。
  expect(
    document.elementsFromPoint(area.left + 4, area.top + 4),
    "待機パネルの下に3D表示がない",
  ).toContain(document.querySelector(".splender-table-stage canvas"));
  for (const button of panel.querySelectorAll("button")) {
    const { left, top, width, height } = button.getBoundingClientRect();
    const front = document.elementFromPoint(left + width / 2, top + height / 2);
    expect(button.contains(front), `「${button.textContent}」が隠れている`).toBe(true);
  }
  await userEvent.click(page.getByRole("button", { name: "NPCを追加" }));
  expect(sent.map(({ type }) => type)).toContain("addNpc");
  await userEvent.click(page.getByRole("button", { name: "退出" }));
  expect(leave).toHaveBeenCalled();
});

test("SPLENDERの開始直後の画面では、準備中やエラーの文が3D表示に隠れない", async () => {
  await page.viewport(1280, 720);
  // 参加情報を持たずに開くので、通信をせず、エラーの文が出る。
  await openSplender(true);
  const message = page.getByText("共通ルームの参加情報を確認できません。再接続してください。");
  await expect.element(message).toBeVisible();
  const text = message.element();
  const { left, top, width, height } = text.getBoundingClientRect();
  const front = document.elementFromPoint(left + width / 2, top + height / 2);
  expect(front, "文が3D表示などに隠れている").toBe(text);
  expect(text.tagName).toBe("P");
});
