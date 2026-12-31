import type {
  DeathmatchState,
  DeathmatchStatistics,
} from "../../../../../../shared/games/roulette/public-room-state.ts";
import type { ChipOwner } from "../../../../../../shared/games/common/state/chip-model.ts";
import type { SettlementPlan } from "../../../../../../shared/games/common/state/roulette-settlement.ts";
import { participants } from "./rules.ts";

export function startStatistics(match: DeathmatchState, funds: number): DeathmatchStatistics {
  return {
    maxPayout: 0,
    series: Object.fromEntries(
      participants(match).map(([owner]) => [owner, [{ round: 0, assets: funds }]]),
    ),
  };
}

export function recordSettlement(
  previous: DeathmatchStatistics | undefined,
  before: DeathmatchState,
  after: DeathmatchState,
  plan: SettlementPlan,
  initialFunds: number,
): DeathmatchStatistics {
  const initial = previous ?? startStatistics(before, initialFunds);
  const series = { ...initial.series };
  const paid = new Map<ChipOwner, number>();
  for (const { players } of plan.winning)
    for (const { owner, amount } of players) {
      paid.set(owner, (paid.get(owner) ?? 0) + amount);
    }
  for (const { owner, amount } of plan.directPayouts ?? []) paid.set(owner, amount);
  for (const [owner, player] of participants(after)) {
    if (before.players[owner]?.eliminated) continue;
    series[owner] = [
      ...(series[owner] ?? []),
      { round: before.roundNumber, assets: player.assets },
    ];
  }
  return {
    maxPayout: Math.max(initial.maxPayout, ...paid.values()),
    series,
    ...(initial.partial || (!previous && before.roundNumber > 1) ? { partial: true } : {}),
  };
}
