// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { CASINO_FLOOR_GAMES } from "../../shared/casino-games.ts";
import { openFloor } from "./helpers/casino-floor.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

/*
 * jsdom には大きさがないので、画面と地図の大きさだけを代わりの値にする。
 * 地図(.casino-map)は画面の左上を基準に置き、位置は transform の移動量(px)で読む。
 * 移動量の符号を反対にした値が、画面の左上に見えている地図上の点。
 */
const size = { width: 1600, height: 900 };
/** CSS の `--u` と同じ式。地図は幅 162.5u・高さ 103.125u(1600×900 で 2600×1650)。 */
const unit = () => Math.min(size.width / 100, (size.height * 1.7778) / 100);
const mapSize = () => ({ width: unit() * 162.5, height: unit() * 103.125 });
const BUBBLE = { width: 200, height: 50 };

const map = () => document.querySelector<HTMLElement>(".casino-map")!;
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const isMap = (element: Element) =>
  element.classList.contains("casino-map") || element.classList.contains("casino-map-art");
/** 吹き出しが指すゲームの配置。名前が別の名前の終わりと同じことがあるので、長い名前を選ぶ。 */
function placementOf(element: Element) {
  if (!element.classList.contains("casino-map-bubble")) return undefined;
  return CASINO_FLOOR_GAMES.filter(({ name }) => element.textContent?.endsWith(name)).sort(
    (a, b) => b.name.length - a.name.length,
  )[0]?.placement;
}

function offset(): { x: number; y: number } {
  const transform = map().style.transform;
  const found = /translate(?:3d)?\(\s*(-?[\d.]+)(?:px)?\s*(?:,\s*(-?[\d.]+)(?:px)?)?/.exec(
    transform,
  );
  assert.ok(found, `地図に移動の transform がない: "${transform}"`);
  return { x: Number(found[1]), y: Number(found[2] ?? 0) };
}

function assertOffset(x: number, y: number) {
  const actual = offset();
  assert.ok(
    Math.abs(actual.x - x) < 0.5 && Math.abs(actual.y - y) < 0.5,
    `地図の位置が (${actual.x}, ${actual.y})。期待は (${x}, ${y})`,
  );
}

/** 吹き出しの、地図の左上からの中心の位置。CSS で卓の中心より 6.4u 上に出る。 */
function bubbleInMap(placement: { left: number; top: number }) {
  return {
    x: (placement.left / 100) * mapSize().width,
    y: (placement.top / 100) * mapSize().height - unit() * 6.4,
  };
}

const observers = new Set<() => void>();
/** 指やボタンを離した後の、ポインターの捕捉の解除。 */
let releaseAll = () => {};
const added: [object, string][] = [];
function define(target: object, name: string, descriptor: PropertyDescriptor) {
  Object.defineProperty(target, name, { configurable: true, ...descriptor });
  added.push([target, name]);
}

beforeEach(() => {
  Object.assign(size, { width: 1600, height: 900 });
  observers.clear();
  const sizeOf = (element: Element) =>
    isMap(element) ? mapSize() : placementOf(element) ? BUBBLE : size;
  for (const [name, side] of [
    ["clientWidth", "width"],
    ["clientHeight", "height"],
  ] as const) {
    vi.spyOn(Element.prototype, name, "get").mockImplementation(function (this: Element) {
      return sizeOf(this)[side];
    });
  }
  for (const [name, side] of [
    ["offsetWidth", "width"],
    ["offsetHeight", "height"],
  ] as const) {
    define(HTMLElement.prototype, name, {
      get(this: Element) {
        return sizeOf(this)[side];
      },
    });
  }
  for (const [name, side, length] of [
    ["offsetLeft", "left", "width"],
    ["offsetTop", "top", "height"],
  ] as const) {
    define(HTMLElement.prototype, name, {
      get(this: Element) {
        const placement = placementOf(this);
        return placement ? (placement[side] / 100) * mapSize()[length] : 0;
      },
    });
  }
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const moved = map()?.style.transform ? offset() : { x: 0, y: 0 };
    const placement = placementOf(this);
    if (placement) {
      const center = bubbleInMap(placement);
      return new DOMRect(
        moved.x + center.x - BUBBLE.width / 2,
        moved.y + center.y - BUBBLE.height / 2,
        BUBBLE.width,
        BUBBLE.height,
      );
    }
    return isMap(this)
      ? new DOMRect(moved.x, moved.y, mapSize().width, mapSize().height)
      : new DOMRect(0, 0, size.width, size.height);
  });
  // ポインターの捕捉は、ブラウザと同じく、捕まえた要素だけが持ち、離すと消える。
  const captured = new Map<number, Element>();
  define(Element.prototype, "setPointerCapture", {
    value(this: Element, id: number) {
      captured.set(id, this);
    },
  });
  define(Element.prototype, "releasePointerCapture", {
    value(this: Element, id: number) {
      if (captured.get(id) === this) captured.delete(id);
    },
  });
  define(Element.prototype, "hasPointerCapture", {
    value(this: Element, id: number) {
      return captured.get(id) === this;
    },
  });
  releaseAll = () => captured.clear();
  vi.stubGlobal("innerWidth", size.width);
  vi.stubGlobal("innerHeight", size.height);
  // ブラウザと同じく、見始めた時に1回と、大きさが変わった時に知らせる。大きさに移動は含めない。
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly callback: ResizeObserverCallback;
      private readonly targets = new Set<Element>();
      private readonly notify = () => {
        if (this.targets.size === 0) return;
        const entries = [...this.targets].map((target) => {
          const { width, height } = sizeOf(target);
          const box = [{ inlineSize: width, blockSize: height }];
          return {
            target,
            contentRect: new DOMRect(0, 0, width, height),
            contentBoxSize: box,
            borderBoxSize: box,
            devicePixelContentBoxSize: box,
          };
        });
        this.callback(entries, this as unknown as ResizeObserver);
      };
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        this.targets.add(target);
        observers.add(this.notify);
        queueMicrotask(this.notify);
      }
      unobserve(target: Element) {
        this.targets.delete(target);
      }
      disconnect() {
        this.targets.clear();
        observers.delete(this.notify);
      }
    },
  );
});
afterEach(() => {
  for (const [target, name] of added.splice(0)) Reflect.deleteProperty(target, name);
});

