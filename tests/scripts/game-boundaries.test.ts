import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";
import { CASINO_GAMES } from "../../shared/casino-games.ts";
import { GAME_MODES } from "../../shared/games/roulette/settings.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** `from "…"`、`import "…"`、`import("…")` の読み込み先。`import type` も含む。 */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)["']([^"']+)["']/g;

/** 中をゲームIDのフォルダに分けている場所。`common` は両ゲームで使う。 */
const GAME_ROOTS = ["src/games", "shared/games", "server/core/games"];

/** 全ゲームを知ってよい、登録表と起動の入口。 */
const REGISTRIES = ["src/app/casino-game-screens.ts", "server/core/casino-games/registry.ts"];
const ENTRIES = ["server/prod/worker.ts"];

/** 開発・確認用の画面。調べない。 */
const DEVELOPMENT = [
  "src/app/dev-lab/",
  "src/app/routes/dev-lab.tsx",
  "src/network/local-room.ts",
  "src/network/local-splender-room.ts",
  "src/network/pausable-scheduler.ts",
];

/** 共通のコードのうち、#201 で直すまでゲームを読んでよいファイル。増やさない。 */
const EXCEPTIONS = [
  "server/core/room/room-service.ts",
  "server/core/room/room-state.ts",
  "server/dev/vite-plugin.ts",
];

const list = (folder: string) =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(folder, name));

/** ゲームのID。フォルダから集めるので、ゲームを足してもテストは直さない。 */
const GAME_IDS = [
  ...new Set(
    GAME_ROOTS.flatMap((root) =>
      readdirSync(join(ROOT, root), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== "common")
        .map((entry) => entry.name),
    ),
  ),
];

/** ファイルを持つゲームのID。共通のコードなら undefined。 */
function gameOf(file: string): string | undefined {
  const root = GAME_ROOTS.find((folder) => file.startsWith(folder + "/"));
  if (root) {
    const [folder] = file.slice(root.length + 1).split("/");
    return folder === "common" ? undefined : folder;
  }
  // ゲームのフォルダの外にあるゲーム固有のファイルは、名前の先頭で分かる(例: splender-client.ts)。
  const name = basename(file).replace(/^parse-/, "");
  return GAME_IDS.find((id) => [id, id.split("-")[0]].some((word) => name.startsWith(word + "-")));
}

const PRODUCTION = ["src", "shared", "server"]
  .flatMap(list)
  .filter((file) => !DEVELOPMENT.some((path) => file.startsWith(path)));

/** ファイルが読み込んでいる、リポジトリ内のファイル。 */
const targets = (file: string) =>
  [...readFileSync(join(ROOT, file), "utf8").matchAll(SPECIFIER)]
    .map(([, spec]) => spec)
    .filter((spec) => spec.startsWith(".") || spec.startsWith("/"))
    // `/` で始まる指定は、ルートからの場所。
    .map((spec) => relative(ROOT, join(ROOT, spec.startsWith("/") ? "." : dirname(file), spec)));

/** files の読み込みのうち、forbidden に当たる所。「ファイル -> 読み込み先」。 */
const reads = (files: string[], forbidden: (file: string, target: string) => boolean) =>
  files.flatMap((file) =>
    targets(file)
      .filter((target) => forbidden(file, target))
      .map((target) => `${file} -> ${target}`),
  );

test("共通のコードは、ゲームのコードを読まない(型も含む)", () => {
  const common = PRODUCTION.filter(
    (file) => !gameOf(file) && ![...REGISTRIES, ...ENTRIES, ...EXCEPTIONS].includes(file),
  );
  assert.deepEqual(
    reads(common, (_, target) => gameOf(target) !== undefined),
    [],
  );
});

test("ゲームのコードは、別のゲームのコードと登録表を読まない(型も含む)", () => {
  // 例外は、承認された3件から増やさない(減らすのはよい)。
  const approved = ["room-service.ts", "room-state.ts", "vite-plugin.ts"];
  assert.deepEqual(
    EXCEPTIONS.filter((file) => !approved.includes(basename(file))),
    [],
  );
  const games = PRODUCTION.filter((file) => gameOf(file));
  assert.deepEqual(
    reads(games, (file, target) => {
      const other = gameOf(target);
      return REGISTRIES.includes(target) || (other !== undefined && other !== gameOf(file));
    }),
    [],
  );
});

/** コメントを除く。文字列の中の `//` は残す。 */
const withoutComments = (source: string) =>
  source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, text: string | undefined) => text ?? match.replace(/[^\n]/g, ""),
  );

test("共通のフォルダのコードに、ゲーム名・モード名が出てこない", () => {
  // `roulette` は、共通の盤やホイールの名前にも使うので、調べない。
  const ids = [
    ...CASINO_GAMES.map(({ id }) => id),
    ...GAME_IDS,
    ...GAME_MODES.map(({ id }) => id),
  ].filter((id) => id !== "roulette");
  // `splender-roulette` は、`splender` だけの名前も調べる。
  const words = ids.flatMap((id) =>
    id.endsWith("-roulette")
      ? [id.replace(/-roulette$/, "")]
      : [id.replace(/([a-z])([A-Z])/g, "$1-$2").replaceAll("-", "[-_ ]?")],
  );
  const pattern = new RegExp(words.join("|"), "i");
  const found = GAME_ROOTS.map((root) => `${root}/common`)
    .filter((folder) => readdirSync(join(ROOT, dirname(folder))).includes("common"))
    .flatMap(list)
    .flatMap((file) =>
      withoutComments(readFileSync(join(ROOT, file), "utf8"))
        .split("\n")
        .flatMap((line, index) =>
          pattern.test(line) ? [`${file}:${index + 1} ${line.trim()}`] : [],
        ),
    );
  assert.deepEqual(found, []);
});
