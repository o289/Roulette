import { generateRoomId, ROOM_ID_ATTEMPTS } from '../core/room/room-id.ts';
import type { DurableObjectNamespace, ExportedHandler, Response as WorkerResponse } from '@cloudflare/workers-types';
import { SPLENDER_ROOMS_PATH } from '../../shared/splender-roulette.ts';
import { ROOMS_PATH, isRoomId } from '../../shared/protocol.ts';

export { RouletteRoom } from './room-object.ts';
export { SplenderRouletteRoom } from './splender-room-object.ts';
declare const Response: typeof WorkerResponse;

interface Env {
  ROOMS: DurableObjectNamespace;
  SPLENDER_ROOMS: DurableObjectNamespace;
  PAGES_ORIGIN?: string;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const match = /^\/api\/(?:splender-roulette\/)?rooms\/([^/]+)\/ws$/.exec(path);
    const roomPath = path.startsWith(SPLENDER_ROOMS_PATH) ? SPLENDER_ROOMS_PATH : ROOMS_PATH;
    const rooms = roomPath === SPLENDER_ROOMS_PATH ? env.SPLENDER_ROOMS : env.ROOMS;
    const isCreate = path === roomPath && (request.method === 'POST' || request.method === 'OPTIONS');
    if (!isCreate && (!match || !isRoomId(match[1]))) return new Response('Not found', { status: 404 });
    if (!isCreate && (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')) {
      return new Response('WebSocket upgrade required', { status: 426 });
    }
    const origin = request.headers.get('Origin');
    if (!env.PAGES_ORIGIN || origin !== env.PAGES_ORIGIN) return new Response('Origin not allowed', { status: 403 });
    const cors = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' };
    if (path === roomPath && request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST' } });
    }
    if (path === roomPath && request.method === 'POST') {
      const token = crypto.randomUUID();
      for (let attempt = 0; attempt < ROOM_ID_ATTEMPTS; attempt++) {
        const roomId = generateRoomId();
        const object = rooms.get(rooms.idFromName(roomId));
        const result = await object.fetch('https://room.internal/create', { method: 'POST', body: token });
        if (result.status === 409) continue;
        if (!result.ok) return new Response('Room creation failed', { status: 500, headers: cors });
        return new Response(JSON.stringify({ roomId, token }), {
          status: 201, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
      return new Response('Room ID allocation failed', { status: 503, headers: cors });
    }
    const object = rooms.get(rooms.idFromName(match![1]));
    return object.fetch(request);
  },
} satisfies ExportedHandler<Env>;
