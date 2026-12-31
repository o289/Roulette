// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, screen, within } from "@testing-library/react";
import { test } from "vite-plus/test";
import { openFloor } from "./helpers/casino-floor.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const GAMES = [
  "ROULETTE",
  "SPLENDER ROULETTE",
  "CRAPS",
  "BLACKJACK",
  "BACCARAT",
  "POKER",
  "GRAND SEVEN",
];
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const enterButton = () => screen.queryByRole<HTMLButtonElement>("button", { name: "ゲームに入る" });
const click = (name: string) => fireEvent.click(button(name));
const dialog = (name: string) => screen.getByRole("dialog", { name });

test("地図に7つのゲームの吹き出しが出る", async () => {
  await openFloor();
  for (const name of GAMES) assert.ok(button(name), name);
});

test("吹き出しを押すと説明が開き、「閉じる」で地図に戻る", async () => {
  await openFloor();
  click("ROULETTE");
  assert.ok(within(dialog("ROULETTE")).getByText("2〜6人"));
  click("閉じる");
  assert.equal(screen.queryByRole("dialog"), null);
  assert.ok(button("ROULETTE"));
});

test("ホストは説明画面の「ゲームに入る」で、入室の依頼を送る", async () => {
  const { send } = await openFloor();
  click("ROULETTE");
  click("ゲームに入る");
  assert.deepEqual(send.mock.calls, [[{ type: "enterGame", gameId: "roulette", transitionId: 1 }]]);
});

test("準備中のゲームは COMING SOON と出て、入室ボタンがない", async () => {
  await openFloor();
  click("CRAPS");
  assert.ok(within(dialog("CRAPS")).getByText("COMING SOON"));
  assert.equal(enterButton(), null);
});

test("参加者は説明を読めるが、入室ボタンがない", async () => {
  await openFloor({ host: false });
  click("ROULETTE");
  assert.ok(within(dialog("ROULETTE")).getByText("ホストの入室を待っています"));
  assert.equal(enterButton(), null);
});

test("入室の処理中は、「ゲームに入る」を押せない", async () => {
  await openFloor({ pending: true });
  click("ROULETTE");
  assert.equal(enterButton()?.disabled, true);
});

test("GRAND SEVEN は人数と基本ルールが出て、ホストは「ゲームに入る」で入室の依頼を送る", async () => {
  const { send } = await openFloor();
  click("GRAND SEVEN");
  const card = within(dialog("GRAND SEVEN"));
  assert.ok(!card.queryByText("COMING SOON"), "COMING SOON が出ている");
  assert.ok(card.getByText("同じ数字を引かないようにカードをめくる、GRAND SEVEN の卓です。"));
  assert.ok(card.getByText("2〜6人"));
  assert.ok(
    card.getByText(
      "数字カードをめくって倍率を上げ、ディーラーと勝負します。同じ数字を引くとBETを失い、最後にチップが最も多い人の勝ちです。",
    ),
  );
  click("ゲームに入る");
  assert.deepEqual(send.mock.calls, [
    [{ type: "enterGame", gameId: "grand-seven", transitionId: 1 }],
  ]);
});

type Mat = { x: number; y: number; rx: number; ry: number; angle: number };

/** 地図に描かれた卓の敷物(傾いた楕円)を読む。大きさには、縁の線の太さの半分を含める。 */
function drawnMats(): Mat[] {
  return [...document.querySelectorAll('svg ellipse[transform^="rotate("]')].map((ellipse) => {
    const value = (name: string) => Number(ellipse.getAttribute(name) ?? 0);
    const place = /translate\(\s*([-\d.]+)[\s,]+([-\d.]+)/.exec(
      ellipse.parentElement!.getAttribute("transform") ?? "",
    )!;
    const edge = value("stroke-width") / 2;
    return {
      x: Number(place[1]),
      y: Number(place[2]),
      rx: value("rx") + edge,
      ry: value("ry") + edge,
      angle: (parseFloat(ellipse.getAttribute("transform")!.slice(7)) * Math.PI) / 180,
    };
  });
}

/** 片方の楕円の縁か中心が、もう片方の内側にあれば重なりとする(同じ大きさの楕円どうしで使う)。 */
function overlaps(a: Mat, b: Mat): boolean {
  const points = Array.from({ length: 720 }, (_, index) => {
    const t = (index / 720) * 2 * Math.PI;
    const u = a.rx * Math.cos(t);
    const v = a.ry * Math.sin(t);
    return [
      a.x + u * Math.cos(a.angle) - v * Math.sin(a.angle),
      a.y + u * Math.sin(a.angle) + v * Math.cos(a.angle),
    ] as const;
  });
  return [[a.x, a.y] as const, ...points].some(([px, py]) => {
    const dx = px - b.x;
    const dy = py - b.y;
    const u = dx * Math.cos(b.angle) + dy * Math.sin(b.angle);
    const v = -dx * Math.sin(b.angle) + dy * Math.cos(b.angle);
    return (u / b.rx) ** 2 + (v / b.ry) ** 2 <= 1;
  });
}

test("どの卓の敷物も重ならない", async () => {
  await openFloor();
  const mats = drawnMats();
  const overlapping = mats.flatMap((a, index) =>
    mats
      .slice(index + 1)
      .filter((b) => overlaps(a, b))
      .map((b) => `(${a.x}, ${a.y}) と (${b.x}, ${b.y})`),
  );
  assert.deepEqual(overlapping, []);
  assert.equal(mats.length, GAMES.length);
});

/** #200 の表の、卓の中心(px)。部屋は横 2600・縦 1650。 */
const TABLE_CENTERS = {
  CRAPS: [1300, 454],
  ROULETTE: [940, 662],
  BLACKJACK: [1660, 662],
  "GRAND SEVEN": [580, 870],
  POKER: [2020, 870],
  "SPLENDER ROULETTE": [940, 1078],
  BACCARAT: [1660, 1078],
} as const;

test("7つの卓は、決めた位置に、同じ大きさの敷物で置かれる", async () => {
  await openFloor();
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
  const mats = drawnMats();
  for (const [name, [x, y]] of Object.entries(TABLE_CENTERS)) {
    const { left, top } = button(name).style;
    assert.ok(
      near((parseFloat(left) / 100) * 2600, x) && near((parseFloat(top) / 100) * 1650, y),
      `${name} の吹き出しの位置が ${left}, ${top}`,
    );
    assert.ok(
      mats.some((mat) => near(mat.x, x) && near(mat.y, y)),
      `${name} の敷物が (${x}, ${y}) にない`,
    );
  }
  for (const ellipse of document.querySelectorAll('svg ellipse[transform^="rotate("]')) {
    assert.equal(ellipse.getAttribute("rx"), "174");
    assert.equal(ellipse.getAttribute("ry"), "92");
  }
});

test("GRAND SEVEN の卓の絵には数字の違う7枚のカードと名前があり、吹き出しのマークは7", async () => {
  await openFloor();
  assert.equal(button("GRAND SEVEN").querySelector("i")?.textContent, "7");
  const texts = (root: Element) =>
    [...root.querySelectorAll("svg text")].map((text) => text.textContent?.trim() ?? "");
  assert.ok(texts(document.body).includes("GRAND SEVEN"), "地図の卓の文字");
  click("GRAND SEVEN");
  const card = texts(dialog("GRAND SEVEN"));
  assert.ok(card.includes("GRAND SEVEN"), "説明画面の卓の文字");
  assert.deepEqual(
    card.filter((text) => /^\d+$/.test(text)).sort((a, b) => Number(a) - Number(b)),
    ["0", "3", "5", "7", "9", "11", "12"],
  );
});
