import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vite-plus/test";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** `from "…"`、`import "…"`、`import("…")` の読み込み先。 */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)["']([^"']+)["']/g;

/** 画面からサーバーを読んでよい、開発・確認用のファイル。 */
const SERVER_READERS = [
  "src/app/dev-lab/splender-scenarios.ts",
  "src/games/roulette/presentation/game-settings-demo.tsx",
  "src/network/local-room.ts",
  "src/network/local-splender-room.ts",
  "src/network/pausable-scheduler.ts",
];

/** folders の中のコードが、forbidden のフォルダを読み込んでいる所。「ファイル -> 読み込み先」。 */
function reads(folders: string[], forbidden: string) {
  return folders.flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .flatMap((name) => {
        const file = join(folder, name);
        return (
          [...readFileSync(join(ROOT, file), "utf8").matchAll(SPECIFIER)]
            .filter(([, spec]) => spec.startsWith(".") || spec.startsWith("/"))
            // `/` で始まる指定は、ルートからの場所。
            .map(([, spec]) =>
              relative(ROOT, join(ROOT, spec.startsWith("/") ? "." : dirname(file), spec)),
            )
            .filter((target) => target.startsWith(forbidden + "/"))
            .map((target) => `${file} -> ${target}`)
        );
      }),
  );
}

test("サーバーと共有のコードは、画面のフォルダを読み込まない", () => {
  assert.deepEqual(reads(["server", "shared"], "src"), []);
});

test("画面のコードは、サーバーのフォルダを読み込まない", () => {
  const found = reads(["src"], "server").filter(
    (line) => !SERVER_READERS.includes(line.split(" -> ")[0]),
  );
  assert.deepEqual(found, []);
});
