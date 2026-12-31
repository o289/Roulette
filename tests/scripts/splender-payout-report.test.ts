import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { presentPayout } from "../../src/games/splender-roulette/payout-report.ts";

function screen({ status = "ready" as "ready" | "error", hidden = false } = {}) {
  const log: string[] = [];
  let isHidden = hidden;
  let listener = () => {};
  let finish = () => {};
  let fail = () => {};
  const playing = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = () => reject(new Error("演出の失敗"));
  });
  const stop = presentPayout({
    status,
    hidden: () => isHidden,
    watchHidden: (next) => {
      listener = next;
      return () => (listener = () => {});
    },
    play: () => {
      log.push("再生");
      return playing;
    },
    cancel: () => log.push("中止"),
    report: () => log.push("終わりを送る"),
  });
  return {
    log,
    stop,
    async finish() {
      finish();
      await new Promise((resolve) => setImmediate(resolve));
    },
    async fail() {
      fail();
      await new Promise((resolve) => setImmediate(resolve));
    },
    hide() {
      isHidden = true;
      listener();
    },
  };
}

const reports = (log: string[]) => log.filter((entry) => entry === "終わりを送る").length;

test("SPLENDERの画面は、配当の演出が終わってから、終わりを1回だけ送る", async () => {
  const view = screen();
  assert.deepEqual(view.log, ["再生"]);
  await view.finish();
  view.hide();
  assert.equal(reports(view.log), 1);
});

test("SPLENDERの画面は、裏のタブでは、配当の演出を再生せずに終わりを送る", () => {
  assert.deepEqual(screen({ hidden: true }).log, ["終わりを送る"]);
});

test("SPLENDERの画面は、配当の演出中に裏のタブになると、終わりを送って演出を止める", async () => {
  const view = screen();
  view.hide();
  await view.finish();
  assert.deepEqual(view.log, ["再生", "終わりを送る", "中止"]);
});

test("SPLENDERの画面は、3Dの卓を表示できない時、終わりをすぐに送る", () => {
  assert.deepEqual(screen({ status: "error" }).log, ["終わりを送る"]);
});

test("SPLENDERの画面は、配当の演出が失敗しても、終わりを送る", async () => {
  const view = screen();
  await view.fail();
  assert.equal(reports(view.log), 1);
});

test("SPLENDERの画面は、段階が変わって演出を止めた時は、終わりを送らない", async () => {
  const view = screen();
  view.stop();
  await view.finish();
  assert.deepEqual(view.log, ["再生", "中止"]);
});
