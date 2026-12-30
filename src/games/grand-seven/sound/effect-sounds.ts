import { CARD_SOUND } from "../../common/sound/card-sound.ts";
import { noise, tone, type Sound, type SoundPart } from "../../common/sound/sound-part.ts";

export type GrandSevenSound =
  | "card"
  | "bonus"
  | "double"
  | "freeze"
  | "flipThree"
  | "secondChance"
  | "grandSeven";

/** 特殊効果の音(Issue #221 の表)。 */
const effect = (...parts: SoundPart[]): Sound => ({
  volume: 0.45,
  compressor: { threshold: -10, ratio: 8 },
  parts,
});
/** 鐘を `gap` 秒ずつ遅らせて並べる。 */
const bells = (freqs: number[], gap: number, volume: number, length: number, at = 0) =>
  freqs.map((freq, index) => tone(at + index * gap, freq, volume, length));
const sine = (at: number, freq: number, volume: number, length: number) =>
  tone(at, freq, volume, length, "plain");
const triangle = (at: number, freq: number, volume: number, length: number) =>
  tone(at, freq, volume, length, "plain", "triangle");

export const GRAND_SEVEN_SOUNDS: Record<GrandSevenSound, Sound> = {
  card: CARD_SOUND,
  // 鐘2つ。
  bonus: effect(...bells([1319, 1976], 0.12, 0.25, 0.8)),
  // 2回の鐘(同じ形を、高くもう一度)。
  double: effect(
    ...bells([659, 988], 0.08, 0.22, 0.5),
    ...bells([1319, 1976], 0.08, 0.24, 1.1, 0.34),
  ),
  // 氷のきらめき。
  freeze: effect(
    ...bells([3136, 2637, 2093], 0.09, 0.13, 1.2),
    noise(0, 0.9, 9000, 5000, 3, 0.18, 0.15),
  ),
  // カード3枚。
  flipThree: effect(
    ...[0, 1, 2].flatMap((i) => [
      noise(i * 0.18, 0.14, 900, 5500 + i * 600, 1.6, 0.5, 0.7),
      triangle(i * 0.18 + 0.13, 880 * (1 + i * 0.26), 0.2, 0.14),
    ]),
  ),
  // 復活の3音。
  secondChance: effect(
    sine(0, 523, 0.3, 0.15),
    sine(0.14, 784, 0.3, 0.15),
    tone(0.28, 1568, 0.3, 1),
  ),
  // 7つの鐘を駆け上がって、大きな和音。
  grandSeven: effect(
    ...bells([523, 587, 659, 784, 880, 988, 1047], 0.11, 0.17, 0.5),
    ...[523, 659, 784, 1047].map((freq) => triangle(0.85, freq, 0.13, 2)),
    ...bells([2093, 2637, 3136, 4186], 0.06, 0.1, 1.2, 0.9),
  ),
};