async function resize(width: number, height: number) {
  await act(async () => {
    Object.assign(size, { width, height });
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal("innerHeight", height);
    for (const notify of observers) notify();
    window.dispatchEvent(new Event("resize"));
  });
}

const START = { x: 800, y: 450 };
const pointer = (dx: number, dy: number, pointerType: string, buttons: number) => ({
  pointerId: 1,
  pointerType,
  isPrimary: true,
  button: 0,
  buttons,
  clientX: START.x + dx,
  clientY: START.y + dy,
});
const down = (target: Element, pointerType = "mouse") =>
  fireEvent.pointerDown(target, pointer(0, 0, pointerType, 1));
const move = (target: Element, dx: number, dy: number, pointerType = "mouse") =>
  fireEvent.pointerMove(target, pointer(dx, dy, pointerType, 1));
function up(target: Element, dx: number, dy: number, pointerType = "mouse") {
  fireEvent.pointerUp(target, pointer(dx, dy, pointerType, 0));
  releaseAll();
}
/** 押して、少しずつ動かして、離す。 */
function drag(target: Element, dx: number, dy: number, pointerType = "mouse") {
  down(target, pointerType);
  move(target, dx / 2, dy / 2, pointerType);
  move(target, dx, dy, pointerType);
  up(target, dx, dy, pointerType);
}
/** 動かさずに押して離す。 */
function press(target: Element) {
  down(target);
  up(target, 0, 0);
  fireEvent.click(target);
}

