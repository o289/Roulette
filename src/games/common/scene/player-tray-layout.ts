import {
  CHIP_DENOMINATIONS,
  CHIP_THICKNESS_M,
  type ChipDenomination,
} from "../../../../shared/games/common/state/chip-model.ts";
import { TABLE_ANCHORS, TRAY_SLOT_INSET, TRAY_SURFACE_Y } from "./table-model.ts";
import layout from "./player-tray-layout.json" with { type: "json" };

export const PLAYER_TRAY_STACK_LIMIT = layout.chipsPerStack;
export const PLAYER_TRAY_VISIBLE_LIMIT = PLAYER_TRAY_STACK_LIMIT * layout.stacksPerBay;
const tray = TABLE_ANCHORS.playerTray;
const bayWidth = (tray.width - 2 * TRAY_SLOT_INSET) / layout.bayCount;

export function playerTrayStackPoint(value: ChipDenomination, stack: number) {
  return {
    x:
      tray.x -
      tray.width / 2 +
      TRAY_SLOT_INSET +
      (CHIP_DENOMINATIONS.indexOf(value) + 0.5) * bayWidth +
      (stack - (layout.stacksPerBay - 1) / 2) * layout.stackSpacing,
    y: TRAY_SURFACE_Y,
    z: tray.z,
  };
}

export function displayedStackSizes(held: number) {
  const visible = Math.min(held, PLAYER_TRAY_VISIBLE_LIMIT);
  return Array.from({ length: Math.ceil(visible / PLAYER_TRAY_STACK_LIMIT) }, (_, stack) =>
    Math.min(PLAYER_TRAY_STACK_LIMIT, visible - stack * PLAYER_TRAY_STACK_LIMIT),
  );
}

export function playerTrayLanding(value: ChipDenomination, alreadyHeld: number, remaining: number) {
  const visible = alreadyHeld < PLAYER_TRAY_VISIBLE_LIMIT;
  const stack = Math.floor(
    Math.min(alreadyHeld, PLAYER_TRAY_VISIBLE_LIMIT - 1) / PLAYER_TRAY_STACK_LIMIT,
  );
  const height = visible ? alreadyHeld % PLAYER_TRAY_STACK_LIMIT : PLAYER_TRAY_STACK_LIMIT;
  const point = playerTrayStackPoint(value, stack);
  return {
    point: { ...point, y: point.y + height * CHIP_THICKNESS_M },
    count: visible ? Math.min(remaining, PLAYER_TRAY_STACK_LIMIT - height) : remaining,
  };
}
