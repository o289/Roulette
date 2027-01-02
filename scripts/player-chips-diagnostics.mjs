import assert from "node:assert/strict";
import {
  CHIP_DENOMINATIONS,
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
} from "../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  updatePlayerRound,
} from "../shared/games/common/state/player-chip-wallet.ts";
import {
  PLAYER_TRAY_VISIBLE_LIMIT,
  displayedStackSizes,
  playerTrayLanding,
  playerTrayStackPoint,
} from "../src/games/common/scene/player-tray-layout.ts";
import {
  TABLE_ANCHORS,
  TRAY_SLOT_INSET,
  TRAY_SURFACE_Y,
} from "../src/games/common/scene/table-model.ts";
import { planSettlement } from "../shared/games/common/state/roulette-settlement.ts";

let round = createPlayerRound();
const send = (action) => {
  round = updatePlayerRound(round, action);
};
const choose = (owner, value, count = 1) => {
  for (let index = 0; index < count; index++) send({ type: "select", owner, value });
};
const place = (owner, betId, batchId) =>
  send({ type: "place", owner, betId, batchId, values: round.wallets[owner].selected });
const opening = round.wallets.red.held;
choose("red", 5, 29);
assert.equal(round.wallets.red.selected.length, 25);
assert.equal(round.wallets.red.held[5], 25);
place("red", "missing", "invalid");
assert.equal(round.wallets.red.selected.length, 25);
assert.equal(round.wallets.red.held[5], 25);
place("red", "straight:15", "entire-stock");
assert.equal(round.wallets.red.held[5], 0);
choose("red", 5);
assert.equal(round.wallets.red.selected.length, 0);
assert.deepEqual(displayedStackSizes(round.wallets.red.held[5]), []);

choose("blue", 100);
place("blue", "straight:12", "blue-loss");
send({ type: "undo", owner: "red" });
assert.equal(round.bets.length, 1);
assert.equal(round.bets[0].owner, "blue");
assert.deepEqual(round.wallets.red.held, opening);
assert.equal(round.wallets.blue.held[100], 39);

choose("red", 10, 2);
choose("red", 100);
send({ type: "undo", owner: "red" });
assert.deepEqual(round.wallets.red.selected, [10, 10]);
assert.equal(round.wallets.red.held[100], 40);
send({ type: "clear", owner: "red" });
assert.deepEqual(round.wallets.red.held, opening);
choose("red", 100);
place("red", "straight:15", "red-win");
const betsAtClose = round.bets;
const result = planSettlement(betsAtClose, 15);
send({ type: "settle", bets: betsAtClose, winning: result.winning });
assert.equal(round.bets.length, 0);
assert.equal(round.wallets.red.held[1000], 18);
assert.equal(round.wallets.red.held[500], 16);
assert.equal(round.wallets.red.held[100], 40);
assert.equal(round.wallets.blue.held[100], 39);
const afterPayout = round;
send({ type: "settle", bets: betsAtClose, winning: result.winning });
assert.equal(round, afterPayout);

const tray = TABLE_ANCHORS.playerTray;
const bayWidth = (tray.width - 2 * TRAY_SLOT_INSET) / CHIP_DENOMINATIONS.length;
assert.deepEqual([5, 10, 15, 25, 40, 120].map(displayedStackSizes), [
  [5],
  [10],
  [10, 5],
  [10, 10, 5],
  [10, 10, 10, 10],
  [10, 10, 10, 10],
]);
for (const [index, value] of CHIP_DENOMINATIONS.entries()) {
  const left = tray.x - tray.width / 2 + TRAY_SLOT_INSET + index * bayWidth;
  const slots = displayedStackSizes(PLAYER_TRAY_VISIBLE_LIMIT).map((_, slot) =>
    playerTrayStackPoint(value, slot),
  );
  assert(slots[0].x - CHIP_DIAMETER_M / 2 > left);
  assert(slots.at(-1).x + CHIP_DIAMETER_M / 2 < left + bayWidth);
  assert(slots.every((slot, i) => !i || slot.x - slots[i - 1].x > CHIP_DIAMETER_M));
  assert.equal(playerTrayLanding(value, 39, 10).count, 1);
  assert.equal(playerTrayLanding(value, 40, 9).count, 9);
  assert.equal(playerTrayLanding(value, 75, 15).point.y, TRAY_SURFACE_Y + 10 * CHIP_THICKNESS_M);
}
console.log(
  "PASS owner and denomination ledgers, invalid drop, wagers above the visible cap, batch undo, selection, single payout, ordered stacks, bay clearance and overflow landing",
);
