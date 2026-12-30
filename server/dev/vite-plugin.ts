import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { Plugin } from "vite-plus";
import { WebSocketServer } from "ws";
import { ROOM_ID, ROOMS_PATH, isRoomId } from "../../shared/protocol.ts";
import { attachRoomConnection } from "./connection.ts";
import { createRoomRegistry } from "./room-registry.ts";
import { dedicatedGameAt } from "../core/casino-games/registry.ts";
import { createDevDedicatedRooms } from "./dedicated-rooms.ts";
import { nodeScheduler } from "./runtime.ts";

export function rouletteRoom(): Plugin {
  return {
    name: "roulette-room",
    configureServer(server) {
      const { httpServer } = server;
      if (!httpServer) return;
      const dedicated = createDevDedicatedRooms(nodeScheduler);
      const registry = createRoomRegistry(server.config.logger, undefined, {
        games: dedicated.bindings,
        onDelete: dedicated.discard,
      });
      const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });

      server.middlewares.use((request, response, next) => {
        if (request.method !== "POST" || request.url !== ROOMS_PATH) return next();
        const origin = request.headers.origin;
        if (
          !origin ||
          ![`http://${request.headers.host}`, `https://${request.headers.host}`].includes(origin)
        ) {
          response.writeHead(403).end("Origin not allowed");
          return;
        }
        const created = registry.create();
        if (!created) {
          response.writeHead(503).end("Room ID allocation failed");
          return;
        }
        response
          .writeHead(201, { "Content-Type": "application/json", "Cache-Control": "no-store" })
          .end(JSON.stringify(created));
      });

      const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
        // 区分があれば専用の部屋、なければ共通の部屋への接続。
        const [, id, segment] =
          /^\/api\/rooms\/([^/]+)\/(?:([^/]+)\/)?ws$/.exec(request.url ?? "") ?? [];
        if (!id || !isRoomId(id)) return;
        const game = segment === undefined ? undefined : dedicatedGameAt(segment);
        if (segment !== undefined && !game) return;
        const origin = request.headers.origin;
        const allowedOrigin = [`http://${request.headers.host}`, `https://${request.headers.host}`];
        if (!origin || !allowedOrigin.includes(origin)) {
          socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          return;
        }

        if (game) {
          const room = dedicated.find(game, id);
          sockets.handleUpgrade(request, socket, head, (peer) => {
            if (room) attachRoomConnection(peer, room.connect, nodeScheduler);
            else {
              peer.send(JSON.stringify({ type: "error", code: "not_found" }));
              peer.close();
            }
          });
          return;
        }
        const active = id === ROOM_ID ? registry.getOrCreate(id) : registry.get(id);
        if (!active) {
          sockets.handleUpgrade(request, socket, head, (peer) => {
            peer.send(JSON.stringify({ type: "error", code: "not_found" }));
            peer.close();
          });
          return;
        }
        sockets.handleUpgrade(request, socket, head, (peer) => {
          const { room, runtime } = active;
          attachRoomConnection(
            peer,
            (send) => room.connect(send, runtime.playRound),
            nodeScheduler,
          );
        });
      };
      httpServer.on("upgrade", upgrade);
      httpServer.once("close", () => {
        httpServer.off("upgrade", upgrade);
        registry.dispose();
        dedicated.dispose();
        for (const peer of sockets.clients) peer.terminate();
        sockets.close();
      });
    },
  };
}
