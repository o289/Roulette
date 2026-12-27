// 全員がBETしなかったラウンドは、回転と配当を飛ばして、SPLENDERの手番へ進む。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  commandMatch,
  createMatch,
  expireMatch,
} from "../../server/core/games/splender-roulette/state.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import {
  PHASE_ANNOUNCE_MS,
  type SplenderSeat,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";

const random = () => 0.42;
const seats: SplenderSeat[] = [
  { id: "red", name: "赤", connected: true },
  { id: "blue", name: "青", connected: true },
];
const open = () => createMatch("game", defaultSplenderSettings(), seats, 1000, random, splenderNpc);

test("SPLENDER: 全員がNO BETを確定すると、回転せずにSPLENDERの手番になる", () => {
  const match = open();
  assert(commandMatch(match, "red", { type: "confirmBet" }, 1100, random));
  assert.equal(match.phase, "betting");
  assert(commandMatch(match, "blue", { type: "confirmBet" }, 1200, random));
  assert.equal(match.phase, "choosing");
  assert.equal(match.pocket, null);
  assert.ok(match.active);
  assert.equal(match.deadline, 1200 + match.settings.actionSeconds * 1000 + PHASE_ANNOUNCE_MS);
});

test("SPLENDER: 時間切れで誰もBETしていなければ、回転せずにSPLENDERの手番になる", () => {
  const match = open();
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "choosing");
  assert.equal(match.pocket, null);
});

test("SPLENDER: 全員がBETしなかったラウンドの手番は、累計BETが多い人から始まる", () => {
  const match = open();
  match.players[1].totalBet = 500;
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.active, "blue");
});

test("SPLENDER: 1人でもBETしていれば、締め切って回転へ進む", () => {
  const match = open();
  assert(
    commandMatch(
      match,
      "red",
      { type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } },
      1100,
      random,
    ),
  );
  assert(commandMatch(match, "red", { type: "confirmBet" }, 1150, random));
  assert(commandMatch(match, "blue", { type: "confirmBet" }, 1200, random));
  assert.equal(match.phase, "locked");
  assert(expireMatch(match, match.deadline!, random, splenderNpc));
  assert.equal(match.phase, "spinning");
});
