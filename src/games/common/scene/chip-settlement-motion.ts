import * as THREE from "three";
import type { ChipRecord } from "../../../../shared/games/common/state/chip-model.ts";
import type { ChipLayoutFactory } from "./chip-scene.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";

export type CoinPoint = { x: number; y: number; z: number };
type Movement = {
  chips: readonly ChipRecord[];
  from: CoinPoint;
  to: CoinPoint;
  duration: number;
  lift: number;
  clearance: number;
  fromAngle?: number;
  toAngle?: number;
  tier?: 100 | 1000;
  slide?: boolean;
};

const ease = (v: number) => THREE.MathUtils.smoothstep(v, 0, 1);
const GOLD = 0xffc979;

export class ChipSettlementMotion {
  private readonly running = new Set<(now: number, canceled?: boolean) => void>();
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private lastCue = -Infinity;
  private context: AudioContext | null = null;
  private disposed = false;
  private glow: THREE.CanvasTexture | null = null;
  readonly root = new THREE.Group();

  private factory: ChipLayoutFactory;
  constructor(factory: ChipLayoutFactory) {
    this.factory = factory;
  }

  useAudio(context: AudioContext | null) {
    this.context = context;
  }

  /** 動いているチップがあるか。 */
  get busy() {
    return this.running.size > 0;
  }

  playContact() {
    this.cue("land");
  }

  update(now: number) {
    for (const update of this.running) update(now);
  }

  wait(ms: number) {
    return this.animate(ms, () => {});
  }

