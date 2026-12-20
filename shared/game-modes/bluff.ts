import type { ChipOwner } from "../../src/game/state/chip-model.ts";
import { SIMPLE } from "./simple.ts";

export const BLUFF = {
  ...SIMPLE,
  id: "bluff",
  name: "BLUFF",
  description: [
    {
      title: "うそつきは誰だ？",
      text: [
        "各ラウンドの当選結果を、うそつきだけがBET前に知ります。ALWAYSでは毎回1人、RANDOMでは75%の確率で1人が選ばれます。",
      ],
    },
    {
      title: "投票と配当",
      text: [
        "当選結果の発表後に投票します。正解者はうそつきの配当を分け合い、不正解者の配当はうそつきが受け取ります。うそつきがいなければ、不正解者の配当は正解者が分け、正解者もいなければディーラーが回収します。",
      ],
    },
    {
      title: "終了条件",
      text: [
        "3〜6人で開始し、設定ラウンドの完了または生存者が2人以下になった時点で終了します。最終資産額、同額なら累計BET額を比べます。",
      ],
    },
  ],
  presets: {
    ...SIMPLE.presets,
    liarFrequency: { label: "うそつきの出現方式", options: [0, 1], defaultValue: 0 },
  },
} as const;

export const BLUFF_TIMING = {
  role: 3100,
  discussion: 2200,
  votes: 2900,
  identity: 4300,
  hostClose: 60_000,
} as const;

export const bluffFrequencyLabel = (value: number) => (value === 1 ? "ALWAYS" : "RANDOM");
export type BluffVote = ChipOwner | null;
export type BluffBet = { id: string; label: string; stake: number; payout: number; chance: number };
export type BluffEvidence = {
  owner: ChipOwner;
  bets: readonly BluffBet[];
  stake: number;
  payout: number;
  edits: number;
};

export type BluffView =
  | { stage: "role"; since: number; role?: "innocent" | "liar"; pocket?: number }
  | { stage: "betting"; pocket: number }
  | { stage: "discussion"; since: number }
  | {
      stage: "voting";
      since: number;
      evidence: readonly BluffEvidence[];
      confirmed: readonly ChipOwner[];
      choice?: BluffVote;
    }
  | { stage: "votes"; since: number; votes: readonly { owner: ChipOwner; choice: BluffVote }[] }
  | {
      stage: "identity";
      since: number;
      liar: ChipOwner | null;
      correct: readonly ChipOwner[];
      wrong: readonly ChipOwner[];
    };
