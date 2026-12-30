export const INITIAL_CHIPS_OPTIONS = [2_500, 5_000, 10_000, 20_000] as const;
export const ROUND_OPTIONS = [5, 7, 10] as const;
export const TURN_SECONDS_OPTIONS = [15, 30, 45, 60] as const;

export type GrandSevenSettings = {
  initialChips: (typeof INITIAL_CHIPS_OPTIONS)[number];
  rounds: (typeof ROUND_OPTIONS)[number];
  turnSeconds: (typeof TURN_SECONDS_OPTIONS)[number];
};

export const DEFAULT_GRAND_SEVEN_SETTINGS: GrandSevenSettings = {
  initialChips: 5_000,
  rounds: 7,
  turnSeconds: 30,
};

export function isGrandSevenSettings(value: unknown): value is GrandSevenSettings {
  if (typeof value !== "object" || value === null) return false;
  const { initialChips, rounds, turnSeconds } = value as Record<string, unknown>;
  return (
    (INITIAL_CHIPS_OPTIONS as readonly unknown[]).includes(initialChips) &&
    (ROUND_OPTIONS as readonly unknown[]).includes(rounds) &&
    (TURN_SECONDS_OPTIONS as readonly unknown[]).includes(turnSeconds)
  );
}
