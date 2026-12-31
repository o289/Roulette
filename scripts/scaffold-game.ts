import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Change = { file: string; contents: string; before?: string };
const root = path.resolve(import.meta.dirname, "..");

const catalogPath = "shared/casino-games.ts";
const screensPath = "src/app/casino-game-screens.ts";
const enginesPath = "server/core/casino-games/registry.ts";
const bindingNamesPath = "server/prod/dedicated-room-names.ts";
const workerPath = "server/prod/worker.ts";
const wranglerPath = "server/prod/wrangler.jsonc";

function insert(source: string, marker: string, entry: string): string {
  if (!source.includes(marker) || source.indexOf(marker) !== source.lastIndexOf(marker))
    throw new Error(`ゲーム登録先のマーカーが一つではありません: ${marker}`);
  return source.replace(marker, () => `${entry}\n${marker}`);
}

/** wrangler.jsonc に、専用の部屋の binding と、今ある最大の次の番号の migration を足す。 */
function addToWrangler(source: string, binding: string, className: string): string {
  const tags = [...source.matchAll(/"tag"\s*:\s*"v(\d+)"/g)].map((match) => Number(match[1]));
  const tag = `v${Math.max(0, ...tags) + 1}`;
  return insert(
    insert(
      source,
      "      // scaffold:game-bindings",
      `      { "name": "${binding}", "class_name": "${className}" },`,
    ),
    "    // scaffold:game-migrations",
    `    { "tag": "${tag}", "new_sqlite_classes": ["${className}"] },`,
  );
}

