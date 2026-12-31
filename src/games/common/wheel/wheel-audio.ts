import geometry from "../../../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import {
  DEFAULT_ROULETTE_VARIANT,
  JEWELRY_WHEEL_SCALE,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";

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

/** ボールが盤の上をこの角度だけ進むたびに、接触音を1回鳴らす(1周に8回)。 */
const TICK_ANGLE = Math.PI / 4;
/** 1回の確認でこれより大きく動いた場合は、位置が飛んだとみなして鳴らさない。 */
const JUMP_ANGLE = Math.PI / 2;
/** この速さ(m/s)以上は、音の高さと大きさを最大にする。発射速度に合わせる。 */
const FULL_SOUND_SPEED = 3.3;

/** ボールが進んだ角度を数え、接触音を鳴らす時にtrueを返す。速いほど短い間隔になる。 */
export function createTickCounter() {
  let previous: number | null = null;
  let travelled = 0;
  return {
    push(ball: { x: number; z: number }) {
      const angle = Math.atan2(ball.x, -ball.z);
      const step =
        previous === null
          ? 0
          : Math.abs(Math.atan2(Math.sin(angle - previous), Math.cos(angle - previous)));
      previous = angle;
      if (step > JUMP_ANGLE) {
        travelled = 0;
        return false;
      }
      travelled += step;
      if (travelled < TICK_ANGLE) return false;
      travelled %= TICK_ANGLE;
      return true;
    },
    reset() {
      previous = null;
      travelled = 0;
    },
  };
}

/** ボールの速さに応じた、転がる音の高さ・こもり具合と、音量。 */
export function rollingSoundSettings(ballSpeed: number) {
  const speed = Math.min(1, ballSpeed / FULL_SOUND_SPEED);
  return {
    playbackRate: 0.6 + speed * 0.8,
    cutoff: 1200 + speed * 3200,
    gain: 0.012 + speed * 0.064,
  };
}

/** ボールが木の上を転がる連続音。接触音は、ボールの動きに合わせて別に鳴らす。 */
export function writeRollingSamples(
  samples: Float32Array,
  sampleRate: number,
  random = Math.random,
) {
  const seconds = samples.length / sampleRate;
  let coloredNoise = 0;
  for (let i = 0; i < samples.length; i++) {
    // 柔らかく色付けしたノイズで、ボールが木の上を転がる連続音を表現する。
    coloredNoise += ((random() * 2 - 1) * 0.13 - coloredNoise) * 0.28;
    const t = i / sampleRate;
    // 短いフェードでループの継ぎ目を抑え、周期的な音量変化が目立たないようにする。
    const edge = Math.min(1, t / 0.025, (seconds - t) / 0.025);
    samples[i] = coloredNoise * Math.max(0, edge);
  }
  return samples;
}

/** 短い木の響きを持つ、ボールの接触音1回分。 */
export function writeTickSamples(samples: Float32Array, sampleRate: number, random = Math.random) {
  for (let i = 0; i < samples.length; i++) {
    const age = i / sampleRate;
    const grain = (random() * 2 - 1) * Math.exp(-age / 0.0012);
    const body = Math.sin(2 * Math.PI * 205 * age) * Math.exp(-age / 0.027);
    samples[i] = (grain * 0.24 + body * 0.16) * Math.exp(-age / 0.012);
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
