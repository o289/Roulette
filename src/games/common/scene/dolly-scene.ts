import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { BOARD } from "../../../../shared/games/common/board/board-model.ts";
import { boardAnchorToLocal } from "../../../../shared/games/common/board/board-world.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "./table-model.ts";
import { disposeObjectTree } from "./table-assets.ts";
import type { CoinPoint } from "./chip-settlement-motion.ts";

const TIMING = { approach: 410, lower: 270, lift: 245, retreat: 370 };
const CLEARANCE = 0.14;
const REST_MARGIN = 0.045;
const payoutEdge = boardAnchorToLocal({
  x: BOARD.payout.x + BOARD.payout.width,
  y: BOARD.payout.y + BOARD.rowHeight * 1.5,
});
const REST_POSITION = {
  x: TABLE_ANCHORS.board.x + payoutEdge.x + REST_MARGIN,
  y: TABLE_SIZE.feltY,
  z: TABLE_ANCHORS.board.z + payoutEdge.z,
};

export class DollyScene {
  readonly root = new THREE.Group();
  private readonly ready: Promise<boolean>;
  private frame?: (now: number) => void;
  private finish?: (done: boolean) => void;
  private placement?: { destination: CoinPoint; upper: CoinPoint };
  private generation = 0;
  private disposed = false;
  private readonly home?: CoinPoint;

  /**
   * `home` を渡すと、そこを出発点と戻り先にして、使っていない間は隠す。
   * 渡さない場合は、盤の右の待機場所に置いたままにする。
   */
  constructor(home?: CoinPoint) {
    this.home = home;
    this.root.name = "Winning number dolly";
    this.reset();
    this.ready = new GLTFLoader()
      .loadAsync("/table/dolly.glb")
      .then(({ scene }) => {
        if (this.disposed) {
          disposeObjectTree(scene);
          return false;
        }
        scene.traverse((object) => {
          if (
            object instanceof THREE.Mesh &&
            object.material instanceof THREE.MeshPhysicalMaterial
          ) {
            object.material.thickness = 0.009;
            object.material.transmission = 0.96;
          }
        });
        this.root.add(scene);
        return true;
      })
      .catch((error: unknown) => {
        if (!this.disposed) console.error("Dolly model failed to load", error);
        return false;
      });
  }

  async place(
    destination: CoinPoint,
    boardPeak: number,
    onCoin: boolean,
    audio: AudioContext | null,
  ) {
    const generation = this.generation;
    if (!(await this.ready) || this.disposed || generation !== this.generation || this.placement)
      return;
    const y = Math.max(destination.y, boardPeak) + CLEARANCE;
    const upper = { ...destination, y };
    const rest = this.rest;
    const aboveRest = { ...rest, y };
    this.placement = { destination, upper };
    this.root.visible = true;
    if (!(await this.move(rest, aboveRest, TIMING.lift)) || generation !== this.generation) return;
    if (!(await this.move(aboveRest, upper, TIMING.approach)) || generation !== this.generation)
      return;
    if ((await this.move(upper, destination, TIMING.lower)) && generation === this.generation) {
      this.playContact(audio, onCoin);
    }
  }

  async remove(boardPeak: number) {
    const placement = this.placement;
    if (!placement) return;
    const { destination, upper } = placement;
    const generation = this.generation;
    const y = Math.max(upper.y, boardPeak + CLEARANCE);
    if (
      !(await this.move(destination, { ...upper, y }, TIMING.lift)) ||
      generation !== this.generation
    )
      return;
    const rest = this.rest;
    const aboveRest = { ...rest, y };
    if (
      !(await this.move({ ...upper, y }, aboveRest, TIMING.retreat)) ||
      generation !== this.generation
    )
      return;
    if ((await this.move(aboveRest, rest, TIMING.lower)) && generation === this.generation)
      this.reset();
  }

  update(now: number) {
    this.frame?.(now);
  }

  reset() {
    this.generation++;
    this.complete(false);
    this.placement = undefined;
    this.root.position.set(this.rest.x, this.rest.y, this.rest.z);
    this.root.visible = !this.home;
  }

  private get rest(): CoinPoint {
    return this.home ?? REST_POSITION;
  }

  dispose() {
    this.disposed = true;
    this.reset();
    this.root.removeFromParent();
    disposeObjectTree(this.root);
  }

  private complete(done: boolean) {
    const finish = this.finish;
    this.frame = undefined;
    this.finish = undefined;
    finish?.(done);
  }

  private move(from: CoinPoint, to: CoinPoint, duration: number) {
    const started = performance.now();
    const time = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? Math.min(duration, 120)
      : duration;
    return new Promise<boolean>((resolve) => {
      this.finish = resolve;
      this.frame = (now) => {
        const p = Math.max(0, Math.min(1, (now - started) / time));
        const eased = p * p * (3 - 2 * p);
        this.root.position.set(
          THREE.MathUtils.lerp(from.x, to.x, eased),
          THREE.MathUtils.lerp(from.y, to.y, eased),
          THREE.MathUtils.lerp(from.z, to.z, eased),
        );
        if (p === 1) this.complete(true);
      };
    });
  }

  private playContact(context: AudioContext | null, onCoin: boolean) {
    if (context?.state !== "running") return;
    try {
      const voice = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      const duration = onCoin ? 0.075 : 0.055;
      voice.type = onCoin ? "triangle" : "sine";
      voice.frequency.setValueAtTime(onCoin ? 1180 : 185, now);
      voice.frequency.exponentialRampToValueAtTime(onCoin ? 710 : 90, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(onCoin ? 0.075 : 0.035, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      voice.connect(gain).connect(context.destination);
      voice.onended = () => {
        voice.disconnect();
        gain.disconnect();
      };
      voice.start(now);
      voice.stop(now + duration);
    } catch {
      // 音声を使えないブラウザーでも再生進行を続ける。
    }
  }
}
