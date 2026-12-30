// 仕様の音の中身。GRAND SEVEN の効果音は Issue #221 の表、SPLENDER の音は整理の前の今の音。
import type { HeardPart } from "./fake-sound.ts";

const round = (value: number) => Math.round(value * 10_000) / 10_000;
const sorted = (parts: HeardPart[]) =>
  parts.sort((a, b) => a.at - b.at || a.sound.localeCompare(b.sound) || a.volume - b.volume);

/** SPLENDER の音(カードの音を含む)の全体の音量。圧縮はしない。 */
const CARD = "0.5";
const EFFECT = "0.45 compressor -10/8";

const tone = (
  at: number,
  wave: string,
  freq: number,
  volume: number,
  length: number,
  master = EFFECT,
) => ({
  at: Math.round(at * 1000),
  sound: `${wave} ${Math.round(freq * 10) / 10}`,
  volume: round(volume),
  length: Math.round(length * 1000),
  master,
});
/** 鐘は、高さの 1、2.76、5.4 倍を重ねる(音量は 1、0.3、0.1 倍、長さは 1、0.5、0.3 倍)。 */
const bell = (at: number, freq: number, volume: number, length: number, master = EFFECT) => [
  tone(at, "sine", freq, volume, length, master),
  tone(at, "sine", freq * 2.76, volume * 0.3, length * 0.5, master),
  tone(at, "sine", freq * 5.4, volume * 0.1, length * 0.3, master),
];
/** SPLENDER のやわらかい音は、高さの 1、2、3 倍を重ねる(音量は 1、0.35、0.15 倍、長さは 1、0.7、0.5 倍)。 */
const soft = (at: number, freq: number, volume: number, length: number) => [
  tone(at, "sine", freq, volume, length, CARD),
  tone(at, "sine", freq * 2, volume * 0.35, length * 0.7, CARD),
  tone(at, "sine", freq * 3, volume * 0.15, length * 0.5, CARD),
];
const bells = (freqs: number[], gap: number, volume: number, length: number, at = 0) =>
  freqs.flatMap((freq, index) => bell(at + index * gap, freq, volume, length));
const noise = (
  at: number,
  length: number,
  from: number,
  to: number,
  q: number,
  volume: number,
  peak: number,
  master = EFFECT,
) => ({
  at: Math.round(at * 1000),
  sound: `noise bandpass ${from}>${to} q${q} peak${peak}`,
  volume,
  length: Math.round(length * 1000),
  master,
});

export const SOUNDS = {
  gem: [2093, 2637, 3136, 4186].flatMap((freq, i) => bell(i * 0.055, freq, 0.22, 0.6, CARD)),
  reserve: [
    noise(0, 0.18, 3500, 900, 1.4, 0.4, 0.5, CARD),
    noise(0.24, 0.07, 700, 300, 1.2, 0.8, 0.05, CARD),
    tone(0.24, "sine", 150, 0.45, 0.12, CARD),
  ],
  upgrade: [
    ...[523, 659, 784].flatMap((freq, i) => soft(i * 0.11, freq, 0.28, 0.35)),
    ...bell(0.33, 1047, 0.34, 0.8, CARD),
  ],
  card: [
    noise(0, 0.22, 900, 6000, 1.6, 0.5, 0.6, CARD),
    noise(0.2, 0.05, 5000, 3000, 1, 0.4, 0.05, CARD),
  ],
  bonus: bells([1319, 1976], 0.12, 0.25, 0.8),
  double: [...bells([659, 988], 0.08, 0.22, 0.5), ...bells([1319, 1976], 0.08, 0.24, 1.1, 0.34)],
  freeze: [...bells([3136, 2637, 2093], 0.09, 0.13, 1.2), noise(0, 0.9, 9000, 5000, 3, 0.18, 0.15)],
  flipThree: [0, 1, 2].flatMap((i) => [
    noise(i * 0.18, 0.14, 900, 5500 + 600 * i, 1.6, 0.5, 0.7),
    tone(i * 0.18 + 0.13, "triangle", 880 * (1 + 0.26 * i), 0.2, 0.14),
  ]),
  secondChance: [
    tone(0, "sine", 523, 0.3, 0.15),
    tone(0.14, "sine", 784, 0.3, 0.15),
    ...bell(0.28, 1568, 0.3, 1),
  ],
  grandSeven: [
    ...bells([523, 587, 659, 784, 880, 988, 1047], 0.11, 0.17, 0.5),
    ...[523, 659, 784, 1047].map((freq) => tone(0.85, "triangle", freq, 0.13, 2)),
    ...bells([2093, 2637, 3136, 4186], 0.06, 0.1, 1.2, 0.9),
  ],
} satisfies Record<string, HeardPart[]>;

/** 出来事の始めから `ms` 後に、それぞれの音が鳴る時に聞こえる中身。 */
export const expected = (...cues: [keyof typeof SOUNDS, number][]) =>
  sorted(cues.flatMap(([name, ms]) => SOUNDS[name].map((part) => ({ ...part, at: part.at + ms }))));
