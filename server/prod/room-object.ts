import type { DurableObjectState, Request, Response } from '@cloudflare/workers-types';
import { createRoom } from '../core/room/room-service.ts';
import { createRoomState, type RoomState } from '../core/room/room-state.ts';
import { canReleaseSeat } from '../core/room/bets.ts';
import type { ChipOwner } from '../../src/game/state/chip-model.ts';
import { createWheelRuntime } from '../core/room/wheel-runtime.ts';
import { upgradeRoomConnection } from './connection.ts';
import { roundAlarmDelay, workerScheduler } from './runtime.ts';

const STATE_KEY = 'room';
type Checkpoint = { state: RoomState; alarmAt: number | null };
type GameRoom = ReturnType<typeof createRoom>;

export class RouletteRoom {
  private state = createRoomState();
  private alarmAt: number | null = null;
  private room!: GameRoom;
  private runtime!: ReturnType<typeof createWheelRuntime>;

  constructor(private readonly context: DurableObjectState) {
    void context.blockConcurrencyWhile(async () => {
      const saved = await context.storage.get<Checkpoint>(STATE_KEY);
      if (saved) {
        this.state = saved.state;
        this.alarmAt = saved.alarmAt;
      }
      for (const owner of Object.keys(this.state.sessions) as ChipOwner[]) {
        if (canReleaseSeat(this.state.ledger, owner)) delete this.state.sessions[owner];
      }
      const phase = this.state.round.phase;
      let checkpoint = this.state.round;
      this.room = createRoom(this.state, (state) => {
        if (checkpoint !== state.round) {
          checkpoint = state.round;
          const delay = roundAlarmDelay(state.round.phase);
          this.alarmAt = delay === undefined ? null : Date.now() + delay;
          if (this.alarmAt === null) void context.storage.deleteAlarm();
          else void context.storage.setAlarm(this.alarmAt);
        }
        // Storage writes are covered by the Durable Object output gate.
        void context.storage.put(STATE_KEY, { state, alarmAt: this.alarmAt } satisfies Checkpoint);
      });
      this.runtime = createWheelRuntime(this.room, console, workerScheduler);
      // A restored WASM simulation cannot resume mid-spin. Keep frozen wagers for a retry.
      if (phase === 'spinning') this.room.failSpin(this.state.round.id);
    });
  }

  fetch(_request: Request): Response {
    return upgradeRoomConnection((send) => this.room.connect(send, (id) => this.runtime.playRound(id)));
  }

  async alarm() {
    if (this.alarmAt === null) return;
    if (Date.now() < this.alarmAt) {
      await this.context.storage.setAlarm(this.alarmAt);
      return;
    }
    const { phase, id } = this.state.round;
    switch (phase) {
      case 'closed':
        await this.runtime.startSpin(id);
        break;
      case 'spinning':
        this.runtime.dispose();
        this.runtime = createWheelRuntime(this.room, console, workerScheduler);
        this.room.failSpin(id);
        break;
      case 'result':
        this.room.beginSettlement();
        break;
      case 'settling':
        this.room.expireSettlement(id);
        break;
    }
  }
}
