import type { ChipOwner } from "../games/common/state/chip-model.ts";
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
        "当選結果の発表後に投票します。成功した人は、配当に加えて賭け金の半分を受け取ります。失敗した人は、配当と賭け金の大きい方の半分を失い、うそつきが受け取ります。うそつきは1人にでも見破られると当たり配当がなくなります。うそつきがいなければ、失敗した人の分は成功した人が分け、成功者もいなければディーラーが回収します。",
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
    liarFrequency: {
      label: "うそつきの出現方式",
      options: [0, 1],
      defaultValue: 0,
    },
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
export type BluffBet = {
  id: string;
  label: string;
  stake: number;
  payout: number;
  chance: number;
};
export type BluffEvidence = {
  owner: ChipOwner;
  bets: readonly BluffBet[];
  stake: number;
  payout: number;
  edits: number;
};

/** 1人分の収支。`adjustment` は推理による増減、`transfer` は受け取る額(負なら払う額)。 */
export type BluffResult = {
  owner: ChipOwner;
  stake: number;
  payout: number;
  adjustment: number;
  transfer: number;
  net: number;
};

export type BluffView =
  | {
      stage: "role";
      since: number;
      role?: "innocent" | "liar";
      pocket?: number;
    }
  | { stage: "betting"; pocket: number }
  | { stage: "discussion"; since: number }
  | {
      stage: "voting";
      since: number;
      evidence: readonly BluffEvidence[];
      confirmed: readonly ChipOwner[];
      choice?: BluffVote;
    }
  | {
      stage: "votes";
      since: number;
      votes: readonly { owner: ChipOwner; choice: BluffVote }[];
    }
  | {
      stage: "identity";
      since: number;
      liar: ChipOwner | null;
      correct: readonly ChipOwner[];
      wrong: readonly ChipOwner[];
      evidence: readonly BluffEvidence[];
      results: readonly BluffResult[];
    };
