import type { RoomRound } from "../../../../shared/games/roulette/roulette-protocol.ts";

export type RoundAction = "close" | "spin" | "result" | "settle" | "next";

export function advanceRound(
  round: RoomRound,
  action: RoundAction,
  winningPocket: number | null,
): RoomRound | null {
  switch (action) {
    case "close":
      return round.phase === "open" || round.phase === "retry"
        ? { ...round, phase: "closed" }
        : null;
    case "spin":
      return round.phase === "closed" ? { ...round, phase: "spinning" } : null;
    case "result":
      return round.phase === "spinning" && winningPocket !== null
        ? { id: round.id, phase: "result", number: winningPocket }
        : null;
    case "settle":
      return round.phase === "result" || round.phase === "bluffIdentity"
        ? { ...round, phase: "settling" }
        : null;
    case "next":
      return round.phase === "settling" ? { id: round.id + 1, phase: "open" } : null;
  }
}
