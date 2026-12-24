import geometry from "./wheel-geometry.json" with { type: "json" };
import type { WheelPhysicsState } from "./wheel-physics.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  JEWELRY_WHEEL_SCALE,
  type RouletteVariant,
} from "../../../shared/roulette.ts";

export function wheelGeometryForVariant(variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT) {
  const scale = variant === "jewelry" ? JEWELRY_WHEEL_SCALE : 1;
  const scaleValue = (value: unknown, key = ""): unknown => {
    if (Array.isArray(value)) return value.map((item) => scaleValue(item));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([name, item]) => [name, scaleValue(item, name)]),
      );
    return typeof value === "number" && key !== "count" && key !== "ballRadius"
      ? value * scale
      : value;
  };
  return scale === 1 ? geometry : (scaleValue(geometry) as typeof geometry);
}

export function trackLaunchPose(
  speed: number,
  angle = 0,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const wheel = wheelGeometryForVariant(variant);
  const track = wheel.track;
  let best = { score: Infinity, radius: 0, height: 0, slope: 0 };
  for (let i = 2; i < track.length - 1; i++) {
    const [r0, h0] = track[i],
      [r1, h1] = track[i + 1];
    const slope = (h1 - h0) / (r1 - r0);
    const cosBank = 1 / Math.hypot(1, slope),
      sinBank = slope * cosBank;
    const radius = (r0 + r1) / 2 - sinBank * (wheel.ballRadius + 0.00012);
    const score = Math.abs(speed * speed - 9.81 * radius * slope);
    if (score < best.score) {
      best = {
        score,
        radius,
        height: (h0 + h1) / 2 + cosBank * (wheel.ballRadius + 0.00012),
        slope,
      };
    }
  }
  const cosBank = 1 / Math.hypot(1, best.slope);
  const sinBank = best.slope * cosBank;
  return {
    x: Math.sin(angle) * best.radius,
    y: best.height,
    z: -Math.cos(angle) * best.radius,
    cosBank,
    sinBank,
  };
}

export const INITIAL_BALL = trackLaunchPose(2.465);
export const INITIAL_ROTOR_SPEED = 0.35;

export function openingWheelState(
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
): WheelPhysicsState {
  const { x, y, z } = trackLaunchPose(2.465, 0, variant);
  const localRadius = Math.hypot(x, z);
  return {
    ball: { x, y, z },
    ballRotation: { x: 0, y: 0, z: 0, w: 1 },
    rotorAngle: 0,
    rotorSpeed: INITIAL_ROTOR_SPEED,
    localRadius,
    elapsed: 0,
    ballSpeed: 0,
    relativeSpeed: INITIAL_ROTOR_SPEED * localRadius,
    spinning: false,
    finished: false,
    result: null,
  };
}
