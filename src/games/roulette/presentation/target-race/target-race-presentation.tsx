import type { RoomRound } from "../../../../../shared/games/roulette/roulette-protocol.ts";
import "../../../../styles/ranked-goal.css";

const amount = new Intl.NumberFormat("ja-JP");

export function showTargetAssets(phase?: RoomRound["phase"], standings = false) {
  return phase === "open" || phase === "spinning" || (phase === "presentation" && standings);
}

export function TargetAssets({ amount: goal, round }: { amount: number; round: number }) {
  return (
    <aside className="ranked-goal-card target-race-goal" aria-label="目標資産額">
      <span>TARGET ASSETS</span>
      <output>{amount.format(goal)}</output>
      <span>ROUND {round}</span>
    </aside>
  );
}
