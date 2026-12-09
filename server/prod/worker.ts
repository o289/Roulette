import type { DurableObjectNamespace, ExportedHandler, Response as WorkerResponse } from '@cloudflare/workers-types';
import { ROOM_ID, ROOM_SOCKET_PATH } from '../../shared/protocol.ts';

export { RouletteRoom } from './room-object.ts';

declare const Response: typeof WorkerResponse;

interface Env {
  ROOMS: DurableObjectNamespace;
  PAGES_ORIGIN?: string;
}

export default {
  async fetch(request, env) {
    const reply = (body: string, status: number) => new Response(body, { status });
    if (new URL(request.url).pathname !== ROOM_SOCKET_PATH) return reply('Not found', 404);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return reply('WebSocket upgrade required', 426);
    }
    const origin = request.headers.get('Origin');
    if (!env.PAGES_ORIGIN || origin !== env.PAGES_ORIGIN) return reply('Origin not allowed', 403);

    return env.ROOMS.get(env.ROOMS.idFromName(ROOM_ID)).fetch(request);
  },
} satisfies ExportedHandler<Env>;
