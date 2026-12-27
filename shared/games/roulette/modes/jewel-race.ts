import { SIMPLE } from "./simple.ts";
import { JEWELRY_VARIANT_RULES } from "../../common/roulette-rules.ts";
import type { JewelPocket } from "../../common/roulette.ts";

export const JEWEL_RACE = {
  id: "jewelRace",
  name: "JEWEL RACE",
  rouletteVariants: ["jewelry"],
  rouletteRules: JEWELRY_VARIANT_RULES,
  description: [
    {
      title: "宝石で終了",
      text: [
        "規定回数目の宝石が出たラウンドを精算してから、資産と累計BET額で勝敗を決めます。宝石ストレートは元金込み54倍、全宝石BETは元金込み21倍です。",
      ],
    },
    {
      title: "BETと脱落",
      text: [
        "最低BET額は固定です。資産が最低BET額に届かなければ全額をBETします。資産が0になったプレイヤーは脱落し、生存者が1人になった場合も終了します。",
      ],
    },
  ],
  presets: {
    jewelTarget: {
      label: "宝石の規定出現回数",
      options: [1, 2, 3, 5, 10],
      defaultValue: 3,
      unit: "回",
    },
    initialFunds: SIMPLE.presets.initialFunds,
    minimumBet: SIMPLE.presets.minimumBet,
    betDurationSeconds: SIMPLE.presets.betDurationSeconds,
  },
} as const;

export type JewelRaceProgress = Readonly<{
  count: number;
  target: number;
  reveal?: Readonly<{ roundId: number; pocket: JewelPocket["id"]; startsAt: number }>;
}>;
