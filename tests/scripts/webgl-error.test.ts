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

const load = (path: string) => server.ssrLoadModule(path);
const SCREEN = "/src/game/presentation/webgl-error/webgl-error.tsx";
const SUPPORT = "/src/game/scene/webgl-support.ts";
const BOOT = "/src/games/common/scene/scene-boot.ts";

async function renderGate(supported: boolean) {
  const { WebglGate } = await load(SCREEN);
  let started = false;
  const Children = () => {
    started = true;
    return createElement("p", null, "ロビー");
  };
  const html = renderToStaticMarkup(
    createElement(WebglGate, { check: () => supported }, createElement(Children)),
  );
  return { html, started };
}

test("WebGLが使えない時は、対処の手順と再読み込みボタンを表示する", async () => {
  const { html } = await renderGate(false);
  assert.match(html, /3D画面を表示できません/);
  assert.match(html, /ハードウェアアクセラレーション/);
  assert.match(html, /<button[^>]*>再読み込み<\/button>/);
});

test("WebGLが使えない時は、ロビーも部屋への再接続も始めない", async () => {
  assert.equal((await renderGate(false)).started, false);
});

test("WebGLが使える時は、今までどおりロビーへ進む", async () => {
  const { html, started } = await renderGate(true);
  assert.equal(started, true);
  assert.match(html, /ロビー/);
  assert.doesNotMatch(html, /3D画面/);
});

test("WebGLの確認に使った描画領域は、すぐに解放する", async () => {
  const { canUseWebgl } = await load(SUPPORT);
  let released = 0;
  const context = { getExtension: () => ({ loseContext: () => released++ }) };
  assert.equal(
    canUseWebgl(() => ({ getContext: () => context })),
    true,
  );
  assert.equal(released, 1);
  assert.equal(
    canUseWebgl(() => ({ getContext: () => null })),
    false,
  );
  assert.equal(
    canUseWebgl(() => {
      throw new Error("blocked");
    }),
    false,
  );
});

test("3D画面の作成がすぐ失敗しても、例外を外へ出さず失敗として伝える", async () => {
  const { bootScene } = await load(BOOT);
  const calls: string[] = [];
  const scene = bootScene(
    () => {
      throw new Error("no webgl");
    },
    { onReady: () => calls.push("ready"), onFailure: () => calls.push("failure") },
  );
  assert.equal(scene, null);
  assert.deepEqual(calls, ["failure"]);
});

test("3D画面の読み込みが途中で失敗した時も、失敗を伝える", async () => {
  const { bootScene } = await load(BOOT);
  const calls: string[] = [];
  bootScene(() => ({ ready: Promise.reject(new Error("load")) }), {
    onReady: () => calls.push("ready"),
    onFailure: () => calls.push("failure"),
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["failure"]);
});

test("同じ移動の準備中は、失敗の後に作り直しを繰り返さない", async () => {
  const { nextFloorAttempt } = await load(BOOT);
  const floor = { phase: "transitioning", transitionId: 3 };
  assert.equal(nextFloorAttempt(undefined, floor), 3);
  assert.equal(nextFloorAttempt(3, floor), null);
  assert.equal(nextFloorAttempt(3, { phase: "transitioning", transitionId: 4 }), 4);
  assert.equal(nextFloorAttempt(3, { phase: "floor", transitionId: 4 }), null);
});

test("3D画面が失われると中断を伝え、復旧すると解除する", async () => {
  const { watchContextLoss } = await load(SUPPORT);
  const canvas = new EventTarget();
  const seen: boolean[] = [];
  const stop = watchContextLoss(canvas, (interrupted: boolean) => seen.push(interrupted));
  canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  stop();
  canvas.dispatchEvent(new Event("webglcontextlost"));
  assert.deepEqual(seen, [true, false]);
});

test("中断中は、復旧を待つ案内と再読み込みボタンを表示する", async () => {
  const { WebglErrorScreen } = await load(SCREEN);
  const html = renderToStaticMarkup(createElement(WebglErrorScreen, { kind: "interrupted" }));
  assert.match(html, /3D画面が中断しました/);
  assert.match(html, /復旧しています/);
  assert.match(html, /再読み込み/);
});

test("入口には、重い時の対処を一言表示する", async () => {
  const { EntryView } = await load("/src/features/lobby/entry-view.tsx");
  const html = renderToStaticMarkup(
    createElement(EntryView, { onEnter() {}, invitedRoomId: null }),
  );
  assert.match(html, /動作が重い場合は、他のアプリやタブを閉じてください/);
});
