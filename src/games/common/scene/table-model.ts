import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import wheelGeometry from "../../../../shared/games/common/wheel/wheel-geometry.json" with { type: "json" };
import layout from "./table-layout.json" with { type: "json" };

export const TABLE_SIZE = Object.freeze(layout.size);
// ウィールの半径は、物理と3Dモデルが使う寸法の値を読む(ここでは持たない)。
export const TABLE_ANCHORS = Object.freeze({
  ...layout.anchors,
  wheel: { ...layout.anchors.wheel, radius: wheelGeometry.outerRadius },
});
export const TRAY_SURFACE_Y = layout.traySurfaceY;
export const TRAY_SLOT_INSET = layout.traySlotInset;

export type TrayKind = "dealer" | "player";
export function traySlotAnchors(kind: TrayKind) {
  const tray = kind === "dealer" ? TABLE_ANCHORS.dealerTray : TABLE_ANCHORS.playerTray;
  const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
  return owners.map((owner, index) => ({
    owner,
    index,
    x:
      tray.x -
      tray.width / 2 +
      TRAY_SLOT_INSET +
      (index + 0.5) * ((tray.width - TRAY_SLOT_INSET * 2) / owners.length),
    z: tray.z,
  }));
}