test("ドラッグした分だけ地図が動く", async () => {
  await openFloor();
  down(map());
  move(map(), -100, -60);
  // 離す前から、指の動きに付いてくる。
  assertOffset(-600, -350);
  up(map(), -100, -60);
  // 離した後の動きでは、動かない。
  fireEvent.pointerMove(map(), pointer(200, 200, "mouse", 0));
  assertOffset(-600, -350);
  // 指でも、今の位置から続けて動く。
  drag(map(), 30, 20, "touch");
  assertOffset(-570, -330);
});

test("部屋の外までは動かない", async () => {
  await openFloor();
  drag(map(), 5000, 5000);
  assertOffset(0, 0);
  // 地図 2600×1650 と画面 1600×900 の差まで。
  drag(map(), -5000, -5000);
  assertOffset(-1000, -750);
});

test("ドラッグの終わりに、説明画面が開かない", async () => {
  await openFloor();
  const bubble = button("ROULETTE");
  drag(bubble, -100, -60);
  // ブラウザは、押した要素の上で離すと click を出す。
  fireEvent.click(bubble);
  assertOffset(-600, -350);
  assert.equal(screen.queryByRole("dialog"), null);
});

test("「中央に戻る」で、最初の位置になる", async () => {
  await openFloor();
  assertOffset(-500, -290);
  drag(map(), 300, 200);
  assertOffset(-200, -90);
  fireEvent.click(button("中央に戻る"));
  assertOffset(-500, -290);
  // 画面の大きさを変えた後も、その大きさでの最初の位置に戻る(地図 2080×1320)。
  await resize(1280, 720);
  drag(map(), 100, 60);
  fireEvent.click(button("中央に戻る"));
  assertOffset(-400, -232);
  // 1280×720 で開いた時も、同じ位置から始まる。
  cleanup();
  await openFloor();
  assertOffset(-400, -232);
});

test("キーボードで選んだ卓が、画面に入る", async () => {
  await openFloor();
  /** 敷物の範囲。卓の中心から、横に ±10.9u、下に 6.3u。 */
  const tableArea = (name: string) => {
    const { placement } = CASINO_FLOOR_GAMES.find((game) => game.name === name)!;
    const moved = offset();
    const bubble = bubbleInMap(placement);
    const x = moved.x + bubble.x;
    const bubbleY = moved.y + bubble.y;
    return {
      left: x - unit() * 10.9,
      right: x + unit() * 10.9,
      top: bubbleY - BUBBLE.height / 2,
      bottom: bubbleY + unit() * (6.4 + 6.3),
    };
  };
  const inside = (name: string) => {
    const area = tableArea(name);
    return (
      area.left >= -0.5 &&
      area.right <= size.width + 0.5 &&
      area.top >= -0.5 &&
      area.bottom <= size.height + 0.5
    );
  };
  const focusByKeyboard = async (name: string) => {
    assert.ok(!inside(name), `${name} は、選ぶ前は画面に収まっていない`);
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
      button(name).focus();
    });
    assert.ok(inside(name), `${name} の範囲 ${JSON.stringify(tableArea(name))}`);
  };
  // 左上の端へ動かすと、POKER は右の画面の外になる。
  drag(map(), 5000, 5000);
  await focusByKeyboard("POKER");
  // 右下の端へ動かすと、CRAPS は上の画面の外になる。
  drag(map(), -5000, -5000);
  await focusByKeyboard("CRAPS");
  // 右下の端へ動かすと、GRAND SEVEN は左の画面の外になる。
  drag(map(), -5000, -5000);
  await focusByKeyboard("GRAND SEVEN");
});

test("キーボードで選んだ吹き出しは、固定の見出しやボタンより下に出る", async () => {
  await openFloor();
  await resize(1280, 720);
  // 1280×720 では、見出しの下の端が y=80、「ルーム情報」「退出」の下の端はそれより上。
  const fixedBottom = 80;
  for (const [name, corner] of [
    ["ROULETTE", [-5000, -5000]],
    ["POKER", [5000, -5000]],
  ] as const) {
    drag(map(), corner[0], corner[1]);
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab" });
      button(name).focus();
    });
    const { top } = button(name).getBoundingClientRect();
    assert.ok(top >= fixedBottom, `${name} の吹き出しの上端が y=${top}`);
  }
});

