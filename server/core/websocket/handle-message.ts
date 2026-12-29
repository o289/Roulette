import type { RoomRequest } from "../../../shared/protocol.ts";
import { isNpcPreference } from "../../../shared/games/common/npc.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { CASINO_GAMES, type CasinoGameId } from "../../../shared/casino-games.ts";
// ROULETTE は共通の部屋で動くため、ここから読み取りを呼ぶ(読み込みのテストの例外)。
import { parseRouletteRequest } from "./parse-roulette-request.ts";

/** 受け取った文字列を、部屋への命令として読み取る。形が違う時は null。 */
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
    case "startGame":
    case "rematch":
    case "returnToWaiting":
    case "returnToSettings":
      return roundId !== null && !("settings" in message) ? { type: message.type, roundId } : null;
    default:
      return parseRouletteRequest(message, roundId);
  }
}
