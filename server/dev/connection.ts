import WebSocket from "ws";
import type { RoomConnection } from "../core/ports/connection.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import type { SplenderReply } from "../../shared/games/splender-roulette/splender-roulette.ts";
import type { Scheduler } from "../core/ports/scheduler.ts";

const JOIN_TIMEOUT_MS = 5_000;
const HEARTBEAT_MS = 15_000;
const MAX_WHEEL_BACKLOG = 16_384;

export function attachRoomConnection<Message extends RoomMessage | SplenderReply>(
  peer: WebSocket,
  connect: (send: (message: Message) => void) => RoomConnection,
  scheduler: Scheduler,
) {
  const cancelJoin = scheduler.after(JOIN_TIMEOUT_MS, () => peer.terminate());
  let alive = true;
  const cancelHeartbeat = scheduler.every(HEARTBEAT_MS, () => {
    if (!alive) {
      peer.terminate();
      return;
    }
    alive = false;
    peer.ping();
  });
  peer.on("pong", () => {
    alive = true;
  });

  const connection = connect((message) => {
    if (message.type === "joined" || (message.type === "error" && message.code === "full"))
      cancelJoin();
    if (
      message.type === "wheel" &&
      message.frame.spinning &&
      peer.bufferedAmount > MAX_WHEEL_BACKLOG
    )
      return;
    if (peer.readyState !== WebSocket.OPEN) return;
    peer.send(JSON.stringify(message));
    if (
      message.type === "left" ||
      message.type === "roomClosed" ||
      (message.type === "error" && message.code === "replaced")
    )
      peer.close();
  });

  peer.on("message", (data, binary) => {
    if (binary) {
      peer.close(1003);
      return;
    }
    connection.receive(data.toString());
  });
  peer.on("error", () => peer.terminate());
  peer.once("close", () => {
    cancelJoin();
    cancelHeartbeat();
    connection.disconnect();
  });
}