test("マウスで吹き出しを押した瞬間の focus では、地図は動かない", async () => {
  await openFloor();
  // 最初の位置では、POKER の卓は右の端で切れている。
  const bubble = button("POKER");
  assert.ok(bubble.getBoundingClientRect().right > size.width);
  down(bubble);
  fireEvent.mouseDown(bubble);
  await act(async () => bubble.focus());
  assertOffset(-500, -290);
  up(bubble, 0, 0);
  fireEvent.mouseUp(bubble);
  fireEvent.click(bubble);
  assertOffset(-500, -290);
  assert.ok(screen.getByRole("dialog", { name: "POKER" }));
});

test("画面の大きさが変わっても、部屋の外を出さない", async () => {
  await openFloor();
  drag(map(), -5000, -5000);
  assertOffset(-1000, -750);
  // 縦に広がると、下の端に合わせて戻る(地図 2600×1650、画面の高さ 1200)。
  await resize(1600, 1200);
  assertOffset(-1000, -450);
  // 部屋より横に広い画面では、左右の中央に置く。
  await resize(3200, 1000);
  assert.ok(mapSize().width < 3200);
  const wide = offset();
  assert.ok(Math.abs(wide.x - (3200 - mapSize().width) / 2) < 0.5, `横の位置 ${wide.x}`);
  assert.ok(wide.y <= 0 && wide.y >= 1000 - mapSize().height, `縦の位置 ${wide.y}`);
  // 部屋より縦に長い画面では、上下の中央に置く(地図 1300×825)。
  await resize(800, 1000);
  const tall = offset();
  assert.ok(Math.abs(tall.y - 87.5) < 0.5, `縦の位置 ${tall.y}`);
  assert.ok(tall.x <= 0 && tall.x >= 800 - 1300, `横の位置 ${tall.x}`);
});

test("少し揺れただけの押し方では、地図は動かず説明画面が開く。ドラッグの後でも、次に押すと開く", async () => {
  await openFloor();
  const bubble = button("ROULETTE");
  down(bubble);
  move(bubble, 3, 0);
  up(bubble, 3, 0);
  fireEvent.click(bubble);
  assert.ok(screen.getByRole("dialog", { name: "ROULETTE" }));
  assertOffset(-500, -290);
  press(button("閉じる"));
  // click が出ないまま終わるドラッグ(吹き出しの外で離した場合)。
  drag(map(), -100, -60);
  press(button("ROULETTE"));
  assert.ok(screen.getByRole("dialog", { name: "ROULETTE" }));
  press(button("閉じる"));
  // 吹き出しの上で離して、click が止められたドラッグの後。
  drag(button("ROULETTE"), 100, 60);
  fireEvent.click(button("ROULETTE"));
  press(button("ROULETTE"));
  assert.ok(screen.getByRole("dialog", { name: "ROULETTE" }));
});

test("見出し、「中央に戻る」、案内の文は、地図と一緒に動かない", async () => {
  await openFloor();
  const fixed = [
    screen.getByRole("heading", { name: "CASINO MAP" }),
    button("中央に戻る"),
    screen.getByText("ドラッグで地図を動かせます"),
    button("ルーム情報"),
    button("退出"),
  ];
  const transforms = () =>
    fixed.map((element) => {
      const chain: string[] = [];
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        chain.push(node.style.transform + node.style.translate + node.style.left + node.style.top);
      }
      return chain.join("|");
    });
  const before = transforms();
  drag(map(), -100, -60);
  assertOffset(-600, -350);
  for (const element of fixed) assert.ok(!map().contains(element), element.textContent ?? "");
  assert.deepEqual(transforms(), before);
});
