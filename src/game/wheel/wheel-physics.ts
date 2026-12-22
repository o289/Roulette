import RAPIER from "@dimforge/rapier3d-compat";
import {
  INITIAL_ROTOR_SPEED,
  trackLaunchPose,
  wheelGeometryForVariant,
} from "./wheel-launch-pose.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  pocketOrder,
  type RouletteVariant,
} from "../../../shared/roulette.ts";
import geometry from "./wheel-geometry.json" with { type: "json" };

const TAU = Math.PI * 2;
// Rapierは1刻みで回せる角度に上限(π/4 rad)がある。刻みが粗いとボールの自転が削られ、
// ボールが滑って急に減速するため、発射速度で転がれる細かさにする(480Hzで約3.4m/s)。
const FIXED_DT = 1 / 480;
/** 発射速度(m/s)の下限と、乱数で足す幅。 */
const LAUNCH_SPEED = 3.1;
const LAUNCH_SPEED_RANGE = 0.2;
/** レーンを回る間の空気抵抗。大きいほど早く遅くなる。 */
const BALL_LINEAR_DAMPING = 0.05;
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
  private readonly pockets: readonly number[];
  private readonly geometry: typeof geometry;
  private readonly variant: RouletteVariant;
  private fixedAccumulator = 0;
  private launchIndex = 0;
  private rotorSign = 1;
  private settlingTime = 0;
  private settlingPocket: number | null = null;
  private winner: number | null = null;
  angle = 0;
  elapsed = 0;
  rotorSpeed = INITIAL_ROTOR_SPEED;
  spinning = false;
  finished = false;

  private constructor(
    world: RAPIER.World,
    rotor: RAPIER.RigidBody,
    ball: RAPIER.RigidBody,
    pockets: readonly number[],
    variant: RouletteVariant,
  ) {
    this.world = world;
    this.rotor = rotor;
    this.ball = ball;
    this.pockets = pockets;
    this.variant = variant;
    this.geometry = wheelGeometryForVariant(variant);
  }

  static async create(variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT) {
    const order = pocketOrder(variant);
    rapierInitialization ??= RAPIER.init();
    await rapierInitialization;
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.lengthUnit = 0.09;
    world.maxCcdSubsteps = 4;
    world.timestep = FIXED_DT;
    world.integrationParameters.numSolverIterations = 8;
    world.integrationParameters.numInternalPgsIterations = 2;
    const base = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(2, 0.01, 2)
        .setTranslation(0, -0.09, 0)
        .setRestitution(0.08)
        .setFriction(0.8),
      base,
    );
    const wheel = wheelGeometryForVariant(variant);
    const { track, trackWallTop, cone, pockets, numberRing, deflectors } = wheel;
    const meshFlags = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED;
    const runningSurface = radialSurface([...track, [track.at(-1)![0], trackWallTop]], 192);
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(runningSurface.vertices, runningSurface.indices, meshFlags)
        .setFriction(0.1)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        .setRestitution(0.04)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min),
      base,
    );
    for (let i = 0; i < deflectors.count; i++) {
      const angle = ((i + 0.5) * TAU) / deflectors.count;
      const { vertices, indices } = ballStop(angle, wheel);
      world.createCollider(
        RAPIER.ColliderDesc.trimesh(vertices, indices, meshFlags)
          .setFriction(0.15)
          .setRestitution(0.12),
        base,
      );
    }
    const rotor = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const rotorSurface = radialSurface(
      [
        [0, cone.innerHeight],
        [cone.innerRadius, cone.innerHeight],
        ...Array.from({ length: 22 }, (_, i) => {
          const t = (i + 1) / 22;
          return [
            cone.innerRadius + t * (cone.outerRadius - cone.innerRadius),
            cone.innerHeight + t * (cone.outerHeight - cone.innerHeight) + 0.006 * (t * t - t),
          ];
        }),
        [pockets.innerRadius, pockets.floorHeight],
      ],
      128,
    );
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(rotorSurface.vertices, rotorSurface.indices, meshFlags)
        .setFriction(0.18)
        .setRestitution(0.12),
      rotor,
    );
    const pocketSurface = radialSurface(
      [
        [pockets.innerRadius, pockets.floorHeight],
        [pockets.innerRadius + 0.005, pockets.floorHeight + 0.0014],
        [pockets.innerRadius + 0.01, pockets.floorHeight],
        [pockets.outerRadius - 0.007, pockets.floorHeight],
        [pockets.outerRadius - 0.002, pockets.floorHeight + 0.0036],
        [pockets.outerRadius, pockets.floorHeight + 0.008],
        [pockets.outerRadius, pockets.outerLipHeight],
        [numberRing.outerRadius, numberRing.outerHeight],
      ],
      5 * order.length,
    );
    world.createCollider(
      RAPIER.ColliderDesc.trimesh(pocketSurface.vertices, pocketSurface.indices, meshFlags)
        .setFriction(0.3)
        .setRestitution(0.16),
      rotor,
    );
    for (let i = 0; i < order.length; i++) {
      const a = ((i + 0.5) * TAU) / order.length;
      const { vertices, indices } = pocketSeparator(a, wheel);
      world.createCollider(
        RAPIER.ColliderDesc.trimesh(vertices, indices, meshFlags)
          .setFriction(0.18)
          .setRestitution(0.38),
        rotor,
      );
    }
    const start = trackLaunchPose(2.465, 0, variant);
    const ball = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(start.x, start.y, start.z)
        .setLinearDamping(BALL_LINEAR_DAMPING)
        .setAngularDamping(0.01)
        .setCcdEnabled(true),
    );
    world.createCollider(
      RAPIER.ColliderDesc.ball(wheel.ballRadius)
        .setDensity(930)
        .setFriction(0.13)
        .setRestitution(0.58),
      ball,
    );
    return new WheelPhysics(world, rotor, ball, order, variant);
  }

  launch(seed?: number) {
    // 発射方向を交互に切り替え、回転方向も前回と逆にする。
    this.launchIndex++;
    const direction = this.launchIndex % 2 ? 1 : -1;
    const random = seededRandom(seed ?? Date.now() + this.launchIndex * 7919);
    const angle = random() * TAU;
    const speed = LAUNCH_SPEED + random() * LAUNCH_SPEED_RANGE;
    this.elapsed = 0;
    this.settlingTime = 0;
    this.settlingPocket = null;
    this.winner = null;
    this.finished = false;
    this.spinning = true;
    this.rotorSign = -direction;
    this.rotorSpeed = -direction * (0.31 + random() * 0.16);
    this.angle += random() * 0.4;
    const pose = trackLaunchPose(speed, angle, this.variant);
    this.ball.setTranslation({ x: pose.x, y: pose.y, z: pose.z }, true);
    // 正の角度はローター上端から時計回り（x=sin(a), z=-cos(a)）。
    this.ball.setLinvel(
      { x: Math.cos(angle) * direction * speed, y: 0, z: Math.sin(angle) * direction * speed },
      true,
    );
    const spin = (speed * direction) / this.geometry.ballRadius;
    this.ball.setAngvel(
      {
        x: pose.cosBank * Math.sin(angle) * spin,
        y: pose.sinBank * spin,
        z: -pose.cosBank * Math.cos(angle) * spin,
      },
      true,
    );
  }

  reset() {
    this.elapsed = 0;
    this.settlingTime = 0;
    this.settlingPocket = null;
    this.winner = null;
    this.finished = false;
    this.spinning = false;
    this.rotorSpeed = INITIAL_ROTOR_SPEED;
    const start = trackLaunchPose(2.465, 0, this.variant);
    this.ball.setTranslation({ x: start.x, y: start.y, z: start.z }, true);
    this.ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  advance(realDelta: number) {
    // 低速フレームでも経過時間を捨てない。固定刻みの蓄積処理でRapierを描画FPSから独立させる。
    this.fixedAccumulator += Math.max(realDelta, 0);
    while (this.fixedAccumulator >= FIXED_DT) {
      if (this.spinning) {
        // 回転中はゆるやかに減速する。当選ポケットを選択・注入しない。
        this.rotorSpeed =
          this.rotorSign * Math.max(0.19, Math.abs(this.rotorSpeed) - FIXED_DT * 0.0018);
      }
      // 角度を折り返さず保持し、ローターの四元数が一周ごとに不連続にならないようにする。
      this.angle += this.rotorSpeed * FIXED_DT;
      this.rotor.setNextKinematicRotation(yawQuat(-this.angle));
      this.world.step();
      this.fixedAccumulator -= FIXED_DT;
      if (this.spinning) {
        const ballPosition = this.ball.translation();
        const pocketBand =
          this.variant === "jewelry" &&
          Math.hypot(ballPosition.x, ballPosition.z) >= this.geometry.pockets.innerRadius - 0.009 &&
          Math.hypot(ballPosition.x, ballPosition.z) <=
            this.geometry.numberRing.outerRadius + 0.002 &&
          ballPosition.y <= this.geometry.numberRing.outerHeight + 0.02;
        // 深い金色のポケット受けでボールを段階的に受け止める。減衰は
        // ボールが実際に受け部に入った間だけ適用し、発射時の挙動は変えない。
        this.ball.setLinearDamping(pocketBand ? 1.8 : BALL_LINEAR_DAMPING);
        this.ball.setAngularDamping(pocketBand ? 1.2 : 0.01);
        this.elapsed += FIXED_DT;
        const pocket = this.restingPocket();
        if (pocket !== null && pocket === this.settlingPocket) this.settlingTime += FIXED_DT;
        else {
          this.settlingTime = 0;
          this.settlingPocket = pocket;
        }
        if (this.settlingTime >= 1.25) {
          this.spinning = false;
          this.finished = true;
          this.winner = this.settlingPocket;
        }
        if (this.elapsed > 45) this.spinning = false;
      }
    }
  }

  state(): WheelPhysicsState {
    const p = this.ball.translation(),
      v = this.ball.linvel(),
      w = this.ball.angvel(),
      q = this.ball.rotation();
    const radial = Math.hypot(p.x, p.z);
    const angularRate = radial > 0.001 ? (p.x * v.z - p.z * v.x) / (radial * radial) : 0;
    const tangential = Math.abs((angularRate - this.rotorSpeed) * radial);
    const radialSpeed = radial > 0.001 ? (p.x * v.x + p.z * v.z) / radial : 0;
    return {
      ball: { x: p.x, y: p.y, z: p.z },
      ballSpeed: Math.hypot(v.x, v.y, v.z),
      rotorAngle: this.angle,
      rotorSpeed: this.rotorSpeed,
      elapsed: this.elapsed,
      spinning: this.spinning,
      finished: this.finished,
      result: this.finished ? this.winner : null,
      localRadius: radial,
      relativeSpeed: Math.hypot(
        tangential,
        radialSpeed,
        v.y,
        Math.hypot(w.x, w.z) * this.geometry.ballRadius,
      ),
      ballRotation: { x: q.x, y: q.y, z: q.z, w: q.w },
    };
  }

  private resultAt(x: number, z: number) {
    // ボール角度をローターのローカル座標で読み、ポケット帯で実際に静止した場合のみ数字を確定する。
    const radius = Math.hypot(x, z);
    if (
      radius < this.geometry.pockets.innerRadius - 0.009 ||
      radius > this.geometry.numberRing.outerRadius + 0.002
    )
      return null;
    const local = Math.atan2(x, -z) - this.angle;
    const count = this.pockets.length;
    const index = ((Math.round(local / (TAU / count)) % count) + count) % count;
    return this.pockets[index];
  }

  private restingPocket() {
    const s = this.state();
    if (
      !(
        s.localRadius >= this.geometry.pockets.innerRadius - 0.009 &&
        s.localRadius <= this.geometry.numberRing.outerRadius + 0.002 &&
        s.ball.y >= this.geometry.pockets.floorHeight + 0.003 &&
        s.ball.y <= this.geometry.numberRing.outerHeight + 0.02 &&
        s.relativeSpeed < 0.14
      )
    )
      return null;
    return this.resultAt(s.ball.x, s.ball.z);
  }

  dispose() {
    this.world.free();
  }
}

