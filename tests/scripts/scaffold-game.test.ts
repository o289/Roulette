import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "vite-plus/test";
import { scaffoldGame } from "../../scripts/scaffold-game.ts";
import { parseJsonc } from "../helpers/parse-jsonc.ts";

const project = path.resolve(import.meta.dirname, "../..");
const catalog = "shared/casino-games.ts";
const screens = "src/app/casino-game-screens.ts";
const engines = "server/core/casino-games/registry.ts";
const registries = [catalog, screens, engines];
const bindingNames = "server/prod/dedicated-room-names.ts";
const entrance = "server/prod/worker.ts";
const wrangler = "server/prod/wrangler.jsonc";
const roomRegistries = [bindingNames, entrance, wrangler];

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "roulette-game-scaffold-"));
  // ゲームの定義は、モードの一覧を読み込む。定義を実際に読み込めるように、一緒に写す。
  await cp(path.join(project, "shared"), path.join(root, "shared"), { recursive: true });
  for (const file of [...registries, ...roomRegistries]) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), await readFile(path.join(project, file)));
  }
  await mkdir(path.join(root, "src/games"), { recursive: true });
  await mkdir(path.join(root, "server/core/games"), { recursive: true });
  return root;
}

const readFiles = (root: string, files: readonly string[]) =>
  Promise.all(files.map((file) => readFile(path.join(root, file), "utf8")));

test("新規ゲームをCOMING SOONにし、画面とエンジンの実装を両登録表につなぐ", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const files = await scaffoldGame(root, "test-wheel");
  const [screen, engine, catalogText, screensText, enginesText] = await readFiles(root, [
    ...files,
    ...registries,
  ]);
  assert.match(screen!, /export function TestWheelGame\(.*GameViewProps/s);
  assert.match(screen!, /type: "startSelectedGame", gameId: "test-wheel"/);
  assert.match(engine!, /export function createTestWheelGameRoom/);
  assert.match(catalogText!, /id: "test-wheel".+enterable: false, status: "COMING SOON"/);
  assert.match(screensText!, /"test-wheel": \{ View: view_test_wheel \}/);
  assert.match(
    enginesText!,
    /"test-wheel": dedicated\["test-wheel"\] && engine_test_wheel\(dedicated\["test-wheel"\]\)/,
  );
  const { CASINO_GAMES, CASINO_FLOOR_GAMES } = await import(
    pathToFileURL(path.join(root, catalog)).href
  );
  assert.equal(CASINO_GAMES.find(({ id }: { id: string }) => id === "test-wheel").enterable, false);
  assert.equal(CASINO_FLOOR_GAMES.length, 7);
});

test("既存のゲーム情報を再利用し、二度目は全ファイルを変更せずに拒否する", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const before = await readFile(path.join(root, catalog), "utf8");
  const outputs = await scaffoldGame(root, "blackjack");
  assert.equal(await readFile(path.join(root, catalog), "utf8"), before);
  const tracked = [...outputs, ...registries];
  const generated = await readFiles(root, tracked);
  await assert.rejects(scaffoldGame(root, "blackjack"), /既に画面またはサーバーに登録されています/);
  assert.deepEqual(await readFiles(root, tracked), generated);
});

test("最後の登録書き込みが失敗した場合に登録表と出力先を元に戻す", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const before = await readFiles(root, registries);
  const originalRoot = await readdir(root);
  await assert.rejects(
    scaffoldGame(root, "rollback-test", async (source, destination) => {
      if (destination === path.join(root, catalog)) throw new Error("書き込み試験のエラー");
      await rename(source, destination);
    }),
    /書き込み試験のエラー/,
  );
  assert.deepEqual(await readFiles(root, registries), before);
  assert.deepEqual(await readdir(path.join(root, "src/games")), []);
  assert.deepEqual(await readdir(path.join(root, "server/core/games")), []);
  assert.deepEqual(await readdir(root), originalRoot);
});

test("同じ作業ツリーで並行生成が一方の登録を上書きするのを防ぐ", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const result = await Promise.allSettled([
    scaffoldGame(root, "first-wheel"),
    scaffoldGame(root, "second-wheel"),
  ]);
  assert.equal(result.filter((entry) => entry.status === "fulfilled").length, 1);
  const failed = result.find((entry) => entry.status === "rejected");
  assert.match(String(failed?.reason), /別のゲーム雛形を生成中です/);
  assert.equal((await readdir(path.join(root, "src/games"))).length, 1);
  assert.equal((await readdir(path.join(root, "server/core/games"))).length, 1);
});

test("scaffold:game は、性格ごとの数値を書く npc.ts を作る", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  await scaffoldGame(root, "test-wheel");
  const file = path.join(root, "server/core/games/test-wheel/npc.ts");
  assert.match(await readFile(file, "utf8"), /satisfies Record<NpcPersonality,/);
  const { NPC_TRAITS } = await import(pathToFileURL(file).href);
  const { NPC_RISK_ORDER } = await import(
    pathToFileURL(path.join(root, "shared/games/common/npc.ts")).href
  );
  assert.deepEqual(Object.keys(NPC_TRAITS).sort(), [...NPC_RISK_ORDER].sort());
  const risks = NPC_RISK_ORDER.map((name: string) => NPC_TRAITS[name].risk);
  assert.deepEqual(
    risks,
    [...risks].sort((a, b) => a - b),
  );
  assert.equal(new Set(risks).size, risks.length);
});

