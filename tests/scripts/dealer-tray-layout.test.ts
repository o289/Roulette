import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  CHIP_DIAMETER_M,
  CHIP_OWNERS,
  CHIP_DENOMINATIONS,
} from "../../shared/games/common/state/chip-model.ts";
import { DEALER_STOCK_LIMITS } from "../../shared/games/common/state/roulette-settlement.ts";
import {
  DEALER_CHANNEL_LENGTH_M,
  DEALER_CHANNEL_PITCH_M,
  DEALER_FRONT_Z,
  DEALER_TRAY,
  dealerChannelRoom,
  dealerChannelX,
  dealerStackBackZ,
} from "../../src/games/common/scene/dealer-tray-layout.ts";
import { TABLE_ANCHORS, TRAY_SLOT_INSET } from "../../src/games/common/scene/table-model.ts";

test("dealer tray has one channel per owner and denomination", () => {
  assert.equal(DEALER_TRAY.groups, Object.keys(CHIP_OWNERS).length);
  assert.equal(DEALER_TRAY.channelsPerGroup, CHIP_DENOMINATIONS.length);
});

test("each channel is as wide as a chip, not wider than a few millimetres", () => {
  assert.ok(DEALER_TRAY.channelWidth >= CHIP_DIAMETER_M);
  assert.ok(DEALER_TRAY.channelWidth - CHIP_DIAMETER_M <= 0.004);
  assert.ok(Math.abs(dealerChannelX(0, 1) - dealerChannelX(0, 0) - DEALER_CHANNEL_PITCH_M) < 1e-12);
});

test("channels stay inside the tray and are centred on each table divider cell", () => {
  const half = DEALER_TRAY.width / 2;
  for (let group = 0; group < DEALER_TRAY.groups; group++) {
    const first = dealerChannelX(group, 0);
    const last = dealerChannelX(group, DEALER_TRAY.channelsPerGroup - 1);
    assert.ok(first - DEALER_TRAY.channelWidth / 2 > DEALER_TRAY.centerX - half);
    assert.ok(last + DEALER_TRAY.channelWidth / 2 < DEALER_TRAY.centerX + half);
    const cell = (TABLE_ANCHORS.dealerTray.width - 2 * TRAY_SLOT_INSET) / DEALER_TRAY.groups;
    const centre =
      TABLE_ANCHORS.dealerTray.x -
      TABLE_ANCHORS.dealerTray.width / 2 +
      TRAY_SLOT_INSET +
      (group + 0.5) * cell;
    assert.ok(Math.abs((first + last) / 2 - centre) < 1e-9);
  }
});

test("the visible stock always fits in a channel and grows away from the front wall", () => {
  assert.ok(dealerChannelRoom(DEALER_STOCK_LIMITS.visibleMax) > 0);
  assert.ok(DEALER_CHANNEL_LENGTH_M > 0);
  assert.equal(dealerStackBackZ(0), DEALER_FRONT_Z);
  assert.ok(dealerStackBackZ(5) < dealerStackBackZ(4));
});