export async function runPhysicsDiagnostics(
  count = 8,
  frameRate = 120,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const outcomes: Array<{
    seed: number;
    result: number | null;
    elapsed: number;
    radius: number;
    height: number;
  }> = [];
  for (let i = 1; i <= count; i++) {
    const physics = await WheelPhysics.create(variant);
    const seed = i * 104729;
    physics.launch(seed);
    let simSteps = 0;
    while (physics.spinning && simSteps < 45 * frameRate) {
      physics.advance(1 / frameRate);
      simSteps++;
    }
    const state = physics.state();
    outcomes.push({
      seed,
      result: state.result,
      elapsed: state.elapsed,
      radius: state.localRadius,
      height: state.ball.y,
    });
    physics.dispose();
  }
  const wheel = wheelGeometryForVariant(variant);
  const valid = outcomes.every(
    (outcome) =>
      outcome.result !== null &&
      pocketOrder(variant).includes(outcome.result) &&
      outcome.radius >= wheel.pockets.innerRadius - 0.009 &&
      outcome.radius <= wheel.numberRing.outerRadius + 0.002 &&
      outcome.height >= wheel.pockets.floorHeight + 0.003 &&
      outcome.height <= wheel.numberRing.outerHeight + 0.02,
  );
  return {
    valid,
    outcomes,
    distinctResults: new Set(outcomes.map((outcome) => outcome.result)).size,
  };
}

