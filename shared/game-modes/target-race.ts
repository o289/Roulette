import { SIMPLE } from "./simple.ts";

const targetAssetsPreset = {
  label: "目標資産額",
  options: [10_000, 20_000, 30_000, 50_000, 75_000, 100_000],
  defaultValue: 20_000,
} as const;

export const TARGET_RACE = {
  ...SIMPLE,
  id: "target-race",
  name: "TARGET RACE",
  description: [
    {
      title: "勝利条件",
      text: [
        "精算後に目標資産額以上のプレイヤーがいると試合終了です。同時に到達した場合は最終資産額、同額なら累計BET額を比べ、両方が同じ場合は引き分けです。",
      ],
    },
    {
      title: "BETと脱落",
      text: [
        "ラウンド数に上限はなく、最低BET額は固定です。資産が最低BET額未満なら全額をBETし、精算後に資産が0になれば脱落します。",
      ],
    },
    {
      title: "早期終了",
      text: [
        "残り1人になればそのプレイヤーの勝利です。最後の生存者が全員同時に脱落した場合、そのラウンドで脱落した人だけの累計BET額で判定します。同額は引き分けです。",
      ],
    },
  ],
  presets: {
    initialFunds: SIMPLE.presets.initialFunds,
    targetAssets: targetAssetsPreset,
    minimumBet: SIMPLE.presets.minimumBet,
    betDurationSeconds: SIMPLE.presets.betDurationSeconds,
  },
} as const;
