import type {
  WebSocketPair as WorkerSocketPair,
  Response as WorkerResponse,
} from "@cloudflare/workers-types";
import type { RoomConnection } from "../core/ports/connection.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import type { SplenderReply } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { workerScheduler } from "./runtime.ts";

declare const Response: typeof WorkerResponse;
declare const WebSocketPair: typeof WorkerSocketPair;

export function upgradeRoomConnection<Message extends RoomMessage | SplenderReply>(
  connect: (send: (message: Message) => void) => RoomConnection,
): WorkerResponse {
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  const cancelJoin = workerScheduler.after(5_000, () => server.close(1008, "Join timed out"));
  const connection = connect((message) => {
    if (message.type === "joined" || (message.type === "error" && message.code === "full"))
      cancelJoin();
    if (server.readyState === 1) {
      try {
        server.send(JSON.stringify(message));
        if (
          message.type === "left" ||
          message.type === "roomClosed" ||
          (message.type === "error" && message.code === "replaced")
        )
          server.close(1000);
      } catch {
        /* 切断イベントで席を解放する。 */
      }
    }
  });
  server.addEventListener("message", (event) => {
    if (typeof event.data !== "string") {
      server.close(1003, "Text messages required");
      return;
    }
    if (new TextEncoder().encode(event.data).byteLength > 4_096) {
      server.close(1009, "Message too large");
      return;
    }
    connection.receive(event.data);
  });
  const disconnect = () => {
    cancelJoin();
    connection.disconnect();
  };
  server.addEventListener("close", disconnect);
  server.addEventListener("error", disconnect);
  return new Response(null, { status: 101, webSocket: client });
}