export async function runConsecutiveDiagnostics(
  count = 50,
  frameRate = 60,
  variant: RouletteVariant = DEFAULT_ROULETTE_VARIANT,
) {
  const physics = await WheelPhysics.create(variant);
  const outcomes: Array<{
    spin: number;
    result: number | null;
    elapsed: number;
    radius: number;
    height: number;
  }> = [];
  for (let i = 1; i <= count; i++) {
    physics.launch(i * 104729);
    let frames = 0;
    while (physics.spinning && frames < 45 * frameRate) {
      physics.advance(1 / frameRate);
      frames++;
    }
    const state = physics.state();
    outcomes.push({
      spin: i,
      result: state.result,
      elapsed: state.elapsed,
      radius: state.localRadius,
      height: state.ball.y,
    });
  }
  physics.dispose();
  const wheel = wheelGeometryForVariant(variant);
  const valid = outcomes.every(
    (outcome) =>
      outcome.result !== null &&
      pocketOrder(variant).includes(outcome.result) &&
      outcome.radius >= wheel.pockets.innerRadius - 0.009 &&
      outcome.radius <= wheel.numberRing.outerRadius + 0.002 &&
      outcome.height >= wheel.pockets.floorHeight + 0.003 &&
      outcome.height <= wheel.numberRing.outerHeight + 0.02,
  );
  return {
    valid,
    outcomes,
    distinctResults: new Set(outcomes.map((outcome) => outcome.result)).size,
  };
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

function yawQuat(yaw: number) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
function radialSurface(profile: number[][], segments: number) {
  const vertices: number[] = [],
    indices: number[] = [];
  const stride = profile.length;
  for (let i = 0; i < segments; i++) {
    const a = (i * TAU) / segments;
    const current = i * stride;
    const next = ((i + 1) % segments) * stride;
    for (const [radius, height] of profile)
      vertices.push(Math.sin(a) * radius, height, -Math.cos(a) * radius);
    for (let row = 0; row < stride - 1; row++) {
      const x = current + row,
        y = next + row;
      indices.push(x, y, x + 1, y, y + 1, x + 1);
    }
  }
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function localPoint(a: number, radius: number, offset: number, height: number) {
  return [
    Math.sin(a) * radius + Math.cos(a) * offset,
    height,
    -Math.cos(a) * radius + Math.sin(a) * offset,
  ];
}

function trackHeight(radius: number, geometryForWheel = geometry) {
  const track = geometryForWheel.track;
  const hi = track.findIndex(([r], i) => i > 0 && radius <= r);
  if (hi < 0) return track.at(-1)![1];
  const [[r0, h0], [r1, h1]] = track.slice(hi - 1, hi + 1);
  return h0 + ((h1 - h0) * (radius - r0)) / (r1 - r0);
}

function ballStop(a: number, geometryForWheel = geometry) {
  const { radius, radialHalf: l, widthHalf: w, height, topLift } = geometryForWheel.deflectors;
  const outline = [
    [0, -l],
    [0.74 * w, -0.23 * l],
    [w, 0],
    [0.74 * w, 0.26 * l],
    [0, l],
    [-0.74 * w, 0.26 * l],
    [-w, 0],
    [-0.74 * w, -0.23 * l],
  ];
  const outlineVertices = outline.flatMap(([offset, delta]) => {
    const r = radius + delta;
    return localPoint(a, r, offset, trackHeight(Math.hypot(r, offset), geometryForWheel) - 0.0005);
  });
  const vertices = Float32Array.from([
    ...outlineVertices,
    ...localPoint(a, radius, 0, height + topLift),
    ...localPoint(a, radius - 0.003, 0, height + 0.003),
  ]);
  const indices = outline.flatMap((_, i) => [i, (i + 1) % 8, i >= 1 && i <= 5 ? 8 : 9]);
  return { vertices, indices: Uint32Array.from([...indices, 1, 8, 9, 6, 9, 8]) };
}

function pocketSeparator(a: number, geometryForWheel = geometry) {
  const {
    innerRadius: r0,
    outerRadius: r1,
    fretHeight,
    floorHeight,
    fretWidth,
  } = geometryForWheel.pockets;
  const profile = [
    [r0, 0.009],
    [r0 + 0.002, 0.008],
    [r0 + 0.01, 0.0015],
    [(r0 + r1) / 2, 0],
    [r1 - 0.007, 0.002],
    [r1 - 0.001, 0.007],
    [r1, 0.007],
  ];
  const width = fretWidth / 2;
  const vertices = profile.flatMap(([radius, rise]) => [
    ...localPoint(a, radius, -width, floorHeight),
    ...localPoint(a, radius, width, floorHeight),
    ...localPoint(a, radius, width, fretHeight + rise),
    ...localPoint(a, radius, -width, fretHeight + rise),
  ]);
  const indices = [0, 2, 1, 0, 3, 2];
  for (let station = 0; station < profile.length - 1; station++) {
    for (let side = 0; side < 4; side++) {
      const x = station * 4 + side,
        y = station * 4 + ((side + 1) % 4);
      indices.push(x, y, y + 4, x, y + 4, x + 4);
    }
  }
  const end = (profile.length - 1) * 4;
  indices.push(end, end + 1, end + 2, end, end + 2, end + 3);
  return { vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices) };
}

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
