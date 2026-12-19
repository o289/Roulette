import type { DurableObjectState, Request, Response as WorkerResponse } from '@cloudflare/workers-types';
import { createSplenderRoom, newSplenderRoom, type SplenderRoomCheckpoint } from '../core/splender-roulette/room.ts';
import type { SplenderReply } from '../../shared/splender-roulette.ts';
import { upgradeRoomConnection } from './connection.ts';
import { workerScheduler } from './runtime.ts';

declare const Response: typeof WorkerResponse;
const KEY = 'splender-room';

export class SplenderRouletteRoom {
  private room: ReturnType<typeof createSplenderRoom> | undefined;

  constructor(private readonly context: DurableObjectState) {
    void context.blockConcurrencyWhile(async () => {
      const record = await context.storage.get<SplenderRoomCheckpoint>(KEY);
      if (record) this.bind(record);
    });
  }

  private bind(record: SplenderRoomCheckpoint) {
    this.room = createSplenderRoom(record, workerScheduler, (data, wake) => {
      void this.context.storage.put(KEY, data);
      if (wake === null) void this.context.storage.deleteAlarm();
      else void this.context.storage.setAlarm(wake);
    });
  }

  async fetch(request: Request): Promise<WorkerResponse> {
    if (new URL(request.url).pathname === '/create' && request.method === 'POST') {
      const token = await request.text();
      return this.context.blockConcurrencyWhile(async () => {
        if (this.room) return new Response('Already created', { status: 409 });
        const checkpoint = newSplenderRoom(token);
        await this.context.storage.put(KEY, checkpoint);
        this.bind(checkpoint);
        return new Response(null, { status: 201 });
      });
    }

    return upgradeRoomConnection<SplenderReply>((send) => {
      if (this.room) return this.room.connect(send);
      send({ type: 'error', code: 'not_found' });
      return { receive() {}, disconnect() {} };
    });
  }

  alarm() { this.room?.resume(); }
}
