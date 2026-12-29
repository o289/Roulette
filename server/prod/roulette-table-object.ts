import type { DurableObjectState, Request } from "@cloudflare/workers-types";
import {
  createRouletteTableRoom,
  newRouletteTableState,
  type RouletteTableSeed,
} from "../core/games/roulette/room.ts";
import { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";
import type { RoomState } from "../core/room/room-state.ts";
import { readGameSettings } from "../../shared/games/roulette/settings.ts";
import { CHIP_OWNERS } from "../../shared/games/common/state/chip-model.ts";
import { isNpcPreference } from "../../shared/games/common/npc.ts";
import type { RoomMessage } from "../../shared/protocol.ts";
import { createDedicatedRoomObject } from "./dedicated-room-object.ts";
import { rouletteAlarmAt, runRouletteAlarm } from "./roulette-alarm.ts";
import { resumeRouletteSpin } from "./roulette-restore.ts";
import { packCheckpoint, unpackCheckpoint } from "./checkpoint-pack.ts";
import { workerScheduler } from "./runtime.ts";

type Checkpoint = { state: RoomState; alarmAt: number | null };

function readSeed(input: unknown): RouletteTableSeed | null {
  const seed = input as RouletteTableSeed | null;
  if (!seed || !Array.isArray(seed.members)) return null;
  const settings = readGameSettings(seed.settings);
  const owners = seed.members.map((member) => member?.owner);
  const npcs = Object.entries(seed.npcs ?? {});
  if (
    !settings ||
    !owners.includes(seed.host) ||
    new Set(owners).size !== owners.length ||
    !seed.members.every(
      (member) =>
        member && Object.hasOwn(CHIP_OWNERS, member.owner) && typeof member.token === "string",
    ) ||
    !npcs.every(
      ([owner, npc]) =>
        Object.hasOwn(CHIP_OWNERS, owner) &&
        typeof npc?.number === "number" &&
        isNpcPreference(npc.preference),
    )
  )
    return null;
  return { ...seed, settings };
}

/**
 * 保存した内容から卓を作り、ホイールの実行と、起こす時刻の予約をつなぐ。
 *
 * 使う部品:
 * - createRouletteTableRoom: 卓の本体
 * - createWheelRuntime: ホイールを回して、結果と精算へ進める
 * - runRouletteAlarm: 予約の時刻に、段階を次へ進める
 */
function hostTable(
  stored: unknown,
  save: (data: unknown, wake: number | null) => void,
  discard: () => void,
) {
  // 保存は、同じチップをまとめた形にする。まとめる前の形は、そのまま読める。
  const saved = unpackCheckpoint(stored) as Checkpoint;
  const { state } = saved;
  let alarmAt = saved.alarmAt;
  let round = state.round;
  const persist = () => save(packCheckpoint({ state, alarmAt }), alarmAt);
  const table = createRouletteTableRoom(
    state,
    () => {
      if (round !== state.round) {
        round = state.round;
        alarmAt = rouletteAlarmAt(state, table);
      }
      persist();
    },
    { onDelete: discard },
  );
  let runtime = createWheelRuntime(table, console, workerScheduler);
  if (state.round.phase === "spinning") resumeRouletteSpin(table, runtime, state.round.id);

  return {
    connect: table.connect,
    startFromCommon: table.startFromCommon,
    getPhase: table.getPhase,
    async resume() {
      const due = alarmAt;
      if (due === null) return;
      // 早く起こされた時は、同じ時刻を予約し直す。
      if (Date.now() < due) return persist();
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
      if (alarmAt === due) {
        alarmAt = null;
        persist();
      }
    },
    dispose() {
      runtime.dispose();
      table.dispose();
    },
  };
}

/** ROULETTE の卓の Durable Object。共通の部屋が開始を頼み、試合中の接続を受ける。 */
export class RouletteTableRoom {
  private readonly host: ReturnType<typeof createDedicatedRoomObject>;

  constructor(context: DurableObjectState) {
    this.host = createDedicatedRoomObject<unknown, RouletteTableSeed, RoomMessage>(context, {
      key: "roulette-table",
      create: hostTable,
      readSeed,
      fromSeed: (seed) => ({ state: newRouletteTableState(seed), alarmAt: null }),
      notFound: { type: "error", code: "not_found" },
    });
  }

  fetch(request: Request) {
    return this.host.fetch(request);
  }

  alarm() {
    return this.host.alarm();
  }
}