  async fly(move: Movement) {
    if (this.disposed || !move.chips.length) return;
    const group = this.factory.createStack(move.chips, 0, 0);
    const effect = move.tier ? this.makeEffect(move.tier) : null;
    const fromAngle = move.fromAngle ?? 0;
    const toAngle = move.toAngle ?? 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? Math.min(220, move.duration) : move.duration;
    const peak = Math.max(move.from.y, move.to.y, move.clearance) + move.lift;
    const path = (progress: number) => {
      if (move.slide && move.clearance <= 0.012) {
        const t = ease(progress);
        return {
          x: THREE.MathUtils.lerp(move.from.x, move.to.x, t),
          y: THREE.MathUtils.lerp(move.from.y, move.to.y, t) + Math.sin(Math.PI * t) * move.lift,
          z: THREE.MathUtils.lerp(move.from.z, move.to.z, t),
        };
      }
      const travel = ease(THREE.MathUtils.clamp((progress - 0.17) / 0.66, 0, 1));
      const y =
        progress < 0.17
          ? THREE.MathUtils.lerp(move.from.y, peak, ease(progress / 0.17))
          : progress > 0.83
            ? THREE.MathUtils.lerp(peak, move.to.y, ease((progress - 0.83) / 0.17))
            : peak + Math.sin(travel * Math.PI) * move.lift * 0.4;
      return {
        x: THREE.MathUtils.lerp(move.from.x, move.to.x, travel),
        y,
        z: THREE.MathUtils.lerp(move.from.z, move.to.z, travel),
      };
    };
    const apply = (p: number) => {
      const at = path(p);
      group.position.set(at.x, at.y, at.z);
      const rotationPhase = toAngle !== 0 ? ease((p - 0.5) / 0.32) : ease(p / 0.28);
      group.rotation.x = THREE.MathUtils.lerp(fromAngle, toAngle, rotationPhase);
      if (!effect) return;
      effect.halo.position.set(at.x, at.y + 0.022, at.z);
      effect.halo.material.opacity = move.tier === 1000 ? 0.57 : 0.33;
      if (effect.trail) {
        const positions = effect.trail.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          const trail = path(Math.max(0, p - 0.2 + (0.2 * i) / (positions.count - 1)));
          positions.setXYZ(i, trail.x, trail.y + 0.018, trail.z);
        }
        positions.needsUpdate = true;
      }
    };
    apply(0);
    this.root.add(group);
    if (effect) this.root.add(effect.halo, ...(effect.trail ? [effect.trail] : []));
    this.cue(move.slide ? "slide" : "move", move.tier);
    const completed = await this.animate(duration, apply);
    this.factory.releaseLayout(group);
    if (effect) {
      effect.halo.removeFromParent();
      effect.halo.material.dispose();
      effect.trail?.removeFromParent();
      effect.trail?.geometry.dispose();
      effect.trail?.material.dispose();
    }
    if (completed && !this.disposed) {
      this.cue("land", move.tier);
      if (move.tier === 1000 && !reduced) this.burst(move.to);
    }
  }

  async returnStacks(
    stacks: readonly StackSpec[],
    boardY: number,
    distance: number,
    clearance: number,
    duration: number,
  ) {
    if (this.disposed || !stacks.length) return;
    const group = this.factory.createLayout(stacks);
    this.root.add(group);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lift = Math.max(0, clearance - boardY) + 0.045;
    this.cue("move");
    try {
      await this.animate(reduce ? Math.min(duration, 220) : duration, (progress) => {
        const travel = ease(Math.max(0, (progress - 0.18) / 0.82));
        const rise = ease(Math.min(1, progress / 0.18));
        group.position.set(0, boardY + rise * lift * (1 - 0.4 * travel), distance * travel);
      });
    } finally {
      this.factory.releaseLayout(group);
    }
  }

  cancel() {
    for (const update of this.running) update(0, true);
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* 音声は再生を終えている場合がある。 */
      }
      source.disconnect();
    }
    this.sources.clear();
  }

  dispose() {
    this.disposed = true;
    this.cancel();
    this.glow?.dispose();
    this.root.removeFromParent();
  }

  private animate(duration: number, render: (progress: number) => void) {
    if (this.disposed) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const start = performance.now();
      const update = (now: number, canceled = false) => {
        if (!this.disposed && !canceled)
          render(THREE.MathUtils.clamp((now - start) / duration, 0, 1));
        if (this.disposed || canceled || now >= start + duration) {
          this.running.delete(update);
          resolve(!this.disposed && !canceled);
        }
      };
      this.running.add(update);
    });
  }

  private makeEffect(tier: 100 | 1000) {
    if (!this.glow) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const context = canvas.getContext("2d")!;
      const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "#ffdc7db0");
      gradient.addColorStop(0.4, "#ffca693a");
      gradient.addColorStop(1, "#ffca6900");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 64, 64);
      this.glow = new THREE.CanvasTexture(canvas);
      this.glow.colorSpace = THREE.SRGBColorSpace;
    }
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glow,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    halo.scale.setScalar(tier === 1000 ? 0.12 : 0.079);
    if (tier === 100) return { halo, trail: null };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(18 * 3), 3));
    const trail = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({
        color: GOLD,
        transparent: true,
        opacity: 0.74,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    trail.frustumCulled = false;
    return { halo, trail };
  }

  private burst(point: CoinPoint) {
    const geometry = new THREE.RingGeometry(0.87, 1, 32).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      color: GOLD,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(geometry, material);
    ring.position.set(point.x, point.y + 0.01, point.z);
    const specks = new THREE.BufferGeometry();
    const coords = new THREE.BufferAttribute(new Float32Array(7 * 3), 3);
    specks.setAttribute("position", coords);
    const pointMaterial = new THREE.PointsMaterial({
      color: GOLD,
      size: 0.006,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const particles = new THREE.Points(specks, pointMaterial);
    particles.frustumCulled = false;
    particles.position.copy(ring.position);
    this.root.add(ring, particles);
    void this.animate(390, (p) => {
      ring.scale.setScalar(0.016 + p * 0.075);
      material.opacity = (1 - p) * 0.72;
      pointMaterial.opacity = (1 - p) * 0.8;
      for (let i = 0; i < 7; i++) {
        const angle = (i * Math.PI * 2) / 7;
        const radius = 0.015 + 0.057 * p;
        coords.setXYZ(
          i,
          Math.cos(angle) * radius,
          Math.sin(p * Math.PI) * 0.024,
          Math.sin(angle) * radius,
        );
      }
      coords.needsUpdate = true;
    }).then(() => {
      this.root.remove(ring, particles);
      geometry.dispose();
      material.dispose();
      specks.dispose();
      pointMaterial.dispose();
    });
  }

  private cue(kind: "slide" | "move" | "land", tier?: 100 | 1000) {
    const context = this.context;
    if (!context || context.state !== "running" || context.currentTime - this.lastCue < 0.034)
      return;
    const now = context.currentTime;
    this.lastCue = now;
    try {
      const duration = kind === "slide" ? 0.13 : tier === 1000 ? 0.28 : 0.11;
      const buffer = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * duration),
        context.sampleRate,
      );
      const samples = buffer.getChannelData(0);
      const frequency = tier === 1000 ? 149 : tier === 100 ? 240 : kind === "land" ? 510 : 760;
      for (let i = 0; i < samples.length; i++) {
        const t = i / context.sampleRate;
        const envelope = Math.min(t / 0.003, 1) * Math.exp(-t / (duration / 6));
        const ring =
          Math.sin(2 * Math.PI * frequency * t) +
          0.25 * Math.sin(2 * Math.PI * frequency * 2.77 * t);
        samples[i] =
          envelope *
          (kind === "slide" ? (Math.random() * 2 - 1) * 0.045 : ring * (tier ? 0.14 : 0.08));
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      this.sources.add(source);
      source.onended = () => {
        source.disconnect();
        this.sources.delete(source);
      };
      source.start(now);
    } catch {
      /* 消音状態でもラウンドを続行できる。 */
    }
  }
}
