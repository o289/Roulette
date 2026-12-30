import {
  bonusValue,
  numberValue,
  type GrandSevenCard,
} from "../../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenDrawResult } from "../../../../shared/games/grand-seven/events.ts";
import { SEVEN_TARGET } from "../../../../shared/games/grand-seven/rules.ts";
import type { Match, MatchPlayer } from "./match.ts";

/** 引いた1枚を、人かディーラーに反映する(重複、SECOND CHANCE、特殊カード)。 */
export function applyCard(
  match: Match,
  seat: MatchPlayer | "dealer",
  card: GrandSevenCard,
): { result: GrandSevenDrawResult; used?: GrandSevenCard } {
  const hand = seat === "dealer" ? match.dealer : seat;
  const { face } = card;
  if (numberValue(face) !== null) {
    if (hand.numbers.some((held) => held.face === face)) {
      const used = hand.secondChance;
      if (used) {
        hand.secondChance = null;
        match.discard += 2;
        return { result: "secondChance", used };
      }
      hand.bustCard = card;
      hand.status = "bust";
      hand.pendingFlipThree = 0;
      return { result: "bust" };
    }
    hand.numbers.push(card);
    if (hand.numbers.length < SEVEN_TARGET) return { result: "kept" };
    hand.status = "grandSeven";
    hand.pendingFlipThree = 0;
    return { result: "grandSeven" };
  }
  if (bonusValue(face) !== null) hand.bonuses.push(card);
  else if (face === "times2") hand.double = card;
  else if (face === "second") {
    if (hand.secondChance) {
      match.discard++;
      return { result: "discarded" };
    }
    hand.secondChance = card;
  } else if (seat !== "dealer") {
    // 自分で引いた FREEZE と FLIP THREE は、自分だけに効く(要件33)。
    seat.actions.push(card);
    if (face === "freeze") seat.frozen = true;
    else seat.pendingFlipThree++;
  } else {
    // ディーラーの札は、中央で見せて捨てる。配る間は全員に、ディーラーの番は FLIP THREE だけが自分に効く。
    match.discard++;
    if (match.stage === "deal") {
      for (const player of match.players) {
        if (player.status !== "playing") continue;
        if (face === "freeze") player.frozen = true;
        else player.pendingFlipThree++;
      }
    } else if (face === "three") match.dealer.pendingFlipThree++;
  }
  return { result: "kept" };
}
