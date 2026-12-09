import { createWheelRuntime } from './wheel-runtime.mjs';
import { registerRoundControls } from './round-controls.mjs';
import { WebSocket, WebSocketServer } from 'ws';
import { ROOM_SOCKET_PATH } from '../../shared/protocol.ts';
import { createRoom } from '../core/room/room-service.ts';

export function rouletteRoom() {
  return {
    name: 'roulette-room',
    configureServer(server) {
      const { httpServer } = server;
      if (!httpServer) return;
      const room = createRoom();
      const wheel = createWheelRuntime(room, server.config.logger);
      registerRoundControls(server, room, wheel);
      const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });

      const upgrade = (request, socket, head) => {
        if (request.url !== ROOM_SOCKET_PATH) return;
        const allowedOrigin = [`http://${request.headers.host}`, `https://${request.headers.host}`];
        if (!allowedOrigin.includes(request.headers.origin)) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          return;
        }
        sockets.handleUpgrade(request, socket, head, (peer) => {
          const joinTimeout = setTimeout(() => peer.terminate(), 5000);
          let alive = true;
          const heartbeat = setInterval(() => {
            if (!alive) { peer.terminate(); return; }
            alive = false;
            peer.ping();
          }, 15000);
          peer.on('pong', () => { alive = true; });
          const connection = room.connect((message) => {
            if (message.type === 'joined' || (message.type === 'error' && message.code === 'full')) {
              clearTimeout(joinTimeout);
            }
            if (message.type === 'wheel' && message.frame.spinning && peer.bufferedAmount > 16_384) return;
            if (peer.readyState === WebSocket.OPEN) peer.send(JSON.stringify(message));
          });
          peer.on('message', (data, binary) => {
            if (binary) { peer.close(1003); return; }
            connection.receive(data.toString());
          });
          peer.on('error', () => peer.terminate());
          peer.on('close', () => {
            clearTimeout(joinTimeout);
            clearInterval(heartbeat);
            connection.disconnect();
          });
        });
      };
      httpServer.on('upgrade', upgrade);
      httpServer.once('close', () => {
        wheel.dispose();
        httpServer.off('upgrade', upgrade);
        for (const peer of sockets.clients) peer.terminate();
        sockets.close();
      });
    },
  };
}
