import type { RoomRequest } from "../../../shared/protocol.ts";
import { readGameSettings } from "../../../shared/game-modes/settings.ts";
import { isNpcPreference } from "../../../shared/game-modes/npc.ts";
import {
  CHIP_OWNERS,
  type ChipOwner,
  isChipDenomination,
} from "../../../src/game/state/chip-model.ts";
import { CASINO_GAMES, type CasinoGameId } from "../../../shared/casino-games.ts";

export function parseRoomRequest(raw: string): RoomRequest | null {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!message || typeof message !== "object" || !("type" in message)) return null;

  const roundId =
    "roundId" in message &&
    typeof message.roundId === "number" &&
    Number.isSafeInteger(message.roundId)
      ? message.roundId
      : null;
  switch (message.type) {
    case "leave":
      return "roundId" in message
        ? roundId === null
          ? null
          : { type: "leave", roundId }
        : { type: "leave" };
    case "endPractice":
      return { type: "endPractice" };
    case "enterGame": {
      if (
        roundId === null ||
        !("gameId" in message) ||
        typeof message.gameId !== "string" ||
        !CASINO_GAMES.some((game) => game.id === message.gameId) ||
        !("transitionId" in message) ||
        typeof message.transitionId !== "number" ||
        !Number.isSafeInteger(message.transitionId) ||
        message.transitionId < 0
      )
        return null;
      return {
        type: "enterGame",
        roundId,
        gameId: message.gameId as CasinoGameId,
        transitionId: message.transitionId,
      };
    }
    case "startSelectedGame":
    case "updateSelectedGameSettings": {
      if (
        roundId === null ||
        !("gameId" in message) ||
        typeof message.gameId !== "string" ||
        !CASINO_GAMES.some((game) => game.id === message.gameId)
      )
        return null;
      const gameId = message.gameId as CasinoGameId;
      if (message.type === "startSelectedGame") return { type: message.type, gameId, roundId };
      return "settings" in message
        ? { type: message.type, gameId, roundId, settings: message.settings }
        : null;
    }
    case "gameReady":
    case "gameFailed":
    case "returnToFloor":
      return roundId !== null &&
        "transitionId" in message &&
        typeof message.transitionId === "number" &&
        Number.isSafeInteger(message.transitionId) &&
        message.transitionId >= 0
        ? { type: message.type, roundId, transitionId: message.transitionId }
        : null;
    case "join": {
      if (!("token" in message)) return { type: "join" };
      return typeof message.token === "string" && /^[a-f0-9-]{36}$/.test(message.token)
        ? { type: "join", token: message.token }
        : null;
    }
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
    case "confirmBluffVote":
    case "closeBluffVote":
    case "addNpc":
      return roundId === null ? null : { type: message.type, roundId };
    case "removeNpc":
    case "configureNpc": {
      if (
        roundId === null ||
        !("owner" in message) ||
        typeof message.owner !== "string" ||
        !Object.hasOwn(CHIP_OWNERS, message.owner)
      )
        return null;
      const owner = message.owner as ChipOwner;
      if (message.type === "removeNpc") return { type: "removeNpc", roundId, owner };
      return "preference" in message && isNpcPreference(message.preference)
        ? {
            type: "configureNpc",
            roundId,
            owner,
            preference: message.preference,
          }
        : null;
    }
    case "updateSettings": {
      if (roundId === null || !("settings" in message)) return null;
      const settings = readGameSettings(message.settings);
      return settings ? { type: "updateSettings", roundId, settings } : null;
    }
    case "startGame":
    case "rematch":
    case "returnToWaiting":
    case "returnToSettings":
      return roundId !== null && !("settings" in message) ? { type: message.type, roundId } : null;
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
    case "confirmBet":
    case "undo":
    case "start":
    case "settlementDone":
      return roundId === null ? null : { type: message.type, roundId };
    default:
      return null;
  }
}
