import type { BluffView } from "../../../../../shared/games/roulette/modes/bluff.ts";
import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";

type Row = readonly [ChipOwner, string, number, number, number];

/** 確認画面用の見本。[席, 賭け先, 賭け金, 配当, 受け取る額(負なら払う額)]。 */
export function sampleIdentity(withLiar: boolean): Extract<BluffView, { stage: "identity" }> {
  const rows: readonly Row[] = withLiar
    ? [
        ["red", "赤", 1000, 2000, 2500],
        ["green", "赤", 1000, 2000, 1000],
        ["black", "黒", 1000, 0, 500],
        ["gold", "黒", 1000, 0, -500],
        ["blue", "赤", 1000, 2000, 1500],
      ]
    : [
        ["red", "赤", 1000, 2000, 2750],
        ["green", "赤", 1000, 2000, 1000],
        ["black", "黒", 1000, 0, 750],
      ];
  return {
    stage: "identity",
    since: 0,
    liar: withLiar ? "blue" : null,
    correct: ["red", "black"],
    wrong: withLiar ? ["green", "gold"] : ["green"],
    evidence: rows.map(([owner, label, stake, payout]) => ({
      owner,
      bets: [{ id: label, label, stake, payout, chance: 18 / 37 }],
      stake,
      payout,
      edits: 0,
    })),
    results: rows.map(([owner, , stake, payout, transfer]) => ({
      owner,
      stake,
      payout,
      adjustment: transfer - payout,
      transfer,
      net: transfer - stake,
    })),
  };
}
