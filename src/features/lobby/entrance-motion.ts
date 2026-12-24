export const DOOR_MS = 1060;
export const WALK_MS = 2200;
const OPEN_ANGLE = Math.PI * 0.48;
const START = { depth: 5.65, height: 1.88, lookHeight: 1.75 };
const STOP = { depth: -3.85, height: 1.61, lookHeight: 1.49 };

export type EntrancePhase = "door" | "opening" | "walking" | "reception";
export type EntrancePose = {
  phase: EntrancePhase;
  doorAngle: number;
  depth: number;
  height: number;
  lookHeight: number;
};

function blend(from: number, to: number, progress: number) {
  return from + (to - from) * progress;
}

function smooth(progress: number) {
  const bounded = Math.min(1, Math.max(0, progress));
  return bounded * bounded * (3 - 2 * bounded);
}

export function entrancePose(elapsed: number, reducedMotion = false): EntrancePose {
  if (elapsed < 0) return { ...START, phase: "door", doorAngle: 0 };
  if (reducedMotion || elapsed >= DOOR_MS + WALK_MS) {
    return { ...STOP, phase: "reception", doorAngle: OPEN_ANGLE };
  }
  if (elapsed < DOOR_MS) {
    return { ...START, phase: "opening", doorAngle: OPEN_ANGLE * smooth(elapsed / DOOR_MS) };
  }
  const progress = smooth((elapsed - DOOR_MS) / WALK_MS);
  return {
    phase: "walking",
    doorAngle: OPEN_ANGLE,
    depth: blend(START.depth, STOP.depth, progress),
    height: blend(START.height, STOP.height, progress),
    lookHeight: blend(START.lookHeight, STOP.lookHeight, progress),
  };
}
