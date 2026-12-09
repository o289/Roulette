import RAPIER from '@dimforge/rapier3d-compat';
import { EUROPEAN_ORDER } from '../../../shared/roulette.ts';
import geometry from './wheel-geometry.json' with { type: 'json' };

const TAU = Math.PI * 2;
const FIXED_DT = 1 / 120;
let rapierInitialization: Promise<void> | null = null;

export type WheelPhysicsState = {
  ball: { x: number; y: number; z: number };
  ballSpeed: number;
  rotorAngle: number;
  rotorSpeed: number;
  elapsed: number;
  spinning: boolean;
  finished: boolean;
  result: number | null;
  localRadius: number;
  relativeSpeed: number;
  ballRotation: { x: number; y: number; z: number; w: number };
};

export class WheelPhysics {
  readonly world: RAPIER.World;
  private rotor: RAPIER.RigidBody;
  private ball: RAPIER.RigidBody;
  private fixedAccumulator = 0;
  private launchIndex = 0;
  private rotorSign = 1;
  private settlingTime = 0;
  private settlingPocket: number | null = null;
  private winner: number | null = null;
  angle = 0;
  elapsed = 0;
  rotorSpeed = 0.35;
  spinning = false;
  finished = false;

  private constructor(world: RAPIER.World, rotor: RAPIER.RigidBody, ball: RAPIER.RigidBody) {
    this.world = world; this.rotor = rotor; this.ball = ball;
  }

