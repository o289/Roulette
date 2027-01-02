import type { DurableObjectState, Request } from "@cloudflare/workers-types";
import {
  createRouletteRoom,
  newRouletteRoom,
  type RouletteSeed,
} from "../core/games/roulette/room.ts";
import type { RouletteState } from "../core/games/roulette/room-state.ts";
import { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";
import { CHIP_OWNERS } from "../../shared/games/common/state/chip-model.ts";
import type { RouletteTableMessage } from "../../shared/games/roulette/roulette-protocol.ts";
import { createDedicatedRoomObject } from "./dedicated-room-object.ts";
import { resumeRouletteSpin, rouletteAlarmAt, runRouletteAlarm } from "./roulette-alarm.ts";
import { workerScheduler } from "./runtime.ts";

/** 保存の形。`alarmAt` は、今の段階で起こしてもらう時刻。 */
type RouletteCheckpoint = { state: RouletteState; alarmAt: number | null };

function readSeed(input: unknown): RouletteSeed | null {
  const seed = input as RouletteSeed | null;
  if (
    !seed ||
    !Array.isArray(seed.members) ||
    !seed.members.every(
      (member) =>
        member && Object.hasOwn(CHIP_OWNERS, member.owner) && typeof member.token === "string",
    ) ||
    !seed.members.some((member) => member.owner === seed.host) ||
    typeof seed.replay !== "boolean" ||
    (seed.npcs !== undefined && (typeof seed.npcs !== "object" || !seed.npcs)) ||
    (seed.request !== undefined && !Number.isSafeInteger(seed.request))
  )
    return null;
  return seed;
}

/** 卓とホイールの実行を組み立てて、段階ごとの予約と、起こされた時の再開を受け持つ。 */
function hostTable(
  { state, alarmAt }: RouletteCheckpoint,
  save: (data: RouletteCheckpoint, wake: number | null) => void,
) {
  let round = state.round;
  let due = alarmAt;
  let disposed = false;
  const persist = () => save({ state, alarmAt: due }, due);
  const table = createRouletteRoom(
    state,
    workerScheduler,
    () => {
      if (round !== state.round) {
        round = state.round;
        due = rouletteAlarmAt(state, table);
      }
      persist();
    },
    { wheel: false },
  );
  let runtime = createWheelRuntime(table, console, workerScheduler);
  if (state.round.phase === "spinning") resumeRouletteSpin(table, runtime, state.round.id);

  return {
    ...table,
    connect: (send: (message: RouletteTableMessage) => void) =>
      table.connect(send, (id) => runtime.playRound(id)),
    async resume() {
      const pending = due;
      if (pending === null) return;
      // 予約の時刻より早く起こされた場合は、予約し直す。
      if (Date.now() < pending) return persist();
      await runRouletteAlarm({
        room: table,
        runtime,
        restartRuntime: () => {
          runtime.dispose();
          runtime = createWheelRuntime(table, console, workerScheduler);
          return runtime;
        },
        round: state.round,
      });
      // 段階が変わらなかった時は、使った予約を残さない。
      if (!disposed && due === pending) {
        due = null;
        persist();
      }
    },
    dispose() {
      disposed = true;
      runtime.dispose();
      table.dispose();
    },
  };
}

/** ROULETTE の卓(本番の専用の部屋)。部屋番号ごとに1つ。 */
export class RouletteTableRoom {
  private readonly host: ReturnType<typeof createDedicatedRoomObject>;

  constructor(context: DurableObjectState) {
    this.host = createDedicatedRoomObject<RouletteCheckpoint, RouletteSeed, RouletteTableMessage>(
      context,
      {
        key: "roulette-room",
        create: hostTable,
        readSeed,
        fromSeed: (seed) => ({ state: newRouletteRoom(seed), alarmAt: null }),
        // 公開前の版には、卓の保存がない。
        outdated: () => false,
        notFound: { type: "error", code: "not_found" },
      },
    );
  }

  fetch(request: Request) {
    return this.host.fetch(request);
  }

  alarm() {
    return this.host.alarm();
  }
}
