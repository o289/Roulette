import type { RouletteVariant } from "../../../../../../shared/games/common/roulette.ts";
import {
  WheelPhysics,
  type WheelPhysicsState,
} from "../../../../../../shared/games/common/wheel/wheel-physics.ts";
import type { PreparedSpin } from "./round.ts";

export const BLUFF_FRAME_MS = 1000 / 30;

export async function simulateBluffSpin(variant: RouletteVariant, seed: number) {
  const physics = await WheelPhysics.create(variant);
  try {
    physics.launch(seed);
    const frames: WheelPhysicsState[] = [physics.state()];
    while (physics.spinning) {
      physics.advance(BLUFF_FRAME_MS / 1000);
      frames.push(physics.state());
    }
    const final = frames.at(-1)!;
    return final.finished && final.result !== null
      ? { seed, pocket: final.result, frames }
      : undefined;
  } finally {
    physics.dispose();
  }
}

export async function prepareBluffSpin(variant: RouletteVariant, restored?: PreparedSpin) {
  if (restored) {
    const replay = await simulateBluffSpin(variant, restored.seed);
    if (replay?.pocket !== restored.pocket)
      throw new Error("The restored BLUFF spin did not match the saved result.");
    return replay;
  }
  for (const seed of crypto.getRandomValues(new Uint32Array(4))) {
    const replay = await simulateBluffSpin(variant, seed);
    if (replay) return replay;
  }
  throw new Error("BLUFF could not prepare a settled spin.");
}