  static async create() {
    rapierInitialization ??= RAPIER.init();
    await rapierInitialization;
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.lengthUnit = 0.09;
    world.maxCcdSubsteps = 4;
    world.timestep = FIXED_DT;
    world.integrationParameters.numSolverIterations = 8;
    world.integrationParameters.numInternalPgsIterations = 2;
    const base = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.01, 2).setTranslation(0, -0.09, 0).setRestitution(0.08).setFriction(0.8), base);
    const { track, trackWallTop, cone, pockets, numberRing, deflectors } = geometry;
    const meshFlags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED;
    const runningSurface = radialSurface([...track, [track.at(-1)![0], trackWallTop]], 192);
    world.createCollider(RAPIER.ColliderDesc.trimesh(runningSurface.vertices, runningSurface.indices, meshFlags)
      .setFriction(0.1).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.04).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min), base);
    for (let i = 0; i < deflectors.count; i++) {
      const angle = (i + 0.5) * TAU / deflectors.count;
      const { vertices, indices } = ballStop(angle);
      world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, meshFlags)
        .setFriction(0.15).setRestitution(0.12), base);
    }
    const rotor = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const rotorSurface = radialSurface([
      [0, cone.innerHeight], [cone.innerRadius, cone.innerHeight],
      ...Array.from({ length: 22 }, (_, i) => {
        const t = (i + 1) / 22;
        return [
          cone.innerRadius + t * (cone.outerRadius - cone.innerRadius),
          cone.innerHeight + t * (cone.outerHeight - cone.innerHeight) + 0.006 * (t * t - t),
        ];
      }),
      [pockets.innerRadius, pockets.floorHeight],
    ], 128);
    world.createCollider(RAPIER.ColliderDesc.trimesh(rotorSurface.vertices, rotorSurface.indices, meshFlags)
      .setFriction(0.18).setRestitution(0.12), rotor);
    const pocketSurface = radialSurface([
      [pockets.innerRadius, pockets.floorHeight],
      [pockets.innerRadius + 0.005, pockets.floorHeight + 0.0014],
      [pockets.innerRadius + 0.010, pockets.floorHeight],
      [pockets.outerRadius - 0.007, pockets.floorHeight],
      [pockets.outerRadius - 0.002, pockets.floorHeight + 0.0036],
      [pockets.outerRadius, pockets.floorHeight + 0.008],
      [pockets.outerRadius, pockets.outerLipHeight],
      [numberRing.outerRadius, numberRing.outerHeight],
    ], 185);
    world.createCollider(RAPIER.ColliderDesc.trimesh(pocketSurface.vertices, pocketSurface.indices, meshFlags)
      .setFriction(0.3).setRestitution(0.16), rotor);
    for (let i = 0; i < EUROPEAN_ORDER.length; i++) {
      const a = (i + 0.5) * TAU / EUROPEAN_ORDER.length;
      const { vertices, indices } = pocketSeparator(a);
      world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, meshFlags)
        .setFriction(0.18).setRestitution(0.38), rotor);
    }
    const start = trackLaunchPose(2.465);
    const ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(start.x, start.y, start.z)
      .setLinearDamping(0.009).setAngularDamping(0.01).setCcdEnabled(true));
    world.createCollider(RAPIER.ColliderDesc.ball(geometry.ballRadius).setDensity(930).setFriction(0.13).setRestitution(0.58), ball);
    return new WheelPhysics(world, rotor, ball);
  }

  launch(seed?: number) {
    // Alternating launch directions keep every spin opposite to its predecessor.
    this.launchIndex++;
    const direction = this.launchIndex % 2 ? 1 : -1;
    const random = seededRandom(seed ?? (Date.now() + this.launchIndex * 7919));
    const angle = random() * TAU;
    const speed = 2.30 + random() * 0.19;
    this.elapsed = 0; this.settlingTime = 0; this.settlingPocket = null; this.winner = null; this.finished = false; this.spinning = true;
    this.rotorSign = -direction;
    this.rotorSpeed = -direction * (0.31 + random() * 0.16);
    this.angle += random() * 0.4;
    const pose = trackLaunchPose(speed, angle);
    this.ball.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
    // Positive angle is clockwise from the top of the rotor (x=sin(a), z=-cos(a)).
    this.ball.setLinvel({ x: Math.cos(angle) * direction * speed, y: 0, z: Math.sin(angle) * direction * speed }, true);
    const spin = speed * direction / geometry.ballRadius;
    this.ball.setAngvel({ x: pose.cosBank * Math.sin(angle) * spin, y: pose.sinBank * spin,
      z: -pose.cosBank * Math.cos(angle) * spin }, true);
  }

  reset() {
    this.elapsed = 0; this.settlingTime = 0; this.settlingPocket = null; this.winner = null; this.finished = false; this.spinning = false;
    this.rotorSpeed = 0.35;
    const start = trackLaunchPose(2.465);
    this.ball.setTranslation({ x: start.x, y: start.y, z: start.z }, true);
    this.ball.setLinvel({ x: 0, y: 0, z: 0 }, true); this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  advance(realDelta: number) {
    // Do not discard time on slow frames. The fixed accumulator keeps Rapier independent of render FPS.
    this.fixedAccumulator += Math.max(realDelta, 0);
    while (this.fixedAccumulator >= FIXED_DT) {
      if (this.spinning) {
        // Gently slows over the cycle; no winning pocket is selected or injected.
        this.rotorSpeed = this.rotorSign * Math.max(0.19, Math.abs(this.rotorSpeed) - FIXED_DT * 0.0018);
      }
      // Keep the unwrapped angle so the rotor quaternion remains hemisphere-continuous at full turns.
      this.angle += this.rotorSpeed * FIXED_DT;
      this.rotor.setNextKinematicRotation(yawQuat(-this.angle));
      this.world.step();
      this.fixedAccumulator -= FIXED_DT;
      if (this.spinning) {
        this.elapsed += FIXED_DT;
        const pocket = this.restingPocket();
        if (pocket !== null && pocket === this.settlingPocket) this.settlingTime += FIXED_DT;
        else { this.settlingTime = 0; this.settlingPocket = pocket; }
        if (this.settlingTime >= 1.25) { this.spinning = false; this.finished = true; this.winner = this.settlingPocket; }
        if (this.elapsed > 45) this.spinning = false;
      }
    }
  }

  state(): WheelPhysicsState {
    const p = this.ball.translation(), v = this.ball.linvel(), w = this.ball.angvel(), q = this.ball.rotation();
    const radial = Math.hypot(p.x, p.z);
    const angularRate = radial > 0.001 ? (p.x * v.z - p.z * v.x) / (radial * radial) : 0;
    const tangential = Math.abs((angularRate - this.rotorSpeed) * radial);
    const radialSpeed = radial > 0.001 ? (p.x * v.x + p.z * v.z) / radial : 0;
    return { ball: { x: p.x, y: p.y, z: p.z }, ballSpeed: Math.hypot(v.x, v.y, v.z), rotorAngle: this.angle,
      rotorSpeed: this.rotorSpeed, elapsed: this.elapsed, spinning: this.spinning, finished: this.finished,
      result: this.finished ? this.winner : null, localRadius: radial, relativeSpeed: Math.hypot(tangential, radialSpeed, v.y, Math.hypot(w.x, w.z) * geometry.ballRadius),
      ballRotation: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }

  private resultAt(x: number, z: number) {
    // Read the ball angle in rotor-local coordinates; only accept a number once it actually rests in the pocket band.
    const radius = Math.hypot(x, z);
    if (radius < 0.238 || radius > 0.322) return null;
    const local = Math.atan2(x, -z) - this.angle;
    const index = ((Math.round(local / (TAU / 37)) % 37) + 37) % 37;
    return EUROPEAN_ORDER[index];
  }

  private restingPocket() {
    const s = this.state();
    if (!(s.localRadius >= 0.238 && s.localRadius <= 0.322 && s.ball.y >= 0.024 && s.ball.y <= 0.072 && s.relativeSpeed < 0.14)) return null;
    return this.resultAt(s.ball.x, s.ball.z);
  }

  dispose() { this.world.free(); }
}

export async function runPhysicsDiagnostics(count = 8, frameRate = 120) {
  const outcomes: Array<{ seed: number; result: number | null; elapsed: number; radius: number; height: number }> = [];
  for (let i = 1; i <= count; i++) {
    const physics = await WheelPhysics.create();
    const seed = i * 104729;
    physics.launch(seed);
    let simSteps = 0;
    while (physics.spinning && simSteps < 45 * frameRate) { physics.advance(1 / frameRate); simSteps++; }
    const state = physics.state();
    outcomes.push({ seed, result: state.result, elapsed: state.elapsed, radius: state.localRadius, height: state.ball.y });
    physics.dispose();
  }
  const valid = outcomes.every((outcome) => outcome.result !== null && outcome.result >= 0 && outcome.result <= 36 &&
    outcome.radius >= 0.238 && outcome.radius <= 0.322 && outcome.height >= 0.024 && outcome.height <= 0.072);
  return { valid, outcomes, distinctResults: new Set(outcomes.map((outcome) => outcome.result)).size };
}

export async function runConsecutiveDiagnostics(count = 50, frameRate = 60) {
  const physics = await WheelPhysics.create();
  const outcomes: Array<{ spin: number; result: number | null; elapsed: number; radius: number; height: number }> = [];
  for (let i = 1; i <= count; i++) {
    physics.launch(i * 104729);
    let frames = 0;
    while (physics.spinning && frames < 45 * frameRate) { physics.advance(1 / frameRate); frames++; }
    const state = physics.state();
    outcomes.push({ spin: i, result: state.result, elapsed: state.elapsed, radius: state.localRadius, height: state.ball.y });
  }
  physics.dispose();
  const valid = outcomes.every((outcome) => outcome.result !== null && outcome.result >= 0 && outcome.result <= 36 &&
    outcome.radius >= 0.238 && outcome.radius <= 0.322 && outcome.height >= 0.024 && outcome.height <= 0.072);
  return { valid, outcomes, distinctResults: new Set(outcomes.map((outcome) => outcome.result)).size };
}

export async function runConcurrentInitializationCheck() {
  const [first, second] = await Promise.all([WheelPhysics.create(), WheelPhysics.create()]);
  first.dispose();
  second.launch(104729);
  second.advance(1 / 60);
  const state = second.state();
  second.dispose();
  return Number.isFinite(state.ballSpeed) && state.ballSpeed > 0 && state.spinning;
}

function yawQuat(yaw: number) { return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }; }
function radialSurface(profile: number[][], segments: number) {
  const vertices: number[] = [], indices: number[] = [];
  const stride = profile.length;
  for (let i = 0; i < segments; i++) {
    const a = i * TAU / segments;
    const current = i * stride;
    const next = ((i + 1) % segments) * stride;
    for (const [radius, height] of profile) vertices.push(Math.sin(a) * radius, height, -Math.cos(a) * radius);
    for (let row = 0; row < stride - 1; row++) {
      const x = current + row, y = next + row;
      indices.push(x, y, x + 1, y, y + 1, x + 1);
    }
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function localPoint(a: number, radius: number, offset: number, height: number) {
  return [Math.sin(a) * radius + Math.cos(a) * offset, height,
    -Math.cos(a) * radius + Math.sin(a) * offset];
}

function trackHeight(radius: number) {
  const track = geometry.track;
  const hi = track.findIndex(([r], i) => i > 0 && radius <= r);
  if (hi < 0) return track.at(-1)![1];
  const [[r0, h0], [r1, h1]] = track.slice(hi - 1, hi + 1);
  return h0 + (h1 - h0) * (radius - r0) / (r1 - r0);
}

function trackLaunchPose(speed: number, angle = 0) {
  const track = geometry.track;
  let best = { score: Infinity, radius: 0, height: 0, slope: 0 };
  for (let i = 2; i < track.length - 1; i++) {
    const [r0, h0] = track[i], [r1, h1] = track[i + 1];
    const slope = (h1 - h0) / (r1 - r0);
    const cosBank = 1 / Math.hypot(1, slope), sinBank = slope * cosBank;
    const radius = (r0 + r1) / 2 - sinBank * (geometry.ballRadius + 0.00012);
    const score = Math.abs(speed * speed - 9.81 * radius * slope);
    if (score < best.score) {
      best = { score, radius, height: (h0 + h1) / 2 + cosBank * (geometry.ballRadius + 0.00012), slope };
    }
  }
  const cosBank = 1 / Math.hypot(1, best.slope);
  const sinBank = best.slope * cosBank;
  return { x: Math.sin(angle) * best.radius, y: best.height, z: -Math.cos(angle) * best.radius, cosBank, sinBank };
}

function ballStop(a: number) {
  const { radius, radialHalf: l, widthHalf: w, height, topLift } = geometry.deflectors;
  const outline = [[0, -l], [0.74 * w, -0.23 * l], [w, 0], [0.74 * w, 0.26 * l], [0, l],
    [-0.74 * w, 0.26 * l], [-w, 0], [-0.74 * w, -0.23 * l]];
  const outlineVertices = outline.flatMap(([offset, delta]) => {
    const r = radius + delta;
    return localPoint(a, r, offset, trackHeight(Math.hypot(r, offset)) - 0.0005);
  });
  const vertices = Float32Array.from([...outlineVertices, ...localPoint(a, radius, 0, height + topLift),
    ...localPoint(a, radius - 0.003, 0, height + 0.003)]);
  const indices = outline.flatMap((_, i) => [i, (i + 1) % 8, i >= 1 && i <= 5 ? 8 : 9]);
  return { vertices, indices: Uint32Array.from([...indices, 1, 8, 9, 6, 9, 8]) };
}

function pocketSeparator(a: number) {
  const { innerRadius: r0, outerRadius: r1, fretHeight, floorHeight, fretWidth } = geometry.pockets;
  const profile = [[r0, 0.009], [r0 + 0.002, 0.008], [r0 + 0.010, 0.0015],
    [(r0 + r1) / 2, 0], [r1 - 0.007, 0.002], [r1 - 0.001, 0.007], [r1, 0.007]];
  const width = fretWidth / 2;
  const vertices = profile.flatMap(([radius, rise]) => [
    ...localPoint(a, radius, -width, floorHeight), ...localPoint(a, radius, width, floorHeight),
    ...localPoint(a, radius, width, fretHeight + rise), ...localPoint(a, radius, -width, fretHeight + rise),
  ]);
  const indices = [0, 2, 1, 0, 3, 2];
  for (let station = 0; station < profile.length - 1; station++) {
    for (let side = 0; side < 4; side++) {
      const x = station * 4 + side, y = station * 4 + (side + 1) % 4;
      indices.push(x, y, y + 4, x, y + 4, x + 4);
    }
  }
  const end = (profile.length - 1) * 4;
  indices.push(end, end + 1, end + 2, end, end + 2, end + 3);
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 0x100000000; };
}
