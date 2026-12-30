import { access, mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** devlab に欄があるゲームと、登録表の書き込みに使う関数の名前。 */
const GAMES = {
  roulette: "roulette",
  "splender-roulette": "splender",
  // 生成するまで使わない関数は作れない(型チェックで失敗する)ので、その場で作る形で書く。
  "grand-seven": 'entry("grand-seven")',
} as const;
const KINDS = ["3d", "effect", "ui", "state"] as const;

const registryPath = "src/app/dev-lab/asset-registry.ts";
const catalogPath = "src/app/dev-lab/lab-catalog.ts";
const viewsPath = "src/app/dev-lab/lab-demos.tsx";

const USAGE = "使い方: npm run scaffold:asset -- <ゲームID> <種類> <名前>";

/** マーカーの行の直前に、同じ字下げで1行を足す。 */
function insert(source: string, marker: string, line: string): string {
  const lines = source.split("\n");
  const found = lines.flatMap((text, index) => (text.trim() === marker ? [index] : []));
  if (found.length !== 1) throw new Error(`差し込み先のマーカーが一つではありません: ${marker}`);
  const indent = lines[found[0]!]!.match(/^\s*/)![0];
  lines.splice(found[0]!, 0, `${indent}${line}`);
  return lines.join("\n");
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

export async function scaffoldAsset(
  project: string,
  game: string,
  kind: string,
  name: string,
): Promise<readonly string[]> {
  if (!Object.hasOwn(GAMES, game))
    throw new Error(
      `ゲームIDは ${Object.keys(GAMES).join("、")} のいずれかを指定してください。${USAGE}`,
    );
  if (!(KINDS as readonly string[]).includes(kind))
    throw new Error(`種類は ${KINDS.join(" | ")} を指定してください。${USAGE}`);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name))
    throw new Error(`名前は小文字ケバブケースで指定してください。${USAGE}`);

  const demoFile = `src/app/dev-lab/demos/${game}/${name}.tsx`;
  const testFile = `tests/scripts/${game}-${name}.test.ts`;
  const readProject = (file: string) => readFile(path.join(project, file), "utf8");
  const [registry, catalog, views] = await Promise.all(
    [registryPath, catalogPath, viewsPath].map(readProject),
  );
  // 名前は登録表の id なので、ゲームが違っても重複できない。
  if (
    new RegExp(`(?:roulette|splender|state|view|entry\\("[a-z0-9-]+"\\))\\(\\s*"${name}"`).test(
      registry!,
    ) ||
    (await exists(path.join(project, demoFile))) ||
    (await exists(path.join(project, testFile)))
  )
    throw new Error(`同じ名前がすでにあります: ${name}`);

  const pascal = name
    .split("-")
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("");
  const render = async (template: string) =>
    (await readFile(new URL(`./template/asset/${template}.template`, import.meta.url), "utf8"))
      .replaceAll("{{Pascal}}", pascal)
      .replaceAll("{{game}}", game)
      .replaceAll("{{name}}", name);

  const helper = GAMES[game as keyof typeof GAMES];
  // 書き込む前に、すべての内容を作る。マーカーがなければ、ここで止まる。
  const updates = [
    {
      file: registryPath,
      before: registry!,
      after: insert(
        registry!,
        "// scaffold:asset-registry",
        `${helper}("${name}", "${kind}", "${name}", ["${demoFile}"], "${name}"),`,
      ),
    },
    {
      file: catalogPath,
      before: catalog!,
      after: insert(catalog!, `// scaffold:asset-catalog:${game}`, `button("${name}"),`),
    },
    {
      file: viewsPath,
      before: views!,
      after: insert(
        views!,
        `// scaffold:asset-view:${game}`,
        `"${name}": lazy(() => import("./demos/${game}/${name}.tsx")),`,
      ),
    },
  ];
  const creates = [
    { file: demoFile, contents: await render("demo.tsx") },
    { file: testFile, contents: await render("test.ts") },
  ];

  const written: string[] = [];
  const madeDirectories: string[] = [];
  try {
    for (const { file, contents } of creates) {
      const made = await mkdir(path.dirname(path.join(project, file)), { recursive: true });
      if (made) madeDirectories.push(made);
      await writeFile(path.join(project, file), contents, { flag: "wx" });
      written.push(file);
    }
    for (const { file, after } of updates) await writeFile(path.join(project, file), after);
  } catch (error) {
    for (const { file, before } of updates) await writeFile(path.join(project, file), before);
    for (const file of written) await rm(path.join(project, file), { force: true });
    for (const directory of madeDirectories.reverse()) await rmdir(directory).catch(() => {});
    throw error;
  }
  return creates.map(({ file }) => file);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [game = "", kind = "", name = "", ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error(USAGE);
  const root = path.resolve(import.meta.dirname, "..");
  const outputs = await scaffoldAsset(root, game, kind, name);
  console.log(`生成しました: ${outputs.join(", ")}
次にやること:
1. アセットの本体を作り、${outputs[0]} で表示する。
2. ${registryPath} の「${name}」の source を、本体のファイルに書き換える。
3. 表示名を日本語にする場合は、登録表、${catalogPath}、${viewsPath} を同じ名前に直す。
4. npm run typecheck と npm run test:scaffold を実行する。`);
}
