/** 高さのある音。`timbre` は重ねる倍音(`bell` は余韻のある鐘)、`wave` は波形(省くとサイン波)。 */
type Tone = {
  type: "tone";
  freq: number;
  timbre: "bell" | "soft" | "plain";
  wave?: OscillatorType;
};
/** こすれる音。帯域をしぼった雑音の高さが `from` から `to` へ動く。`peak` は、最も大きくなる位置(0〜1)。 */
type Noise = { type: "noise"; from: number; to: number; q: number; peak: number };
/** 効果音を作る部品。`at` は開始からの秒数、`length` は長さ(秒)。 */
export type SoundPart = { at: number; length: number; volume: number } & (Tone | Noise);
/** 効果音1つ。`volume` は全体の音量。`compressor` は、大きすぎる音を抑える指定。 */
export type Sound = {
  volume: number;
  compressor?: { threshold: number; ratio: number };
  parts: readonly SoundPart[];
};

export const tone = (
  at: number,
  freq: number,
  volume: number,
  length: number,
  timbre: Tone["timbre"] = "bell",
  wave?: OscillatorType,
): SoundPart => ({ type: "tone", at, freq, volume, length, timbre, wave });

export const noise = (
  at: number,
  length: number,
  from: number,
  to: number,
  q: number,
  volume: number,
  peak: number,
): SoundPart => ({ type: "noise", at, length, from, to, q, volume, peak });
