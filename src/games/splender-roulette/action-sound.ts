import type { SplenderPhase } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { CARD_SOUND } from "../common/sound/card-sound.ts";
import { noise, tone, type SoundPart } from "../common/sound/sound-part.ts";

export type ActionSound = "gem" | "buy" | "reserve" | "upgrade";

const ACTION_SOUNDS: Partial<Record<SplenderPhase, ActionSound>> = {
  takingGems: "gem",
  buying: "buy",
  reserving: "reserve",
  upgrading: "upgrade",
};

/**
 * 段階の移り変わりから、鳴らす効果音を決める。
 * 前の段階がない時(画面を開いた直後、再接続の直後)と、同じ段階が続く時は鳴らさない。
 */
export function actionSound(
  previous: SplenderPhase | null,
  current: SplenderPhase,
): ActionSound | null {
  if (previous === null || previous === current) return null;
  return ACTION_SOUNDS[current] ?? null;
}

const PARTS: Record<ActionSound, readonly SoundPart[]> = {
  // 宝石: 高い鈴が駆け上がる「キラン」。
  gem: [2093, 2637, 3136, 4186].map((freq, index) => tone(index * 0.055, freq, 0.22, 0.6)),
  // 購入: カードの音(GRAND SEVEN と共通)。
  buy: CARD_SOUND.parts,
  // 予約: カードを滑らせて伏せる「スッ、パタッ」。
  reserve: [
    noise(0, 0.18, 3500, 900, 1.4, 0.4, 0.5),
    noise(0.24, 0.07, 700, 300, 1.2, 0.8, 0.05),
    tone(0.24, 150, 0.45, 0.12, "plain"),
  ],
  // 割引強化: 音が上がって、最後に鐘が鳴る。
  upgrade: [
    ...[523, 659, 784].map((freq, index) => tone(index * 0.11, freq, 0.28, 0.35, "soft")),
    tone(0.33, 1047, 0.34, 0.8),
  ],
};

export function actionSoundParts(kind: ActionSound): readonly SoundPart[] {
  return PARTS[kind];
}
