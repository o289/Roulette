import {
  TABLE_SIZE,
  TABLE_ANCHORS,
  TRAY_SURFACE_Y,
  traySlotAnchors,
} from "../../src/games/common/scene/table-model.ts";
import {
  BOARD,
  BOARD_TEXTURE_SIZE,
  BOARD_BETS,
} from "../../shared/games/common/board/board-model.ts";
import {
  CHIP_OWNERS,
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  chipPose,
} from "../../shared/games/common/state/chip-model.ts";

const chosen = ["straight:17", "corner:4-5-7-8", "dozen:1-2-3-4-5-6-7-8-9-10-11-12"];
const bets = chosen.map((id) => {
  const bet = BOARD_BETS.find((item) => item.id === id);
  if (!bet) throw new Error(`Missing preview bet ${id}`);
  return { id: bet.id, type: bet.type, numbers: bet.numbers, anchor: bet.anchor, label: bet.label };
});
const stacks = bets.map((bet, betIndex) => {
  const count = betIndex === 0 ? 3 : betIndex === 1 ? 2 : 1;
  const owner = ["red", "blue", "gold"][betIndex];
  return {
    betId: bet.id,
    owner,
    anchor: bet.anchor,
    chips: Array.from({ length: count }, (_, index) => {
      const chip = { id: `preview-${betIndex}-${index}`, owner, location: `board-${bet.id}` };
      return { ...chip, pose: chipPose(chip, index) };
    }),
  };
});

process.stdout.write(
  JSON.stringify(
    {
      tableSize: TABLE_SIZE,
      tableAnchors: TABLE_ANCHORS,
      traySurfaceY: TRAY_SURFACE_Y,
      traySlots: { dealer: traySlotAnchors("dealer"), player: traySlotAnchors("player") },
      board: BOARD,
      boardTextureSize: BOARD_TEXTURE_SIZE,
      chipOwners: CHIP_OWNERS,
      chipDiameter: CHIP_DIAMETER_M,
      chipThickness: CHIP_THICKNESS_M,
      stacks,
    },
    null,
    2,
  ),
);
