import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import worker from "../../server/prod/worker.ts";

const ORIGIN = "https://pages.example";

/**
 * 本番の入口へ、`roulette` という部屋への接続を送る。
 * 保存先には、以前の共有卓の保存が残っていることにする。入口が呼ぶと、記録される。
 */
async function openSharedTable(path: string) {
  const calls: string[] = [];
  const stub = (room: string) => ({
    async fetch() {
      calls.push(room);
      return { ok: true, status: 101 };
    },
  });
  const rooms = { idFromName: (name: string) => name, get: stub, getByName: stub };
  const response = await worker.fetch(
    {
      url: `https://api.example${path}`,
      method: "GET",
      headers: new Headers({ Upgrade: "websocket", Origin: ORIGIN }),
    } as never,
    { PAGES_ORIGIN: ORIGIN, ROOMS: rooms, ROULETTE_ROOMS: rooms } as never,
  );
  return { status: response.status, calls };
}

for (const path of ["/api/rooms/roulette/ws", "/api/rooms/roulette/roulette/ws"])
  test(`本番では、固定の共有卓 roulette につながらず、保存が残っていても呼ばない(${path})`, async () => {
    assert.deepEqual(await openSharedTable(path), { status: 404, calls: [] });
  });
