import { JEWELRY_VARIANT_RULES } from "../../common/roulette-rules.ts";

export const DEATHMATCH = {
  id: "deathmatch",
  name: "DEATH MATCH",
  rouletteVariants: ["european", "american", "jewelry"],
  rouletteRules: JEWELRY_VARIANT_RULES,
  description: [
    {
      title: "ゲーム概要",
      text: ["最低BET額が段階的に増加します。最後までBETを続けられたプレイヤーが勝利します。"],
    },
    {
      title: "勝利条件",
      text: [
        "最後の1人になるまで生き残ったプレイヤーが勝利します。",
        "生存者が0人になった場合は、最後に同時脱落したプレイヤーの中で残存資産が最も多い人が勝利します。同額の場合は累計BET額で比較し、それも同額なら引き分けです。",
      ],
    },
    {
      title: "脱落条件",
      text: [
        "コインの配布・回収後に、資産が0か、次のラウンドの最低BET額を下回ったプレイヤーが脱落します。複数人が同時に脱落する場合もあります。",
      ],
    },
    {
      title: "BETルール",
      text: [
        "各ラウンドの合計BET額が最低BET額以上になるようにBETします。資産の範囲内で通常のBET先を選べます。",
        "全生存プレイヤーが確定すると、時間内でも受付を終了します。確定後の変更はできません。",
      ],
    },
    {
      title: "最低BET額の増加",
      text: [
        "設定したラウンド間隔ごとに、基準増加額にその間隔を掛けた金額だけ、最低BET額が増えます。",
      ],
    },
    {
      title: "自動BET",
      text: [
        "受付終了時に最低BET額に届かなければ、既存のBETは維持し、不足分だけを有効なBET先1か所にランダムで配置します。必要に応じてコインを自動で両替します。",
      ],
    },
    {
      title: "脱落後の観戦",
      text: ["脱落後はBETやコインの両替ができなくなり、ゲーム終了まで観戦できます。"],
    },
  ],
  presets: {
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
    minimumBetIncrease: {
      label: "最低BET基準増加額",
      options: [100, 250, 500, 1_000],
      defaultValue: 250,
    },
    increaseInterval: {
      label: "最低BET増加間隔",
      options: [1, 2, 3, 5],
      defaultValue: 1,
      unit: "ラウンド",
    },
    betDurationSeconds: {
      label: "BET受付時間",
      options: [15, 30, 60, 90, 120],
      defaultValue: 60,
      unit: "秒",
    },
  },
} as const;

export type DeathmatchSettings = {
  readonly [
    Key in keyof typeof DEATHMATCH.presets
  ]: (typeof DEATHMATCH.presets)[Key]["options"][number];
};
