import geometry from './wheel-geometry.json' with { type: 'json' };
import { DEFAULT_ROULETTE_VARIANT, JEWELRY_WHEEL_SCALE, type RouletteVariant } from '../../../shared/roulette.ts';

/** True on the position edge where the ball enters the lower pocket band. */
export function enteredPocketRegion(previous: { localRadius: number; ball: { y: number } } | null,
  current: { localRadius: number; ball: { y: number } }, variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT) {
  const scale = variant === 'jewelry' ? JEWELRY_WHEEL_SCALE : 1;
  const maxRadius = geometry.numberRing.outerRadius * scale + geometry.ballRadius;
  const maxHeight = geometry.numberRing.outerHeight * scale + 3 * geometry.ballRadius;
  const inside = current.localRadius <= maxRadius && current.ball.y <= maxHeight;
  return inside && (!previous || previous.localRadius > maxRadius || previous.ball.y > maxHeight);
}

/** Writes a quiet, irregular bed of dry ball contacts over a short wooden body. */
export function writeRollingSamples(samples: Float32Array, sampleRate: number, random = Math.random) {
  samples.fill(0);
  const seconds = samples.length / sampleRate;
  const ticks: { at: number; strength: number; width: number }[] = [];
  // A sparse, jittered event train avoids the regular pulse of a synthetic loop.
  let at = 0.035;
  while (at < seconds - 0.04) {
    at += 0.095 + random() * 0.16;
    ticks.push({ at, strength: 0.35 + random() * 0.65, width: 0.0007 + random() * 0.0013 });
  }
  // Build each contact tail once. The continuous colored bed keeps the wood present between ticks.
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
    // A softly colored noise floor evokes continuous ball-on-wood friction.
    coloredNoise += ((random() * 2 - 1) * 0.13 - coloredNoise) * 0.28;
    const t = i / sampleRate;
    let value = samples[i] + coloredNoise;
    // Small edge fades make the loop seam quiet without a conspicuous periodic swell.
    const edge = Math.min(1, t / 0.025, (seconds - t) / 0.025);
    samples[i] = Math.max(-0.55, Math.min(0.55, value * Math.max(0, edge)));
  }
  return samples;
}

/** Tight hard-plastic impact with a short, dull wooden resonance underneath. */
export function writeDropSamples(samples: Float32Array, sampleRate: number, random = Math.random) {
  const duration = samples.length / sampleRate;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const plastic = (random() * 2 - 1) * Math.exp(-t / 0.0045) * 0.56;
    const woodGrain = (random() * 2 - 1) * Math.exp(-t / 0.018) * 0.12;
    const woodBody = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t / 0.032) * 0.15;
    const edge = Math.min(1, (duration - t) / 0.004);
    samples[i] = Math.max(-0.85, Math.min(0.85, (plastic + woodGrain + woodBody) * Math.max(0, edge)));
  }
  return samples;
}
