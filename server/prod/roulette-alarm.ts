import type { RoomRound } from "../../shared/games/roulette/roulette-protocol.ts";
import {
  BET_CLOSE_MS,
  MAX_SETTLEMENT_WAIT_MS,
  RESULT_REVEAL_MS,
} from "../../shared/round-timing.ts";
import type { createRouletteRoom } from "../core/games/roulette/room.ts";
import type { RouletteState } from "../core/games/roulette/room-state.ts";
import type { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";

type Table = ReturnType<typeof createRouletteRoom>;
type Runtime = ReturnType<typeof createWheelRuntime>;

// ROULETTE の卓。オブジェクト再起動後はアラームで中断したタイマーを復旧する。
export function roundAlarmDelay(phase: RoomRound["phase"]): number | undefined {
  switch (phase) {
    case "closed":
      return BET_CLOSE_MS + 1_000;
    case "spinning":
      return 55_000;
    case "result":
      return RESULT_REVEAL_MS + 1_000;
    case "settling":
      return MAX_SETTLEMENT_WAIT_MS;
    default:
      return undefined;
  }
}

/** ROULETTE の今の段階で、卓を次に起こす時刻。予約しない段階は null。 */
export function rouletteAlarmAt(state: RouletteState, room: Table): number | null {
  const delay = roundAlarmDelay(state.round.phase);
  const match = state.deathmatch;
  return state.round.phase === "open"
    ? (match?.endsAt ?? null)
    : state.round.phase === "elimination"
      ? (match?.elimination?.endsAt ?? null)
      : state.round.phase === "presentation"
        ? (match?.competition?.presentation?.endsAt ?? null)
        : (room.bluffTransitionTime() ?? (delay === undefined ? null : Date.now() + delay));
}

/**
 * 予約の時刻が来た時に、ROULETTE の段階を次へ進める。
 *
 * @param restartRuntime ホイールの実行を作り直して返す
 */
export async function runRouletteAlarm({
  room,
  runtime,
  restartRuntime,
  round,
}: {
  room: Table;
  runtime: Runtime;
  restartRuntime(): Runtime;
  round: RoomRound;
}) {
  const { phase, id } = round;
  switch (phase) {
    case "open":
      room.expireBetting(id);
      break;
    case "closed":
      await runtime.startSpin(id);
      break;
    case "spinning":
      if (room.bluffSpin(id)) {
        await restartRuntime().resumeBluff(id);
        break;
      }
      restartRuntime();
      room.failSpin(id);
      break;
    case "result":
      room.beginSettlement();
      break;
    case "elimination":
      room.expireElimination(id);
      break;
    case "presentation":
      room.expirePresentation(id);
      break;
    case "bluffRole":
    case "bluffDiscussion":
    case "bluffVotes":
    case "bluffIdentity":
      room.expireBluff(id, phase);
      break;
    case "settling":
      room.expireSettlement(id);
      break;
  }
}

/** 回転の途中で読み直した卓を復旧する。BLUFF は続きを再生し、ほかはやり直しにする。 */
export function resumeRouletteSpin(room: Table, runtime: Runtime, roundId: number) {
  // 復元したWASMシミュレーションは回転途中から再開できない。固定済みBETを残して再試行する。
  if (room.bluffSpin(roundId)) void runtime.resumeBluff(roundId);
  else room.failSpin(roundId);
}
