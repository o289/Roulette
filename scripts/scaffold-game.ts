import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const id = process.argv[2];
if (!id || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id))
  throw new Error("ゲームIDは小文字ケバブケースで指定してください");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "src/game", id);
await mkdir(target, { recursive: false });
const pascal = id.split("-").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("");
const camel = id.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const render = (template: string) => template.replaceAll("{{Pascal}}", pascal).replaceAll("{{id}}", id);
await writeFile(
  path.join(target, "game.ts"),
  render(await readFile(new URL("./template/game/engine.ts.template", import.meta.url), "utf8")),
);
await writeFile(
  path.join(target, "room.tsx"),
  render((await readFile(new URL("./template/game/room.tsx.template", import.meta.url), "utf8")).replaceAll("{{camel}}", camel)),
);
