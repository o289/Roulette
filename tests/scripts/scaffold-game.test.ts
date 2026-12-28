import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "vite-plus/test";
import { scaffoldGame } from "../../scripts/scaffold-game.ts";

const project = path.resolve(import.meta.dirname, "../..");
const catalog = "shared/casino-games.ts";
const screens = "src/app/casino-game-screens.ts";
const engines = "server/core/casino-games/registry.ts";
const registries = [catalog, screens, engines];

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "roulette-game-scaffold-"));
  // ゲームの定義は、モードの一覧を読み込む。定義を実際に読み込めるように、一緒に写す。
  await cp(path.join(project, "shared"), path.join(root, "shared"), { recursive: true });
  for (const file of registries) {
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
  assert.match(enginesText!, /"test-wheel": engine_test_wheel\(\)/);
  const { CASINO_GAMES, CASINO_FLOOR_GAMES } = await import(
    pathToFileURL(path.join(root, catalog)).href
  );
  assert.equal(CASINO_GAMES.find(({ id }: { id: string }) => id === "test-wheel").enterable, false);
  assert.equal(CASINO_FLOOR_GAMES.length, 6);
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
