import { MathUtils, Quaternion } from "three";
import type { WheelPhysicsState } from "../../../../shared/games/common/wheel/wheel-physics.ts";

const PLAYBACK_DELAY_MS = 75;
const MAX_FRAMES = 12;

export class WheelPlayback {
  private frames: { time: number; state: WheelPhysicsState }[] = [];
  private readonly rotation = new Quaternion();
  private readonly targetRotation = new Quaternion();

  push(state: WheelPhysicsState, snap: boolean) {
    if (snap) this.frames.length = 0;
    this.frames.push({ time: performance.now(), state });
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
  }

  sample(now: number): WheelPhysicsState | undefined {
    const time = now - PLAYBACK_DELAY_MS;
    while (this.frames.length >= 2 && this.frames[1].time <= time) this.frames.shift();
    const [previous, next] = this.frames;
    if (!next || previous.time >= time) return previous?.state;

    const a = previous.state,
      b = next.state;
    const blend = (time - previous.time) / (next.time - previous.time);
    const { lerp } = MathUtils;
    const ball = {
      x: lerp(a.ball.x, b.ball.x, blend),
      y: lerp(a.ball.y, b.ball.y, blend),
      z: lerp(a.ball.z, b.ball.z, blend),
    };
    const q = a.ballRotation,
      r = b.ballRotation;
    const { x, y, z, w } = this.rotation
      .set(q.x, q.y, q.z, q.w)
      .slerp(this.targetRotation.set(r.x, r.y, r.z, r.w), blend);
    return {
      ...a,
      ball,
      ballRotation: { x, y, z, w },
      rotorAngle: lerp(a.rotorAngle, b.rotorAngle, blend),
      elapsed: lerp(a.elapsed, b.elapsed, blend),
      ballSpeed: lerp(a.ballSpeed, b.ballSpeed, blend),
      localRadius: Math.hypot(ball.x, ball.z),
    };
  }
}
