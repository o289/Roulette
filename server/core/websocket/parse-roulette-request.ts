import type { RoomRequest } from "../../../shared/protocol.ts";
import { readGameSettings } from "../../../shared/games/roulette/settings.ts";
import {
  CHIP_OWNERS,
  type ChipOwner,
  isChipDenomination,
} from "../../../shared/games/common/state/chip-model.ts";

/**
 * ROULETTE だけの命令(BET、回転、精算、ROULETTE のモード)を読み取る。違う形なら null。
 *
 * @param message JSONから読んだ、type を持つ値
 * @param roundId 読み取った回の番号。ない時は null
 * 使う部品:
 * - readGameSettings: 設定の形を確かめる
 * - isChipDenomination: コインの額かを確かめる
 */
export function parseRouletteRequest(
  message: object & { type: unknown },
  roundId: number | null,
): RoomRequest | null {
  switch (message.type) {
    case "endPractice":
      return { type: "endPractice" };
    case "place": {
      if (!("betId" in message) || typeof message.betId !== "string" || !("values" in message))
        return null;
      const { betId, values } = message;
      return roundId !== null &&
        Array.isArray(values) &&
        values.length > 0 &&
        values.every(isChipDenomination)
        ? { type: "place", betId, values, roundId }
        : null;
    }
    case "selectBluffVote":
      if (roundId === null || !("choice" in message)) return null;
      return message.choice === null ||
        (typeof message.choice === "string" && Object.hasOwn(CHIP_OWNERS, message.choice))
        ? {
            type: "selectBluffVote",
            roundId,
            choice: message.choice as ChipOwner | null,
          }
        : null;
    case "updateSettings": {
      if (roundId === null || !("settings" in message)) return null;
      const settings = readGameSettings(message.settings);
      return settings ? { type: "updateSettings", roundId, settings } : null;
    }
    case "exchange": {
      if (roundId === null || !("from" in message) || !("to" in message)) return null;
      const { from, to } = message;
      const count = "count" in message ? message.count : undefined;
      if (
        typeof from !== "number" ||
        typeof to !== "number" ||
        !isChipDenomination(from) ||
        !isChipDenomination(to)
      )
        return null;
      if (
        count !== undefined &&
        (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
      )
        return null;
      return { type: "exchange", from, to, count, roundId };
    }
    case "confirmBluffVote":
    case "closeBluffVote":
    case "confirmBet":
    case "undo":
    case "start":
    case "settlementDone":
      return roundId === null ? null : { type: message.type, roundId };
    default:
      return null;
  }
}
