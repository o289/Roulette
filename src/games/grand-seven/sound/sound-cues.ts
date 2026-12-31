import type { GrandSevenStep } from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { planCue, type EffectName } from "../presentation/effect-plan.ts";
import type { GrandSevenSound } from "./effect-sounds.ts";

/** 画面の演出のうち、音があるもの。 */
const EFFECT_SOUNDS: Partial<Record<EffectName, GrandSevenSound>> = {
  bonus: "bonus",
  double: "double",
  freeze: "freeze",
  flipThree: "flipThree",
  secondChance: "secondChance",
  grandSeven: "grandSeven",
};

/**
 * 出来事で鳴らす音と、時刻(出来事の始めからのミリ秒)。時刻は画面の演出の計画と同じにする。
 * 何席に効いても1回だけ鳴らす。動きを減らす設定では、すべて始めに鳴らす。
 */
export function soundCues(
  state: GrandSevenPublicState,
  step: GrandSevenStep,
  reducedMotion: boolean,
) {
  const cues = new Map<GrandSevenSound, number>();
  if (step.event.type === "draw" || step.event.type === "dealerReveal") cues.set("card", 0);
  for (const { name, startMs } of planCue(state, step).effects) {
    const sound = EFFECT_SOUNDS[name];
    if (sound) cues.set(sound, reducedMotion ? 0 : startMs);
  }
  return [...cues].map(([sound, atMs]) => ({ sound, atMs }));
}
