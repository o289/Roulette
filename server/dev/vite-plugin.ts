import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite-plus';
import { WebSocketServer } from 'ws';
import { ROOM_ID, ROOM_SOCKET_PATH } from '../../shared/protocol.ts';
import { attachRoomConnection } from './connection.ts';
import { createRoomRegistry } from './room-registry.ts';
import { nodeScheduler } from './runtime.ts';

export function rouletteRoom(): Plugin {
  return {
    name: 'roulette-room',
    configureServer(server) {
      const { httpServer } = server;
      if (!httpServer) return;
      const registry = createRoomRegistry(server.config.logger);
      const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });

      const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
        if (request.url !== ROOM_SOCKET_PATH) return;
        const origin = request.headers.origin;
        const allowedOrigin = [`http://${request.headers.host}`, `https://${request.headers.host}`];
        if (!origin || !allowedOrigin.includes(origin)) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          return;
        }

        sockets.handleUpgrade(request, socket, head, (peer) => {
          const { room, runtime } = registry.getOrCreate(ROOM_ID);
          attachRoomConnection(peer, (send) => room.connect(send, runtime.playRound), nodeScheduler);
        });
      };
      httpServer.on('upgrade', upgrade);
      httpServer.once('close', () => {
        httpServer.off('upgrade', upgrade);
        registry.dispose();
        for (const peer of sockets.clients) peer.terminate();
        sockets.close();
      });
    },
  };
}