const fakeScheduler = { now: () => 0, after: () => () => {}, every: () => () => {} };
const seed = { host: "red", members: [{ owner: "red", token: "red-token" }] };

/** 生成した部屋と登録表を実際に読み込めるように、サーバーの共通部分も写す。 */
async function copyServerCore(root: string) {
  await cp(path.join(project, "server/core"), path.join(root, "server/core"), { recursive: true });
}

const load = (root: string, file: string) => import(pathToFileURL(path.join(root, file)).href);

test("scaffold:game は、専用の部屋と本番の部屋のファイルを作る", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  await scaffoldGame(root, "test-wheel");
  const [room, roomObject] = await readFiles(root, [
    "server/core/games/test-wheel/room.ts",
    "server/prod/test-wheel-room-object.ts",
  ]);
  assert.match(room!, /export function createTestWheelRoom\b/);
  assert.match(room!, /export type TestWheelSeed\b/);
  assert.match(roomObject!, /export class TestWheelRoom\b/);
});

test("scaffold:game は、専用の部屋を、サーバーの表、binding名の表、worker.ts の export に登録する", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  await copyServerCore(root);
  await scaffoldGame(root, "test-wheel");
  const { DEDICATED_ROOMS, dedicatedGameAt } = await load(root, engines);
  assert.ok("splender-roulette" in DEDICATED_ROOMS);
  assert.ok("test-wheel" in DEDICATED_ROOMS, "サーバーの表にない");
  assert.equal(dedicatedGameAt("test-wheel"), "test-wheel");
  assert.equal(DEDICATED_ROOMS["test-wheel"](seed, fakeScheduler).getPhase(), "waiting");
  const { DEDICATED_ROOM_BINDINGS } = await load(root, bindingNames);
  assert.equal(DEDICATED_ROOM_BINDINGS["splender-roulette"], "SPLENDER_ROOMS");
  assert.equal(DEDICATED_ROOM_BINDINGS["test-wheel"], "TEST_WHEEL_ROOMS");
  assert.match(
    await readFile(path.join(root, entrance), "utf8"),
    /^export \{ TestWheelRoom \} from "\.\/test-wheel-room-object\.ts";$/m,
  );
});

test("scaffold:game は、wrangler.jsonc に binding と次の番号の migration を足す", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const before = parseJsonc(await readFile(path.join(root, wrangler), "utf8"));
  const last = Math.max(...before.migrations.map(({ tag }: { tag: string }) => +tag.slice(1)));
  await scaffoldGame(root, "test-wheel");
  const after = parseJsonc(await readFile(path.join(root, wrangler), "utf8"));
  assert.deepEqual(after.durable_objects.bindings, [
    ...before.durable_objects.bindings,
    { name: "TEST_WHEEL_ROOMS", class_name: "TestWheelRoom" },
  ]);
  assert.deepEqual(after.migrations, [
    ...before.migrations,
    { tag: `v${last + 1}`, new_sqlite_classes: ["TestWheelRoom"] },
  ]);
});

test("ひな形の専用の部屋は、開始せず、共通の部屋へ戻れる段階にある", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  await copyServerCore(root);
  await scaffoldGame(root, "test-wheel");
  const { createTestWheelRoom } = await load(root, "server/core/games/test-wheel/room.ts");
  const { canReturnFromPhase } = await load(root, "server/core/casino-games/game-room.ts");
  const room = createTestWheelRoom(seed, fakeScheduler);
  assert.equal(room.startFromCommon(), false);
  assert.equal(room.getPhase(), "waiting");
  assert.equal(canReturnFromPhase(room.getPhase()), true);
  room.dispose();
});

test("wrangler.jsonc の書き込みに失敗すると、作ったファイルと登録が全部元に戻る", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const tracked = [...registries, ...roomRegistries];
  const listing = async () => (await readdir(root, { recursive: true })).sort();
  const before = [await readFiles(root, tracked), await listing()];
  await assert.rejects(
    scaffoldGame(root, "rollback-test", async (source, destination) => {
      if (destination === path.join(root, wrangler)) throw new Error("書き込み試験のエラー");
      await rename(source, destination);
    }),
    /書き込み試験のエラー/,
  );
  assert.deepEqual([await readFiles(root, tracked), await listing()], before);
});

test("ひな形の開始の受付は、開始せず、戻る確認と片付けを専用の部屋へ渡す", async (context) => {
  const root = await fixture();
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  await scaffoldGame(root, "test-wheel");
  const { createTestWheelGameRoom } = await load(root, "server/core/games/test-wheel/engine.ts");
  const calls: string[] = [];
  let returnable = false;
  const room = createTestWheelGameRoom({
    start: () => void calls.push("start"),
    canReturn: () => {
      calls.push("canReturn");
      return returnable;
    },
    reset: () => void calls.push("reset"),
  });
  assert.equal(await room.start({ host: "red", members: seed.members }), false);
  assert.deepEqual(calls, []);
  assert.equal(await room.canReturn(), false);
  returnable = true;
  assert.equal(await room.canReturn(), true);
  await room.reset();
  assert.deepEqual(calls, ["canReturn", "canReturn", "reset"]);
});
