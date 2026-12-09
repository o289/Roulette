import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite-plus';
import { WebSocketServer } from 'ws';
import { ROOM_ID, ROOMS_PATH, isRoomId } from '../../shared/protocol.ts';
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

      server.middlewares.use((request, response, next) => {
        if (request.url !== ROOMS_PATH || request.method !== 'POST') return next();
        const origin = request.headers.origin;
        if (!origin || ![`http://${request.headers.host}`, `https://${request.headers.host}`].includes(origin)) {
          response.writeHead(403).end('Origin not allowed');
          return;
        }
        const created = registry.create();
        if (!created) {
          response.writeHead(503).end('Room ID allocation failed');
          return;
        }
        response.writeHead(201, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(created));
      });

      const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
        const match = /^\/api\/rooms\/([^/]+)\/ws$/.exec(request.url ?? '');
        if (!match || !isRoomId(match[1])) return;
        const id = match[1];
        const origin = request.headers.origin;
        const allowedOrigin = [`http://${request.headers.host}`, `https://${request.headers.host}`];
        if (!origin || !allowedOrigin.includes(origin)) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          return;
        }

        const active = id === ROOM_ID ? registry.getOrCreate(id) : registry.get(id);
        if (!active) {
          sockets.handleUpgrade(request, socket, head, (peer) => {
            peer.send(JSON.stringify({ type: 'error', code: 'not_found' }));
            peer.close();
          });
          return;
        }
        sockets.handleUpgrade(request, socket, head, (peer) => {
          const { room, runtime } = active;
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
