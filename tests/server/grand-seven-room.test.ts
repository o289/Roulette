import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import * as entrance from "../../server/prod/worker.ts";

const ORIGIN = "https://pages.example";

test("本番の入口は、grand-seven の区分の接続を GRAND SEVEN の専用の部屋へ渡す", async () => {
  const calls: { binding: string; room: string }[] = [];
  const namespace = (binding: string) => ({
    idFromName: (name: string) => name,
    get: (room: string) => ({
      async fetch() {
        calls.push({ binding, room });
        return { status: 200 };
      },
    }),
  });
  const env = {
    PAGES_ORIGIN: ORIGIN,
    ROOMS: namespace("ROOMS"),
    SPLENDER_ROOMS: namespace("SPLENDER_ROOMS"),
    GRAND_SEVEN_ROOMS: namespace("GRAND_SEVEN_ROOMS"),
  };
  const request = {
    url: "https://api.example/api/rooms/ABC123/grand-seven/ws",
    method: "GET",
    headers: new Headers({ Upgrade: "websocket", Origin: ORIGIN }),
  };
  const response = await entrance.default.fetch(request as never, env as never);
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ binding: "GRAND_SEVEN_ROOMS", room: "ABC123" }]);
});

/** wrangler.jsonc は、コメントと末尾カンマを消して読む。文字列の中身は変えない。 */
function parseJsonc(source: string) {
  const strip = (text: string, pattern: RegExp) =>
    text.replace(pattern, (_, string: string | undefined) => string ?? "");
  const uncommented = strip(source, /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g);
  return JSON.parse(strip(uncommented, /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g));
}

test("本番の設定の保存クラスは、入口がすべて export し、migration にも書かれている", () => {
  const config = parseJsonc(readFileSync("server/prod/wrangler.jsonc", "utf8"));
  const classes: string[] = config.durable_objects.bindings.map(
    ({ class_name }: { class_name: string }) => class_name,
  );
  const migrated: string[] = config.migrations.flatMap(
    ({ new_sqlite_classes }: { new_sqlite_classes?: string[] }) => new_sqlite_classes ?? [],
  );
  assert.ok(classes.length > 0);
  for (const name of classes) {
    assert.equal(typeof (entrance as Record<string, unknown>)[name], "function", `export ${name}`);
    assert.ok(migrated.includes(name), `migration ${name}`);
  }
});
