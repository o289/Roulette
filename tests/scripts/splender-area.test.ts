import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";

// 時刻は端末の時計(地域の時刻)で読む。協定世界時と取り違えると分かるように、時差のある地域にする。
beforeEach(() => {
  vi.stubEnv("TZ", "Asia/Tokyo");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** 端末の時計がその時刻の時の景色。 */
async function areaAt(hour: number, minute: number, second = 0) {
  const { splenderAreaAt } = await import("../../src/games/splender-roulette/splender-area.ts");
  const time = new Date(2027, 0, 1, hour, minute, second);
  assert.equal(time.getTimezoneOffset(), -540, "時差のある地域になっていない");
  return splenderAreaAt(time);
}

async function assertArea(times: [number, number, number?][], expected: string) {
  for (const [hour, minute, second] of times)
    assert.equal(
      await areaAt(hour, minute, second),
      expected,
      `${hour}:${String(minute).padStart(2, "0")} の景色`,
    );
}

test("端末の時刻が6:00から16:59なら、昼の市場通りになる", async () => {
  await assertArea(
    [
      [6, 0],
      [12, 0],
      [16, 59, 59],
    ],
    "day",
  );
});

test("端末の時刻が17:00から18:59なら、夕暮れの隊商宿になる", async () => {
  await assertArea(
    [
      [17, 0],
      [18, 0],
      [18, 59, 59],
    ],
    "dusk",
  );
});

test("端末の時刻が19:00から翌5:59なら、夜のランタン市になる", async () => {
  await assertArea(
    [
      [19, 0],
      [23, 59, 59],
      [0, 0],
      [5, 59, 59],
    ],
    "night",
  );
});
