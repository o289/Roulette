import { BOARD_BETS, type BetKind } from "../../../shared/games/common/board/board-model.ts";
import type { ChipDenomination } from "../../../shared/games/common/state/chip-model.ts";
import type { LocalRoom } from "../../network/local-room.ts";

/** 配当の演出のために置く、複数の枠。盤面の枠を種類ごとに無作為に選ぶ(出目は指定しない)。 */
const SAMPLE_BET_PLAN: readonly { kind: BetKind; count: number; values: ChipDenomination[] }[] = [
  { kind: "straight", count: 3, values: [10] },
  { kind: "split", count: 1, values: [10, 5] },
  { kind: "dozen", count: 1, values: [100] },
  { kind: "outside", count: 2, values: [100] },
];

function pickRandom<T>(items: readonly T[], count: number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (picked.length < count && pool.length > 0) {
    picked.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return picked;
}

/** 本番と同じコマンドで、複数の枠にBETを置いてから、ラウンドを始める。 */
export function playSampleRound(room: Pick<LocalRoom, "send">) {
  for (const { kind, count, values } of SAMPLE_BET_PLAN) {
    for (const bet of pickRandom(
      BOARD_BETS.filter((candidate) => candidate.type === kind),
      count,
    )) {
      room.send({ type: "place", betId: bet.id, values });
    }
  }
  room.send({ type: "start" });
}
