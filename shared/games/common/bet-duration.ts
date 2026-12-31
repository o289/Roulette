/** BET受付時間の選択肢と初期値。ROULETTE の各モードと SPLENDER ROULETTE で同じ。 */
export const BET_DURATION = {
  label: "BET受付時間",
  options: [15, 30, 60, 90, 120],
  defaultValue: 60,
  unit: "秒",
} as const;
