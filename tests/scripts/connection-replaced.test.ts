import assert from "node:assert/strict";
import { afterAll, test } from "vite-plus/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
});
afterAll(() => server.close());

test("引き継がれた画面には、操作できないことと続け方を表示する", async () => {
  const { ConnectionReplacedNotice } = await server.ssrLoadModule(
    "/src/game/presentation/connection-replaced/connection-replaced.tsx",
  );
  const html = renderToStaticMarkup(createElement(ConnectionReplacedNotice));
  assert.match(html, /別の画面で接続しました/);
  assert.match(html, /再読み込み/);
});

test("通知を受けた画面は、自動で再接続しない", async () => {
  const sockets: FakeSocket[] = [];
  const timers: (() => void)[] = [];
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onclose?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() {
      sockets.push(this);
    }
    send() {}
    close() {
      this.onclose?.();
    }
  }
  const stubs = {
    WebSocket: FakeSocket,
    location: { href: "http://localhost/" },
    window: { setTimeout: (run: () => void) => timers.push(run), clearTimeout() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  const original = Object.fromEntries(
    Object.keys(stubs).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  for (const [key, value] of Object.entries(stubs))
    Object.defineProperty(globalThis, key, { value, configurable: true });
  try {
    const { connectRoom } = await server.ssrLoadModule("/src/network/room-client.ts");
    const received: unknown[] = [];
    let disconnected = 0;
    connectRoom(
      (message: unknown) => received.push(message),
      () => disconnected++,
    );
    const [socket] = sockets;
    socket!.onopen?.();
    socket!.onmessage?.({ data: JSON.stringify({ type: "joined", token: "t", state: {} }) });
    socket!.onmessage?.({ data: JSON.stringify({ type: "error", code: "replaced" }) });
    socket!.onclose?.();
    // 予約されたままの処理を動かしても、新しい接続は作られない。
    for (const run of timers.splice(0)) run();
    assert.equal(sockets.length, 1);
    assert.equal(disconnected, 0);
    assert.deepEqual(received.at(-1), { type: "error", code: "replaced" });
  } finally {
    for (const [key, descriptor] of Object.entries(original))
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
  }
});
