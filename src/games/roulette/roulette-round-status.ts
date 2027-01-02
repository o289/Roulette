import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomRound } from "../../../shared/games/roulette/roulette-protocol.ts";

const ROUND_STATUS: Record<RoomRound["phase"], string> = {
  bluffPreparing: "回転を準備中",
  bluffRole: "役職通知",
  bluffDiscussion: "推理フェーズ",
  bluffVoting: "投票受付中",
  bluffVotes: "投票結果",
  bluffIdentity: "正体発表",
  open: "BET受付中",
  closed: "BET締切",
  spinning: "回転中",
  result: "結果発表",
  settling: "精算中",
  elimination: "脱落発表",
  presentation: "順位発表",
  retry: "回転をやり直せます",
  finished: "ゲーム終了",
};

/** ラウンド番号と、ROULETTE の段階の名前。 */
export function rouletteRoundStatus(room: RouletteViewSnapshot) {
  return ` · ラウンド ${room.deathmatch?.roundNumber ?? room.practice?.roundNumber ?? room.round.id} · ${
    room.round.phase === "spinning" && room.wheel?.finished
      ? "着地済み・結果待ち"
      : ROUND_STATUS[room.round.phase]
  }`;
}
