import type { SplenderPhase } from "../../../shared/games/splender-roulette/splender-roulette.ts";

export type ActionSound = "gem" | "buy" | "reserve" | "upgrade";

/** 高さのある音。`bell` は、倍音を重ねた余韻のある音。 */
type Tone = { type: "tone"; freq: number; timbre: "bell" | "soft" | "plain" };
/** こすれる音。帯域をしぼった雑音の高さが `from` から `to` へ動く。`peak` は、最も大きくなる位置(0〜1)。 */
type Noise = { type: "noise"; from: number; to: number; q: number; peak: number };
/** 効果音を作る部品。`at` は開始からの秒数、`length` は長さ(秒)。 */
export type ActionSoundPart = { at: number; length: number; volume: number } & (Tone | Noise);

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

const tone = (
  at: number,
  freq: number,
  volume: number,
  length: number,
  timbre: Tone["timbre"] = "bell",
): ActionSoundPart => ({ type: "tone", at, freq, volume, length, timbre });
const noise = (
  at: number,
  length: number,
  from: number,
  to: number,
  q: number,
  volume: number,
  peak: number,
): ActionSoundPart => ({ type: "noise", at, length, from, to, q, volume, peak });

const PARTS: Record<ActionSound, readonly ActionSoundPart[]> = {
  // 宝石: 高い鈴が駆け上がる「キラン」。
  gem: [2093, 2637, 3136, 4186].map((freq, index) => tone(index * 0.055, freq, 0.22, 0.6)),
  // 購入: カードを切る「スカッ」と、当たる音。
  buy: [noise(0, 0.22, 900, 6000, 1.6, 0.5, 0.6), noise(0.2, 0.05, 5000, 3000, 1, 0.4, 0.05)],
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

export function actionSoundParts(kind: ActionSound): readonly ActionSoundPart[] {
  return PARTS[kind];
}
