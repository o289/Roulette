import { lstat, mkdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const id = process.argv[2];
if (!id || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id))
  throw new Error("ゲームIDは小文字ケバブケースで指定してください");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const catalogPath = path.join(root, "shared/casino-games.ts");
const catalog = await readFile(catalogPath, "utf8");
const displayName = id.split("-").join(" ").toUpperCase();
const nextCatalog = registerGame(catalog, id, displayName);

function registerGame(source: string, id: string, name: string): string {
  if (new RegExp("\\bid\\s*:\\s*['\\\"]" + id + "['\\\"]").test(source)) return source;
  const marker = "// scaffold:game-drafts";
  if (source.indexOf(marker) < 0 || source.indexOf(marker) !== source.lastIndexOf(marker))
    throw new Error("ゲーム登録先のマーカーを確認できません");
  return source.replace(marker, () => `{ id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, enterable: false },\n  ${marker}`);
}
const target = path.join(root, "src/game", id);
const engineTarget = path.join(root, "server/core/games", id);
const engineFile = path.join(engineTarget, "engine.ts");
const roomFile = path.join(target, "room.tsx");
for (const file of [engineFile, roomFile]) {
  const existing = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (existing) throw new Error(`生成先が既に存在します: ${file}`);
}
await mkdir(target, { recursive: false });
await mkdir(engineTarget, { recursive: true });
const pascal = id.split("-").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("");
const camel = id.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const render = (template: string) => template.replaceAll("{{Pascal}}", pascal).replaceAll("{{id}}", id);
const created: string[] = [];
try {
  await writeFile(engineFile, render(await readFile(new URL("./template/game/engine.ts.template", import.meta.url), "utf8")), { flag: "wx" });
  created.push(engineFile);
  await writeFile(roomFile, render((await readFile(new URL("./template/game/room.tsx.template", import.meta.url), "utf8")).replaceAll("{{camel}}", camel)), { flag: "wx" });
  created.push(roomFile);
  if (nextCatalog !== catalog) {
    const tmp = `${catalogPath}.scaffold-${crypto.randomUUID()}.tmp`;
    try {
      await writeFile(tmp, nextCatalog, { flag: "wx" });
      await rename(tmp, catalogPath);
    } finally {
      await rm(tmp, { force: true });
    }
  }
} catch (error) {
  await Promise.allSettled(created.map((file) => unlink(file)));
  throw error;
}
