import type { ChipOwner } from "../common/state/chip-model.ts";
import type { GrandSevenCard, GrandSevenHiddenCard } from "./cards.ts";

export type GrandSevenSeat = ChipOwner | "dealer";
export type GrandSevenDrawResult = "kept" | "bust" | "secondChance" | "grandSeven" | "discarded";
export type GrandSevenResult = "win" | "push" | "lose";

export type GrandSevenEvent =
  | { type: "roundStart"; round: number; bets: { owner: ChipOwner; amount: number }[] }
  | {
      type: "draw";
      to: GrandSevenSeat;
      source: "deal" | "turn" | "flipThree" | "dealer";
      card: GrandSevenCard | GrandSevenHiddenCard;
      result: GrandSevenDrawResult;
      used?: GrandSevenCard; // 使った SECOND CHANCE
      addBet?: number; // このドローで確定した追加BET
    }
  | { type: "flipThreeStart"; to: GrandSevenSeat }
  | { type: "flipThreeEnd"; to: GrandSevenSeat; aborted: boolean }
  | { type: "cashOut"; owner: ChipOwner; multiplier: number; payout: number }
  | {
      type: "dealerReveal";
      card: GrandSevenCard;
      result: "kept" | "bust" | "secondChance";
      used?: GrandSevenCard;
    }
  | {
      type: "settlement";
      results: { owner: ChipOwner; result: GrandSevenResult; received: number }[];
    }
  | { type: "finished"; winners: ChipOwner[] };

export type GrandSevenStep = { seq: number; startedAt: number; event: GrandSevenEvent };
