// floor.settings を持たない公開前の保存を、本番の部屋で読み直すテスト(#246)。
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import type { ViewState as RoomSnapshot } from "./helpers/roulette-view.ts";
import rouletteWaiting from "./fixtures/pre-220/roulette-waiting.json" with { type: "json" };
import rouletteFinished from "./fixtures/pre-231/roulette-finished.json" with { type: "json" };
import { prodRoom } from "./helpers/prod-room.ts";

const TOKEN = "00000000-0000-4000-8000-000000000000";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2027-01-01T00:00:10Z"));
});
afterEach(() => void vi.useRealTimers());

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

async function reload(saved: unknown) {
  const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
  const host = await room.connect(TOKEN);
  return { room, host, state: () => latest(host.sent) };
}

/**
 * 待機中のルール設定を `room.settings` だけに持つ、公開前の形の保存。
 * 固定の古い保存(公開前の形の待機中の部屋)の、ルール設定と NPC だけを差し替える。
 */
async function oldWaitingSave(settings: GameSettings) {
  const saved = structuredClone(rouletteWaiting) as unknown as {
    state: {
      room: { phase: "waiting"; settings: GameSettings };
      floor: { settings?: unknown };
      npcs?: unknown;
    };
  };
  saved.state.room = { phase: "waiting", settings };
  delete saved.state.floor.settings;
  delete saved.state.npcs;
  return saved;
}

test("公開前の待機中の保存を読み直すと、フロアの設定に選んだ設定が出て、その設定で始まる", async () => {
  const simple = selectGameMode(undefined, SIMPLE);
  const settings = { ...simple, values: { ...simple.values, initialFunds: 2500 } } as GameSettings;
  const { room, host, state } = await reload(await oldWaitingSave(settings));
  assert.deepEqual(state().floor?.settings, settings);
  await room.connect();
  host.send({ type: "startGame", roundId: state().round.id });
  await vi.advanceTimersByTimeAsync(0);
  // 段階は、卓にも聞く。下の段階、設定、手持ちは、卓の知らせの値。
  assert.equal((await room.table.status()).phase, "playing");
  assert.equal(state().room?.phase, "playing");
  assert.deepEqual(state().room?.settings, settings);
  const held = Object.entries(state().held).reduce(
    (sum, [value, count]) => sum + Number(value) * count,
    0,
  );
  assert.equal(held, 2500);
});

test("公開前の練習の待機中の保存を読み直すと、NPCを足せない", async () => {
  const practice = selectGameMode(undefined, PRACTICE);
  const { host, state } = await reload(await oldWaitingSave(practice));
  assert.deepEqual(state().floor?.settings, practice);
  host.send({ type: "addNpc", roundId: state().round.id });
  assert.deepEqual(host.sent.at(-1), { type: "error", code: "rejected" });
  assert.equal(state().npcs, undefined);
});

test("公開前の形で保存した結果の画面の部屋を読み直すと、フロアの設定は保存していたSIMPLEになる", async () => {
  const { state } = await reload(rouletteFinished);
  assert.equal(state().room?.phase, "waiting");
  assert.deepEqual(state().floor?.settings, rouletteFinished.state.room.settings);
  assert.equal(rouletteFinished.state.room.settings.mode, "simple");
});

/** 公開前の形の保存で、SPLENDER への移動の途中か後の状態にする。 */
async function oldSaveTowardSplender(phase: "floor" | "game", settings: GameSettings) {
  const saved = await oldWaitingSave(settings);
  Object.assign(saved.state.floor, { phase, targetGameId: "splender-roulette" });
  return saved;
}

test("公開前の保存がSPLENDERの画面なら、ROULETTEの設定をフロアへ移さない", async () => {
  const simple = selectGameMode(undefined, SIMPLE);
  const { state } = await reload(await oldSaveTowardSplender("game", simple));
  assert.equal(state().floor?.settings, undefined);
});

test("公開前の保存がSPLENDERへの移動に失敗して地図にいるなら、ROULETTEの設定をフロアへ移す", async () => {
  const simple = selectGameMode(undefined, SIMPLE);
  const { state } = await reload(await oldSaveTowardSplender("floor", simple));
  assert.deepEqual(state().floor?.settings, simple);
});

test("フロアに設定がある保存は、読み直しても、古い試合の設定で上書きしない", async () => {
  const saved = await oldWaitingSave(selectGameMode(undefined, SIMPLE));
  const chosen = selectGameMode(undefined, PRACTICE);
  saved.state.floor.settings = chosen;
  const { state } = await reload(saved);
  assert.deepEqual(state().floor?.settings, chosen);
});
