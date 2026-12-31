import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import worker from "../../server/prod/worker.ts";

const ORIGIN = "https://pages.example";

/** 回数制限の判定を決めて、部屋を作る入口を呼ぶ。 */
async function call(method: string, path: string, allowed: boolean) {
  const limited: string[] = [];
  const created: string[] = [];
  const env = {
    PAGES_ORIGIN: ORIGIN,
    ROOM_CREATE_LIMIT: {
      limit: async ({ key }: { key: string }) => {
        limited.push(key);
        return { success: allowed };
      },
    },
    ROOMS: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async () => {
          created.push(name);
          return { ok: true, status: 201 };
        },
      }),
    },
  };
  const headers = new Headers({
    Origin: ORIGIN,
    Upgrade: "websocket",
    "CF-Connecting-IP": "203.0.113.7",
  });
  const request = { url: `https://worker.example${path}`, method, headers };
  const response = await worker.fetch(request as never, env as never);
  return { response, limited, created };
}

test("上限を超えた部屋の作成は 429 で断り、部屋を作らない", async () => {
  const { response, limited, created } = await call("POST", "/api/rooms", false);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.deepEqual(limited, ["203.0.113.7"]);
  assert.deepEqual(created, []);
});

test("上限内の部屋の作成は、今までどおり受け付ける", async () => {
  const { response, created } = await call("POST", "/api/rooms", true);
  assert.equal(response.status, 201);
  assert.equal(created.length, 1);
});

test("部屋への参加は、回数の制限の対象にしない", async () => {
  const { limited, created } = await call("GET", "/api/rooms/ABC123/ws", false);
  assert.deepEqual(limited, []);
  assert.deepEqual(created, ["ABC123"]);
});

test("本番の設定は、部屋の作成を接続元ごとに1分5回までにする", () => {
  const config = readFileSync("server/prod/wrangler.jsonc", "utf8");
  assert.match(config, /"name": "ROOM_CREATE_LIMIT"/);
  assert.match(config, /"simple": \{ "limit": 5, "period": 60 \}/);
});
