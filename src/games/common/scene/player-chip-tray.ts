import { Group, type Ray } from "three";
import { stackRayDistance } from "../../../../shared/games/common/board/board-chip-layout.ts";
import {
  CHIP_DENOMINATIONS,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import type { createChipVisualFactory } from "./chip-scene.ts";
import {
  EMPTY_CHIP_COUNTS,
  type ChipCounts,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import {
  displayedStackSizes,
  playerTrayLanding,
  playerTrayStackPoint,
  PLAYER_TRAY_VISIBLE_LIMIT,
} from "./player-tray-layout.ts";
import { TRAY_SURFACE_Y } from "./table-model.ts";

type TrayBay = { value: ChipDenomination; object: Group; stacks: StackSpec[]; visible: number };

export class PlayerChipTray {
  readonly root = new Group();
  private readonly bays: TrayBay[];
  private owner: ChipOwner | undefined;
  private held = EMPTY_CHIP_COUNTS;
  private pending = { ...EMPTY_CHIP_COUNTS };
  private landed = { ...EMPTY_CHIP_COUNTS };

  constructor(private factory: ReturnType<typeof createChipVisualFactory>) {
    this.bays = CHIP_DENOMINATIONS.map((value) => ({
      value,
      object: factory.createLayout([]),
      stacks: [],
      visible: 0,
    }));
    this.root.position.y = TRAY_SURFACE_Y;
    this.root.add(...this.bays.map((bay) => bay.object));
  }

  show(owner: ChipOwner, held: ChipCounts) {
    if (owner === this.owner && held === this.held) return;
    const switched = owner !== this.owner;
    this.owner = owner;
    this.held = held;
    this.resetReturns();
    for (const bay of this.bays) this.draw(bay, switched);
  }

  clearReturns() {
    this.resetReturns();
    for (const bay of this.bays) this.draw(bay);
  }

  belongsTo(owner: ChipOwner) {
    return this.owner === owner;
  }

  reserve(owner: ChipOwner, value: ChipDenomination, remaining: number) {
    if (owner !== this.owner) return null;
    const bay = this.bays[CHIP_DENOMINATIONS.indexOf(value)];
    const target = playerTrayLanding(value, this.held[value] + this.pending[value], remaining);
    this.pending[value] += target.count;
    return {
      ...target,
      arrive: () => {
        this.landed[value] += target.count;
        this.draw(bay);
      },
    };
  }

  pick(ray: Ray) {
    return this.bays.some(({ stacks }) =>
      stacks.some(
        (stack) => stackRayDistance(ray.origin, ray.direction, stack, TRAY_SURFACE_Y) < Infinity,
      ),
    )
      ? this.owner
      : undefined;
  }

  dispose() {
    for (const bay of this.bays) this.factory.releaseLayout(bay.object);
    this.root.removeFromParent();
  }

  private resetReturns() {
    this.pending = { ...EMPTY_CHIP_COUNTS };
    this.landed = { ...EMPTY_CHIP_COUNTS };
  }

  private draw(bay: TrayBay, force = false) {
    const { owner } = this;
    if (!owner) return;
    const { value } = bay;
    const visible = Math.min(this.held[value] + this.landed[value], PLAYER_TRAY_VISIBLE_LIMIT);
    if (visible === bay.visible && !force) return;
    bay.visible = visible;
    bay.stacks = displayedStackSizes(visible).map((count, slot) => ({
      ...playerTrayStackPoint(value, slot),
      chips: Array.from({ length: count }, (_, index) => ({
        id: `player:${owner}:${value}:${slot}:${index}`,
        owner,
        denomination: value,
        location: "player-tray",
      })),
    }));
    this.factory.replaceLayout(bay.object, bay.stacks);
  }
}
