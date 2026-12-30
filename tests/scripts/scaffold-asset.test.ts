import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "vite-plus/test";
import { scaffoldAsset } from "../../scripts/scaffold-asset.ts";

const project = path.resolve(import.meta.dirname, "../..");
const registry = "src/app/dev-lab/asset-registry.ts";
const catalog = "src/app/dev-lab/lab-catalog.ts";
const views = "src/app/dev-lab/lab-demos.tsx";
const registries = [registry, catalog, views];

async function fixture(context: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), "roulette-asset-scaffold-"));
  context.onTestFinished(() => rm(root, { recursive: true, force: true }));
  for (const file of registries) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), await readFile(path.join(project, file)));
  }
  await mkdir(path.join(root, "tests/scripts"), { recursive: true });
  return root;
}

const read = (root: string, file: string) => readFile(path.join(root, file), "utf8");
const snapshot = (root: string) => Promise.all(registries.map((file) => read(root, file)));
const files = async (root: string) => (await readdir(root, { recursive: true })).sort();

/** エラーになり、何も作られず、何も変わらないことを確かめる。 */
async function assertRejected(root: string, args: readonly string[], message: RegExp) {
  const before = [await files(root), await snapshot(root)];
  await assert.rejects(scaffoldAsset(root, ...(args as [string, string, string])), message);
  assert.deepEqual([await files(root), await snapshot(root)], before);
}

test("ゲームIDを指定しないと、エラーになり何も作られない", async (context) => {
  await assertRejected(await fixture(context), ["", "ui", "chip-help"], /ゲームID/);
});

test("devlab に欄がないゲームIDは、エラーになり何も作られない", async (context) => {
  const root = await fixture(context);
  await assertRejected(root, ["craps", "ui", "chip-help"], /ゲームID/);
  await assertRejected(root, ["unknown", "ui", "chip-help"], /ゲームID/);
});

test("未知の種類や、ケバブケースでない名前は、エラーになり何も作られない", async (context) => {
  const root = await fixture(context);
  await assertRejected(root, ["roulette", "sound", "chip-help"], /種類/);
  for (const name of ["", "ChipHelp", "chip_help", "../chip", "チップ"])
    await assertRejected(root, ["roulette", "ui", name], /名前/);
});

for (const [game, helper] of [
  ["roulette", "roulette"],
  ["splender-roulette", "splender"],
  ["grand-seven", 'entry("grand-seven")'],
] as const) {
  test(`${game} を指定すると、デモとテストができ、登録表・カタログ・表示に差し込まれる`, async (context) => {
    const root = await fixture(context);
    const outputs = await scaffoldAsset(root, game, "effect", "chip-help");
    const demo = `src/app/dev-lab/demos/${game}/chip-help.tsx`;
    assert.deepEqual(outputs, [demo, `tests/scripts/${game}-chip-help.test.ts`]);
    for (const file of outputs) await access(path.join(root, file));
    assert.match(await read(root, demo), /export default function ChipHelpDemo/);
    assert.match(await read(root, demo), /<LabControls>/);
    assert.ok(
      (await read(root, registry)).includes(
        `${helper}("chip-help", "effect", "chip-help", ["${demo}"], "chip-help"),`,
      ),
    );
    // カタログと表示は、指定したゲームの欄に入る。
    for (const [file, marker, line] of [
      [catalog, `// scaffold:asset-catalog:${game}`, `button("chip-help"),`],
      [views, `// scaffold:asset-view:${game}`, `"chip-help": lazy(`],
    ] as const) {
      const text = await read(root, file);
      const added = text.indexOf(line);
      assert.ok(added >= 0 && added < text.indexOf(marker), `${file} の ${game} の欄にない`);
      assert.ok(!text.slice(added, text.indexOf(marker)).includes("// scaffold:"));
    }
  });
}

test("同じ名前でもう一度実行すると、別のゲームでもエラーになり、ファイルが壊れない", async (context) => {
  const root = await fixture(context);
  await scaffoldAsset(root, "roulette", "ui", "chip-help");
  await assertRejected(root, ["roulette", "ui", "chip-help"], /すでに/);
  await assertRejected(root, ["splender-roulette", "ui", "chip-help"], /すでに/);
});

test("差し込み先のマーカーがないと、エラーになり何も作られない", async (context) => {
  const root = await fixture(context);
  await writeFile(path.join(root, views), "// マーカーなし\n");
  await assertRejected(root, ["roulette", "ui", "chip-help"], /マーカー/);
});

test("grand-seven で作った名前は、roulette でも断られる", async (context) => {
  const root = await fixture(context);
  await scaffoldAsset(root, "grand-seven", "ui", "chip-help");
  await assertRejected(root, ["roulette", "ui", "chip-help"], /すでに/);
});
