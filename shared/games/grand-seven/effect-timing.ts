import { CARD_MOTION_MS } from "../common/card-timing.ts";
import { MATCH_OUTCOME_MS } from "../../round-timing.ts";
import { bonusValue } from "./cards.ts";
import type { GrandSevenEvent, GrandSevenStep } from "./events.ts";

export const GRAND_SEVEN_EFFECT_MS = {
  // #190 要件76の値
  draw: CARD_MOTION_MS.draw,
  bust: 3_800,
  bonus: 2_700,
  double: 3_200,
  freeze: 2_100,
  secondChance: 3_200,
  flipThreeStart: 1_700,
  flipThreeDraw: 1_500,
  // 仮の値(#203 が調整してよい)
  roundStart: 1_000,
  deal: CARD_MOTION_MS.deal,
  dealSpecial: 1_500, // 配布の SECOND CHANCE と FLIP THREE(中央で見せてから置く。#190 の要件33)
  flipThreeEnd: 800,
  discard: 800,
  grandSeven: 3_000,
  cashOut: 1_200,
  dealerReveal: CARD_MOTION_MS.reveal,
  settlementPerSeat: 1_200,
} as const;

/**
 * draw: result が bust / secondChance / grandSeven ならその値。次に face が plus* / times2 / freeze ならその値。
 * 次に配布の second / three なら dealSpecial。
 * 次に result が discarded なら discard。残りは source が flipThree なら flipThreeDraw、deal なら deal、ほかは draw。
 * settlement: settlementPerSeat × 人数。finished: MATCH_OUTCOME_MS(shared/round-timing.ts)。
 */
export function grandSevenEffectMs(event: GrandSevenEvent): number {
  if (event.type === "settlement")
    return GRAND_SEVEN_EFFECT_MS.settlementPerSeat * event.results.length;
  if (event.type === "finished") return MATCH_OUTCOME_MS;
  if (event.type !== "draw") return GRAND_SEVEN_EFFECT_MS[event.type];

  const { result, source } = event;
  const { face } = event.card;
  if (result === "bust" || result === "secondChance" || result === "grandSeven")
    return GRAND_SEVEN_EFFECT_MS[result];
  if (face !== null && bonusValue(face) !== null) return GRAND_SEVEN_EFFECT_MS.bonus;
  if (face === "times2") return GRAND_SEVEN_EFFECT_MS.double;
  if (face === "freeze") return GRAND_SEVEN_EFFECT_MS.freeze;
  if (source === "deal" && (face === "second" || face === "three"))
    return GRAND_SEVEN_EFFECT_MS.dealSpecial;
  if (result === "discarded") return GRAND_SEVEN_EFFECT_MS.discard;
  if (source === "flipThree") return GRAND_SEVEN_EFFECT_MS.flipThreeDraw;
  if (source === "deal") return GRAND_SEVEN_EFFECT_MS.deal;
  return GRAND_SEVEN_EFFECT_MS.draw;
}

export const grandSevenStepPlaying = (step: GrandSevenStep, now: number) =>
  now < step.startedAt + grandSevenEffectMs(step.event);
