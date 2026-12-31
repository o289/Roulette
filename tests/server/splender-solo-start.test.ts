// SPLENDER ROULETTEは、人が1人でもNPCを含めて2人以上なら開始できる。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createSplenderGameRoom } from "../../server/core/games/splender-roulette/common-room.ts";
import {
  createSplenderRoom,
  newSplenderRoomFromSeed,
} from "../../server/core/games/splender-roulette/room.ts";
import { SplenderRouletteRoom } from "../../server/prod/splender-room-object.ts";
import { type SplenderRoomSeed } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

type StartInput = Parameters<ReturnType<typeof createSplenderGameRoom>["start"]>[0];

const solo = (npc: boolean) =>
  ({
    host: "red",
    members: [{ owner: "red", token: "host-token" }],
    npcs: npc ? { blue: { preference: "random" } } : {},
  }) as unknown as StartInput;

/** ホスト1人で開始を頼み、専用卓へ渡された内容を返す。 */
async function startAlone(npc: boolean) {
  let seed: SplenderRoomSeed | undefined;
  const common = createSplenderGameRoom({
    start: (value) => void (seed = value),
    canReturn: () => true,
    reset: () => {},
  });
  const started = await common.start(solo(npc));
  return { started, seed };
}

/** 本番の専用卓へ開始を頼み、応答の番号を返す。確認の後は卓を片付ける。 */
async function startProd(seed: SplenderRoomSeed) {
  const context = {
    storage: {
      get: async () => undefined,
      put: async () => {},
      setAlarm: async () => {},
      deleteAlarm: async () => {},
      delete: async () => {},
    },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => run(),
  };
  const room = new SplenderRouletteRoom(context as never);
  const request = (path: string) =>
    room.fetch({ url: `https://x${path}`, method: "POST", json: async () => seed } as never);
  const { status } = await request("/start");
  await request("/reset");
  return status;
}

test("SPLENDER: 人が1人でも、NPCが1人いれば開始できる", async () => {
  const { started, seed } = await startAlone(true);
  assert.equal(started, true);
  assert.equal(await startProd(seed!), 204);
});

test("SPLENDER: 人が1人でNPCがいないと、開始できない", async () => {
  const { started, seed } = await startAlone(false);
  assert.equal(started, false);
  assert.equal(seed, undefined);
  const alone: SplenderRoomSeed = {
    host: "red",
    members: [{ id: "red", token: "host-token", name: "ホスト" }],
    settings: defaultSplenderSettings(),
  };
  assert.equal(await startProd(alone), 400);
});

test("SPLENDER: 人1人とNPCの試合で、BETから次の手番まで進む", async () => {
  const { seed } = await startAlone(true);
  assert.ok(seed, "人1人とNPCで開始できる");
  const clock = createVirtualScheduler();
  const checkpoint = newSplenderRoomFromSeed(seed);
  const room = createSplenderRoom(
    checkpoint,
    clock.scheduler,
    () => {},
    () => 0.42,
  );
  assert.equal(room.startFromCommon(), true);
  assert.equal(checkpoint.match?.players.length, 2);
  const phase = () => checkpoint.match?.phase;
  assert.equal(phase(), "betting");
  for (let count = 0, idle = 0; count < 6000 && idle < 500 && phase() !== "choosing"; count++) {
    if (await clock.step()) {
      idle = 0;
      continue;
    }
    // タイマーがない間は、物理演算の初期化(非同期)を、実時間で待つ。
    idle++;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(phase(), "choosing");
  assert.ok(checkpoint.match?.active);
  room.dispose();
});
