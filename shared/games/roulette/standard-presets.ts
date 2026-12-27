/** SIMPLE と DEATHMATCH が同じ値を使う、初期資産、初期最低BET額、盤の種類。 */
export const STANDARD_PRESETS = {
  initialFunds: {
    label: "初期資産",
    options: [2_500, 5_000, 10_000, 20_000],
    defaultValue: 5_000,
  },
  initialMinimumBet: {
    label: "初期最低BET額",
    options: [100, 250, 500, 1_000],
    defaultValue: 250,
  },
  rouletteVariants: ["european", "american", "jewelry"],
} as const;
