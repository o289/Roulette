import { randomBytes } from 'node:crypto';
import { ROOM_ID } from '../../shared/protocol.ts';

const path = `/api/rooms/${ROOM_ID}/round/`;
const actions = new Set(['close', 'spin', 'result', 'next']);

export function registerRoundControls(server, room, wheel) {
  const token = randomBytes(24).toString('hex');
  server.httpServer.once('listening', () => {
    const { port } = server.httpServer.address();
    server.config.logger.info(
      `[roulette] Manual round: curl -fsS -X POST -H 'Authorization: Bearer ${token}' http://127.0.0.1:${port}${path}close`
      + '\n[roulette] Actions: close → spin → result → next',
    );
  });

  server.middlewares.use((request, response, next) => {
    if (!request.url?.startsWith(path)) return next();

    const action = request.url.slice(path.length);
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return reply(405, { error: 'Use POST' });
    }
    if (request.headers.authorization !== `Bearer ${token}`) return reply(403, { error: 'Invalid dev token' });
    if (!actions.has(action)) return reply(404, { error: 'Unknown round action' });
    const round = room.advance(action);
    if (!round) return reply(409, { error: action === 'result'
      ? 'A settled wheel is required to announce the result'
      : 'Action is unavailable in the current phase' });
    if (action === 'spin') void wheel.start(round.id);
    return reply(200, round);
  });
}
