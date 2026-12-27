import * as THREE from "three";
import { stackRayDistance } from "../../../../shared/games/common/board/board-chip-layout.ts";
import {
  CHIP_THICKNESS_M,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { ChipLayoutFactory } from "./chip-scene.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import { ChipSettlementMotion } from "./chip-settlement-motion.ts";
import { ROULETTE_SELECTED_CHIP_LAYOUT, type SelectedChipLayout } from "./selected-chip-layout.ts";
import { TABLE_SIZE } from "./table-model.ts";

const SLIDE_MS = 240;
const RAPID_CLICK_MS = 135;
const DRAG_LIFT = 0.024;

/** 選択チップの置き場の設定。卓ごとに、置き場の配置とフェルトの高さを差し替える。 */
export type SelectedChipSceneOptions<V> = { layout: SelectedChipLayout<V>; feltY: number };
export const ROULETTE_SELECTED_CHIPS: SelectedChipSceneOptions<ChipDenomination> = {
  layout: ROULETTE_SELECTED_CHIP_LAYOUT,
  feltY: TABLE_SIZE.feltY + 0.001,
};

export class SelectedChipScene<V = ChipDenomination> {
  readonly root = new THREE.Group();
  private readonly staticChips: THREE.Group;
  private readonly motion: ChipSettlementMotion;
  private owner?: ChipOwner;
  private values: readonly V[] = [];
  private stacks: readonly StackSpec[] = [];
  private lastAddition = -Infinity;
  private entrance?: { stack: StackSpec; y: number; start: number };
  private readonly feltY: number;
  private readonly dragY: number;
  private readonly dragPlane: THREE.Plane;
  private readonly dragStart = new THREE.Vector3();
  private readonly dragPoint = new THREE.Vector3();
  private dragging = false;

  constructor(
    private readonly factory: ChipLayoutFactory,
    private readonly options: SelectedChipSceneOptions<V>,
  ) {
    this.feltY = options.feltY;
    this.dragY = this.feltY + DRAG_LIFT;
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.dragY);
    this.staticChips = factory.createLayout([]);
    this.staticChips.position.y = this.feltY;
    this.motion = new ChipSettlementMotion(factory);
    this.root.add(this.staticChips, this.motion.root);
  }

  show(owner: ChipOwner, values: readonly V[], audio: AudioContext | null) {
    if (owner === this.owner && values === this.values) return;
    const previous = this.values;
    const added = owner === this.owner && values.length === previous.length + 1;
    const now = performance.now();
    const slide =
      added &&
      !this.dragging &&
      values.length <= this.options.layout.visibleLimit &&
      now - this.lastAddition >= RAPID_CLICK_MS &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.lastAddition = added ? now : -Infinity;
    this.owner = owner;
    this.values = values;
    this.finishEntrance();
    this.motion.useAudio(audio);
    this.stacks = this.options.layout.layout(owner, values);
    if (!slide) {
      this.factory.replaceLayout(this.staticChips, this.stacks);
      if (added) this.motion.playContact();
      return;
    }

    const destination = this.stacks.at(-1)!;
    const top = destination.chips.at(-1)!;
    const baseY = this.feltY + (destination.chips.length - 1) * CHIP_THICKNESS_M;
    this.entrance = {
      stack: { x: destination.x, z: this.options.layout.entryZ, chips: [top] },
      y: baseY,
      start: now,
    };
    this.factory.replaceLayout(this.staticChips, this.options.layout.layout(owner, previous));
    const entry = this.entrance;
    void this.motion
      .fly({
        chips: [top],
        from: { x: destination.x, y: this.feltY, z: this.options.layout.entryZ },
        to: { x: destination.x, y: baseY, z: destination.z },
        duration: SLIDE_MS,
        slide: true,
        lift: 0.003,
        clearance: this.feltY,
      })
      .then(() => {
        if (this.entrance !== entry) return;
        this.entrance = undefined;
        this.factory.replaceLayout(this.staticChips, this.stacks);
      });
  }

  pick(ray: THREE.Ray) {
    if (
      this.stacks.some(
        (stack) => stackRayDistance(ray.origin, ray.direction, stack, this.feltY) < Infinity,
      )
    )
      return true;
    if (!this.entrance) return false;
    const { stack, y, start } = this.entrance;
    const p = THREE.MathUtils.smoothstep((performance.now() - start) / SLIDE_MS, 0, 1);
    const z = THREE.MathUtils.lerp(stack.z, this.stacks.at(-1)!.z, p);
    const moved = { ...stack, z };
    return (
      stackRayDistance(
        ray.origin,
        ray.direction,
        moved,
        THREE.MathUtils.lerp(this.feltY, y, p) + Math.sin(Math.PI * p) * 0.003,
      ) < Infinity
    );
  }

  beginDrag(ray: THREE.Ray) {
    if (!this.pick(ray) || !ray.intersectPlane(this.dragPlane, this.dragStart)) return false;
    this.finishEntrance();
    this.dragging = true;
    this.root.position.y = DRAG_LIFT;
    return true;
  }

  move(ray: THREE.Ray) {
    if (!this.dragging || !ray.intersectPlane(this.dragPlane, this.dragPoint)) return;
    this.root.position.x = this.dragPoint.x - this.dragStart.x;
    this.root.position.z = this.dragPoint.z - this.dragStart.z;
  }

  endDrag() {
    this.dragging = false;
    this.root.position.set(0, 0, 0);
  }

  /** 滑って入る動きの途中か。 */
  get animating() {
    return this.motion.busy;
  }

  update(now: number) {
    this.motion.update(now);
  }

  dispose() {
    this.entrance = undefined;
    this.motion.dispose();
    this.factory.releaseLayout(this.staticChips);
    this.root.removeFromParent();
  }

  private finishEntrance() {
    if (!this.entrance) return;
    this.entrance = undefined;
    this.motion.cancel();
    this.factory.replaceLayout(this.staticChips, this.stacks);
  }
}
