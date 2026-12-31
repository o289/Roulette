import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";
import { CASINO_GAMES } from "../../shared/casino-games.ts";
import { GAME_MODES } from "../../shared/games/roulette/settings.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** `from "…"`、`import "…"`、`import("…")` の読み込み先。型だけの読み込みも含む。 */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)["']([^"']+)["']/g;

/** 全ゲームを知る登録表。 */
const REGISTRIES = ["src/app/casino-game-screens.ts", "server/core/casino-games/registry.ts"];
/** 起動の入口。ゲームごとの部屋を、実行環境に登録する。 */
const ENTRIES = ["server/prod/worker.ts"];
/** 開発・確認用の画面とデータ。対象外。 */
const isDevOnly = (file: string) =>
  file.startsWith("src/app/dev-lab/") || /\/local-[\w-]*room\.ts$/.test(file);

const files = ["src", "server", "shared"].flatMap((folder) =>
  readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(folder, name)),
);

/** `games/<ゲームID>/` のフォルダ名。新しいゲームは、フォルダを作れば対象になる。 */
const GAME_IDS = [
  ...new Set(
    files.flatMap((file) => {
      const id = file.match(/(?:^src|^shared|^server\/core)\/games\/([^/]+)\//)?.[1];
      return id && id !== "common" ? [id] : [];
    }),
  ),
  // 長い名前を先に調べる(`splender-roulette` は `roulette` を含む)。
].sort((a, b) => b.length - a.length);

/** そのファイルを持つゲーム。共通のコードは undefined。 */
function gameOf(file: string): string | undefined {
  const folder = file.match(/(?:^src|^shared|^server\/core)\/games\/([^/]+)\//)?.[1];
  if (folder) return folder === "common" ? undefined : folder;
  if (file === "shared/casino-games.ts" || file.startsWith("server/core/casino-games/"))
    return undefined;
  // games の外にある、ゲーム専用のファイル(`roulette-alarm.ts`、`splender-client.ts` など)。
  const name = file.split("/").at(-1)!;
  return GAME_IDS.find((id) => new RegExp(`(^|-)(${id}|${id.split("-")[0]})(-|\\.)`).test(name));
}

// ここからは、認めた例外(#201)。ROULETTE は共通の部屋と通信で動くため、次のファイルは
// 書いてあるゲームのコードだけを読んでよい。増やさない。
const STATE_EXCEPTIONS = ["server/core/room/room-service.ts", "server/core/room/room-state.ts"];
const EXCEPTIONS: Record<string, readonly string[]> = {
  "server/core/room/room-service.ts": ["roulette"],
  "server/core/room/room-state.ts": ["roulette"],
  "server/core/websocket/handle-message.ts": ["roulette"],
  "server/dev/room-registry.ts": ["roulette"],
  "server/prod/room-object.ts": ["roulette"],
  "shared/protocol.ts": ["roulette"],
  "src/game/room-feedback.tsx": ["roulette"],
  "src/game/room-message.ts": ["roulette"],
  "src/game/use-room-session.ts": ["roulette"],
  "src/network/room-client.ts": ["roulette"],
};

const reads = (file: string) =>
  [...readFileSync(join(ROOT, file), "utf8").matchAll(SPECIFIER)]
    .map(([, spec]) => spec)
    .filter((spec) => spec.startsWith(".") || spec.startsWith("/"))
    .map((spec) => relative(ROOT, join(ROOT, spec.startsWith("/") ? "." : dirname(file), spec)));

test("共通のコードは、ゲームのコードを読まない", () => {
  assert.ok(Object.keys(EXCEPTIONS).length <= 10, "例外は増やさない");
  assert.ok(REGISTRIES.length <= 2 && ENTRIES.length <= 1, "登録表と起動の入口は増やさない");
  // 読まなくなったゲームは、例外から外す。
  assert.deepEqual(
    Object.entries(EXCEPTIONS).flatMap(([file, games]) =>
      games
        .filter((game) => !reads(file).some((target) => gameOf(target) === game))
        .map((game) => `${file}: ${game}`),
    ),
    [],
  );
  const skipped = [...REGISTRIES, ...ENTRIES];
  const found = files
    .filter((file) => !gameOf(file) && !isDevOnly(file) && !skipped.includes(file))
    .flatMap((file) =>
      reads(file)
        .filter((target) => {
          const game = gameOf(target);
          return game && !EXCEPTIONS[file]?.includes(game);
        })
        .map((target) => `${file} -> ${target}`),
    );
  assert.deepEqual(found, []);
});

test("ゲームのコードは、別のゲームのコードと登録表を読まない", () => {
  const found = files
    .filter((file) => gameOf(file) && !isDevOnly(file))
    .flatMap((file) =>
      reads(file)
        .filter(
          (target) =>
            REGISTRIES.includes(target) || (gameOf(target) && gameOf(target) !== gameOf(file)),
        )
        .map((target) => `${file} -> ${target}`),
    );
  assert.deepEqual(found, []);
});

test("共通のフォルダのコードに、ゲーム名・モード名が出てこない", () => {
  // ゲームとモードの名前は一覧から作るので、足した名前も対象になる。
  // `roulette` は、共通の盤やホイールの名前にも使うので、調べない。
  const names = [
    ...CASINO_GAMES.map(({ id }) => id),
    ...GAME_IDS,
    ...GAME_MODES.map(({ id }) => id),
  ]
    .flatMap((id) => (id === "splender-roulette" ? ["splender"] : [id]))
    .filter((id) => id !== "roulette" && id !== "simple");
  // `jewel-race` は `jewelRace` や `JEWEL RACE` も、`deathmatch` は `DEATH MATCH` も見つける。
  const words = new RegExp(
    [
      ...names.map((id) =>
        id
          .replace(/([a-z])([A-Z])/g, "$1-$2")
          .replaceAll("-", ".?")
          .replace("deathmatch", "death.?match"),
      ),
      // `simple` はふつうの言葉なので、定数の名前と、モードIDの文字列だけを調べる。
      "\\bSIMPLE\\b",
      "[\"']simple[\"']",
    ].join("|"),
    "i",
  );
  const common = ["src/game/", "src/games/common/", "src/features/", "shared/", "server/core/"];
  const skipped = [
    ...REGISTRIES,
    // ゲームの一覧と、ゲームIDで引く地図の卓の絵。
    "shared/casino-games.ts",
    "src/features/lobby/casino-table-art.tsx",
    "src/features/lobby/casino-map-backdrop.tsx",
    ...STATE_EXCEPTIONS,
  ];
  const found = files
    .filter(
      (file) =>
        common.some((folder) => file.startsWith(folder)) &&
        !gameOf(file) &&
        !isDevOnly(file) &&
        !skipped.includes(file),
    )
    .filter((file) =>
      words.test(
        readFileSync(join(ROOT, file), "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/(?<![:"'])\/\/.*$/gm, ""),
      ),
    );
  assert.deepEqual(found, []);
});

/** 本番の、ゲームIDから binding名を引く表。ゲーム名を書いてよい。 */
const BINDING_TABLE = "server/prod/dedicated-room-names.ts";

test("開発・本番・通信の共通のコードに、専用の部屋のゲーム名が出てこない", () => {
  // ROULETTE は共通の部屋で動くので、調べない。
  const words = new RegExp(
    [...new Set([...CASINO_GAMES.map(({ id }) => id), ...GAME_IDS])]
      .filter((id) => id !== "roulette")
      .map((id) => (id === "splender-roulette" ? "splender" : id.replaceAll("-", ".?")))
      .join("|"),
    "i",
  );
  const found = files
    .filter(
      (file) =>
        ["server/dev/", "server/prod/", "src/network/"].some((folder) => file.startsWith(folder)) &&
        !gameOf(file) &&
        !isDevOnly(file) &&
        file !== BINDING_TABLE,
    )
    .filter((file) => {
      let code = readFileSync(join(ROOT, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(?<![:"'])\/\/.*$/gm, "");
      // 起動の入口は、ゲームごとの部屋のクラスを export する必要がある。
      if (ENTRIES.includes(file)) code = code.replace(/^export \{[^}]*\} from .*$/gm, "");
      return words.test(code);
    });
  assert.deepEqual(found, []);
});
