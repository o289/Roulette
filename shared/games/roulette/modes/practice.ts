import { JEWELRY_VARIANT_RULES } from "../../common/roulette-rules.ts";

/** 練習で1人が盤に置けるチップの枚数。部屋の状態が保存の上限を超えないようにする。 */
export const PRACTICE_CHIP_LIMIT = 50;

export const PRACTICE = {
  id: "practice",
  name: "PRACTICE MODE",
  rouletteVariants: ["european", "american", "jewelry"],
  rouletteRules: JEWELRY_VARIANT_RULES,
  description: [
    { title: "プラクティスモード", text: ["2〜6人でBET、ルーレットの回転、配当を練習できます。"] },
    {
      title: "BETルール",
      text: [
        `コインは全額面で無制限ですが、盤に置けるのは1人${PRACTICE_CHIP_LIMIT}枚までです。最低BET額や制限時間はありません。全員がBETを確定すると回転します。`,
      ],
    },
    {
      title: "ラウンド進行",
      text: [
        "通常と同じルールで配当を計算します。脱落や勝敗はなく、配当後は次のBET受付を始めます。",
      ],
    },
    {
      title: "練習の終了",
      text: ["ホストはいつでも練習を終了できます。全員が同じ部屋の待機画面に戻ります。"],
    },
  ],
  presets: {},
} as const;