async function info(file: string) {
  try {
    return await lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function scaffoldGame(
  project: string,
  id: string,
  move: typeof rename = rename,
): Promise<readonly string[]> {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id))
    throw new Error("ゲームIDは小文字ケバブケースで指定してください");

  const lock = path.join(project, ".scaffold-game.lock");
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error("別のゲーム雛形を生成中です", { cause: error });
  }
  try {
    const screenFile = `src/games/${id}/room.tsx`;
    const engineFile = `server/core/games/${id}/engine.ts`;
    const npcFile = `server/core/games/${id}/npc.ts`;
    const roomFile = `server/core/games/${id}/room.ts`;
    const roomObjectFile = `server/prod/${id}-room-object.ts`;
    const readProject = (file: string) => readFile(path.join(project, file), "utf8");
    const readTemplate = (file: string) =>
      readFile(new URL(`./template/game/${file}.template`, import.meta.url), "utf8");
    const [catalog, screens, engines, bindingNames, worker, wrangler] = await Promise.all(
      [catalogPath, screensPath, enginesPath, bindingNamesPath, workerPath, wranglerPath].map(
        readProject,
      ),
    );
    const [screenTemplate, engineTemplate, npcTemplate, roomTemplate, roomObjectTemplate] =
      await Promise.all(
        ["room.tsx", "engine.ts", "npc.ts", "dedicated-room.ts", "room-object.ts"].map(
          readTemplate,
        ),
      );
    const entry = new RegExp(`^\\s*(?:"${id}"|'${id}'|${id})\\s*:`, "m");
    if (entry.test(screens!) || entry.test(engines!))
      throw new Error(`ゲームIDは既に画面またはサーバーに登録されています: ${id}`);
    for (const file of [screenFile, engineFile, npcFile, roomFile, roomObjectFile]) {
      if (await info(path.join(project, file))) throw new Error(`生成先が既に存在します: ${file}`);
    }

    const name = id.replaceAll("-", " ").toUpperCase();
    const pascal = id
      .split("-")
      .map((part) => part[0]!.toUpperCase() + part.slice(1))
      .join("");
    const screenBinding = `view_${id.replaceAll("-", "_")}`;
    const engineBinding = `engine_${id.replaceAll("-", "_")}`;
    const roomBinding = `room_${id.replaceAll("-", "_")}`;
    const namespaceBinding = `${id.replaceAll("-", "_").toUpperCase()}_ROOMS`;
    const render = (template: string) =>
      template
        .replaceAll("{{Pascal}}", pascal)
        .replaceAll("{{id}}", id)
        .replaceAll("{{name}}", name);

    const catalogHasGame = new RegExp(`\\bid\\s*:\\s*["']${id}["']`).test(catalog!);
    const nextCatalog = catalogHasGame
      ? catalog!
      : insert(
          catalog!,
          "  // scaffold:game-drafts",
          `  { id: "${id}", name: "${name}", enterable: false, status: "COMING SOON" },`,
        );
    const nextScreens = insert(
      insert(
        screens!,
        "// scaffold:game-screen-imports",
        `import { ${pascal}Game as ${screenBinding} } from "../games/${id}/room.tsx";`,
      ),
      "  // scaffold:game-screens",
      `  "${id}": { View: ${screenBinding} },`,
    );
    const nextEngines = insert(
      insert(
        insert(
          engines!,
          "// scaffold:game-engine-imports",
          [
            `import { create${pascal}GameRoom as ${engineBinding} } from "../games/${id}/engine.ts";`,
            `import { create${pascal}Room as ${roomBinding} } from "../games/${id}/room.ts";`,
          ].join("\n"),
        ),
        "  // scaffold:dedicated-rooms",
        `  "${id}": ${roomBinding},`,
      ),
      "    // scaffold:game-engines",
      `    "${id}": dedicated["${id}"] && ${engineBinding}(dedicated["${id}"]),`,
    );
    const nextBindingNames = insert(
      bindingNames!,
      "  // scaffold:dedicated-room-bindings",
      `  "${id}": "${namespaceBinding}",`,
    );
    const nextWorker = insert(
      worker!,
      "// scaffold:game-room-exports",
      `export { ${pascal}Room } from "./${id}-room-object.ts";`,
    );
    const nextWrangler = addToWrangler(wrangler!, namespaceBinding, `${pascal}Room`);
    const changes: Change[] = [
      { file: screenFile, contents: render(screenTemplate!) },
      { file: engineFile, contents: render(engineTemplate!) },
      { file: npcFile, contents: render(npcTemplate!) },
      { file: roomFile, contents: render(roomTemplate!) },
      { file: roomObjectFile, contents: render(roomObjectTemplate!) },
      { file: screensPath, contents: nextScreens, before: screens },
      { file: enginesPath, contents: nextEngines, before: engines },
      { file: bindingNamesPath, contents: nextBindingNames, before: bindingNames },
      { file: workerPath, contents: nextWorker, before: worker },
      { file: wranglerPath, contents: nextWrangler, before: wrangler },
    ];
    if (!catalogHasGame)
      changes.push({ file: catalogPath, contents: nextCatalog, before: catalog });

    // ほかの生成先は、下の2つのフォルダか、今ある server/prod。戻り値は、画面と開始の受付の2つ。
    const outputs = [screenFile, engineFile];
    const directories = outputs.map((file) => path.dirname(path.join(project, file)));
    for (const directory of directories) {
      const directoryInfo = await info(directory);
      if (directoryInfo && !directoryInfo.isDirectory())
        throw new Error(
          `生成先の親がディレクトリではありません: ${path.relative(project, directory)}`,
        );
    }

    const staging = await mkdtemp(path.join(project, ".scaffold-game-"));
    try {
      const staged = await Promise.all(
        changes.map(async (change, index) => {
          const next = path.join(staging, `next-${index}`);
          const backup = path.join(staging, `backup-${index}`);
          const destination = path.join(project, change.file);
          const mode = (await info(destination))?.mode;
          await writeFile(next, change.contents, { mode });
          if (change.before !== undefined) await writeFile(backup, change.before, { mode });
          return { ...change, destination, next, backup };
        }),
      );
      const madeDirectories: string[] = [];
      const installed: typeof staged = [];
      try {
        for (const directory of directories) {
          if (await info(directory)) continue;
          await mkdir(directory);
          madeDirectories.push(directory);
        }
        for (const change of staged) {
          if (change.before === undefined) await link(change.next, change.destination);
          else await move(change.next, change.destination);
          installed.push(change);
        }
      } catch (error) {
        const rollbackErrors: unknown[] = [];
        for (const change of installed.reverse()) {
          try {
            if (change.before === undefined) await unlink(change.destination);
            else await rename(change.backup, change.destination);
          } catch (rollbackError) {
            rollbackErrors.push(rollbackError);
          }
        }
        for (const directory of madeDirectories.reverse()) {
          try {
            await rmdir(directory);
          } catch (rollbackError) {
            rollbackErrors.push(rollbackError);
          }
        }
        if (rollbackErrors.length)
          throw new AggregateError(
            [error, ...rollbackErrors],
            "ゲーム雛形生成と書き戻しに失敗しました",
          );
        throw error;
      }
      return outputs;
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    await rmdir(lock);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, ...extra] = process.argv.slice(2);
  if (!id || extra.length) throw new Error("使い方: npm run scaffold:game -- <id>");
  const files = await scaffoldGame(root, id);
  const others = [
    `server/core/games/${id}/npc.ts`,
    `server/core/games/${id}/room.ts`,
    `server/prod/${id}-room-object.ts`,
  ];
  console.log(`生成しました: ${[...files, ...others].join(", ")}`);
}
