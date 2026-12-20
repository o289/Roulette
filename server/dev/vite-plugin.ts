import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Plugin } from 'vite-plus';
import { WebSocketServer } from 'ws';
import { ROOM_ID, ROOMS_PATH, isRoomId } from '../../shared/protocol.ts';
import { attachRoomConnection } from './connection.ts';
import { createRoomRegistry } from './room-registry.ts';
import type { SplenderReply } from '../../shared/splender-roulette.ts';
import { createSplenderRoom, newSplenderRoomFromSeed } from '../core/splender-roulette/room.ts';
import { nodeScheduler } from './runtime.ts';

export function rouletteRoom(): Plugin {
  return {
    name: 'roulette-room',
    configureServer(server) {
      const { httpServer } = server;
      if (!httpServer) return;
      const splenderRooms = new Map<string, ReturnType<typeof createSplenderRoom>>();
      const registry = createRoomRegistry(server.config.logger, undefined, {
        enterSplender(roomId, seed) {
          splenderRooms.get(roomId)?.dispose();
          splenderRooms.set(roomId, createSplenderRoom(newSplenderRoomFromSeed(seed), nodeScheduler, () => {}, Math.random,
            undefined, undefined, true));
        },
        startSplender(roomId, seed) {
          let room = splenderRooms.get(roomId);
          if (!room) {
            room = createSplenderRoom(newSplenderRoomFromSeed(seed), nodeScheduler, () => {}, Math.random,
              undefined, undefined, true);
            splenderRooms.set(roomId, room);
          }
          if (!room.startFromCommon()) throw new Error('SPLENDERの開始に失敗しました');
        },
        returnFromSplender(roomId) {
          splenderRooms.get(roomId)?.dispose();
          splenderRooms.delete(roomId);
        },
        canReturnFromSplender(roomId) {
          const phase = splenderRooms.get(roomId)?.getPhase();
          return phase === 'waiting' || phase === 'finished' || phase === 'invalid';
        },
        deleteSplender(roomId) {
          splenderRooms.get(roomId)?.dispose();
          splenderRooms.delete(roomId);
        },
      });
      const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });

      server.middlewares.use((request, response, next) => {
        if (request.method !== 'POST' || request.url !== ROOMS_PATH) return next();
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
        const splender = request.url?.match(/^\/api\/rooms\/([^/]+)\/splender\/ws$/);
        const match = /^\/api\/rooms\/([^/]+)\/(?:ws|splender\/ws)$/.exec(request.url ?? '');
        if (!match || !isRoomId(match[1])) return;
        const id = match[1];
        const origin = request.headers.origin;
        const allowedOrigin = [`http://${request.headers.host}`, `https://${request.headers.host}`];
        if (!origin || !allowedOrigin.includes(origin)) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          return;
        }

        if (splender) {
          const room = splenderRooms.get(id);
          sockets.handleUpgrade(request, socket, head, (peer) => {
            if (room) attachRoomConnection<SplenderReply>(peer, room.connect, nodeScheduler);
            else {
              peer.send(JSON.stringify({ type: 'error', code: 'not_found' }));
              peer.close();
            }
          });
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
        for (const room of splenderRooms.values()) room.dispose();
        for (const peer of sockets.clients) peer.terminate();
        sockets.close();
      });
    },
  };
}
