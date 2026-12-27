import { BET_DURATION } from "../../common/bet-duration.ts";
import { JEWELRY_VARIANT_RULES } from "../../common/roulette-rules.ts";
import { STANDARD_PRESETS } from "../standard-presets.ts";

export const SIMPLE = {
  id: "simple",
  name: "SIMPLE",
  rouletteVariants: STANDARD_PRESETS.rouletteVariants,
  rouletteRules: JEWELRY_VARIANT_RULES,
  description: [
    {
      title: "勝利条件",
      text: [
        "規定ラウンド終了時に資産が最も多いプレイヤーが勝ちます。同額の場合は累計BET額を比べ、両方が同じ場合は引き分けです。",
      ],
    },
    {
      title: "BETと脱落",
      text: [
        "最低BET額は固定です。資産が最低BET額を下回った場合は全額をBETします。精算後に資産が0になれば脱落し、残り1人になれば試合を終了します。",
      ],
    },
  ],
  presets: {
    rounds: {
      label: "規定ラウンド数",
      options: [3, 5, 10, 15, 20, 30],
      defaultValue: 10,
      unit: "ラウンド",
    },
    initialFunds: STANDARD_PRESETS.initialFunds,
    minimumBet: STANDARD_PRESETS.initialMinimumBet,
    betDurationSeconds: BET_DURATION,
  },
} as const;
