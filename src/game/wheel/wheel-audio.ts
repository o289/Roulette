import geometry from "./wheel-geometry.json" with { type: "json" };
import {
  DEFAULT_ROULETTE_VARIANT,
  JEWELRY_WHEEL_SCALE,
  type RouletteVariant,
} from "../../../shared/roulette.ts";

/** ボールがポケット下部の帯に入る位置の境界でtrueを返す。 */
export function enteredPocketRegion(
  previous: { localRadius: number; ball: { y: number } } | null,
  current: { localRadius: number; ball: { y: number } },
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const scale = variant === "jewelry" ? JEWELRY_WHEEL_SCALE : 1;
  const maxRadius = geometry.numberRing.outerRadius * scale + geometry.ballRadius;
  const maxHeight = geometry.numberRing.outerHeight * scale + 3 * geometry.ballRadius;
  const inside = current.localRadius <= maxRadius && current.ball.y <= maxHeight;
  return inside && (!previous || previous.localRadius > maxRadius || previous.ball.y > maxHeight);
}

/** 短い木の響きに、控えめで不規則なボールの接触音を重ねる。 */
export function writeRollingSamples(
  samples: Float32Array,
  sampleRate: number,
  random = Math.random,
) {
  samples.fill(0);
  const seconds = samples.length / sampleRate;
  const ticks: { at: number; strength: number; width: number }[] = [];
  // 疎らで間隔に揺らぎのあるイベント列にして、合成ループ特有の規則的な脈動を避ける。
  let at = 0.035;
  while (at < seconds - 0.04) {
    at += 0.095 + random() * 0.16;
    ticks.push({ at, strength: 0.35 + random() * 0.65, width: 0.0007 + random() * 0.0013 });
  }
  // 接触音の余韻は一度だけ作る。連続する色付きノイズで、各音の間も木の響きを保つ。
  for (const tick of ticks) {
    const start = Math.floor(tick.at * sampleRate);
    const end = Math.min(samples.length, start + Math.ceil(sampleRate * 0.04));
    for (let i = start; i < end; i++) {
      const age = (i - start) / sampleRate;
      const grain = (random() * 2 - 1) * Math.exp(-age / tick.width);
      const body = Math.sin(2 * Math.PI * 205 * age) * Math.exp(-age / 0.027);
      samples[i] += tick.strength * (grain * 0.24 + body * 0.16) * Math.exp(-age / 0.012);
    }
  }
  let coloredNoise = 0;
  for (let i = 0; i < samples.length; i++) {
    // 柔らかく色付けしたノイズで、ボールが木の上を転がる連続音を表現する。
    coloredNoise += ((random() * 2 - 1) * 0.13 - coloredNoise) * 0.28;
    const t = i / sampleRate;
    let value = samples[i] + coloredNoise;
    // 短いフェードでループの継ぎ目を抑え、周期的な音量変化が目立たないようにする。
    const edge = Math.min(1, t / 0.025, (seconds - t) / 0.025);
    samples[i] = Math.max(-0.55, Math.min(0.55, value * Math.max(0, edge)));
  }
  return samples;
}

/** 硬いプラスチックの鋭い衝突音に、短く鈍い木の共鳴を重ねる。 */
export function writeDropSamples(samples: Float32Array, sampleRate: number, random = Math.random) {
  const duration = samples.length / sampleRate;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const plastic = (random() * 2 - 1) * Math.exp(-t / 0.0045) * 0.56;
    const woodGrain = (random() * 2 - 1) * Math.exp(-t / 0.018) * 0.12;
    const woodBody = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t / 0.032) * 0.15;
    const edge = Math.min(1, (duration - t) / 0.004);
    samples[i] = Math.max(
      -0.85,
      Math.min(0.85, (plastic + woodGrain + woodBody) * Math.max(0, edge)),
    );
  }
  return samples;
}
