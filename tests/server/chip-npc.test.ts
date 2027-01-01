// Issue #231: NPC と自動BETが自分で決める額は、5の倍数。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { SERVER_GAME_MODES } from "../../server/core/games/roulette/modes/registry.ts";
import { chooseLiarPlan } from "../../server/core/games/roulette/modes/bluff/npc-strategy.ts";
import type { NpcDecision } from "../../server/core/games/roulette/modes/deathmatch/npc-strategy.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import { createMatch as createSplender } from "../../server/core/games/splender-roulette/state.ts";
import { decideGrandSeven } from "../../server/core/games/grand-seven/npc.ts";
import { createMatch, startRound } from "../../server/core/games/grand-seven/match.ts";
import { DEFAULT_GRAND_SEVEN_SETTINGS } from "../../shared/games/grand-seven/settings.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { purseFromTotal } from "../../shared/games/common/chip-purse.ts";
import { BLUFF } from "../../shared/games/roulette/modes/bluff.ts";
import { DEATHMATCH } from "../../shared/games/roulette/modes/deathmatch.ts";
import { JEWEL_RACE } from "../../shared/games/roulette/modes/jewel-race.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { TARGET_RACE } from "../../shared/games/roulette/modes/target-race.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import type { NpcPersonality } from "../../shared/games/common/npc.ts";
import { seededRandom } from "./helpers/grand-seven.ts";

const PERSONALITIES: NpcPersonality[] = [
  "cautious",
  "balanced",
  "aggressive",
  "gambler",
  "strategic",
];
/** 割合で出すと5の倍数にならない資産。どれも5の倍数。 */
const ASSETS = [995, 4_985, 5_135];

const MODES = [
  ["DEATH MATCH", DEATHMATCH],
  ["SIMPLE", SIMPLE],
  ["JEWEL RACE", JEWEL_RACE],
  ["TARGET RACE", TARGET_RACE],
  ["BLUFF", BLUFF],
] as const;

function decisions(mode: (typeof MODES)[number][1]) {
  const settings = selectGameMode(undefined, mode);
  const started = SERVER_GAME_MODES[settings.mode].start(settings, ["red", "blue", "green"], 0);
  assert.equal(started.kind, "match");
  if (started.kind !== "match") return [];
  return ASSETS.flatMap((assets) =>
    PERSONALITIES.map((personality): NpcDecision => {
      const players = Object.fromEntries(
        Object.entries(started.match.players).map(([owner, player]) => [
          owner,
          { ...player!, assets },
        ]),
      );
      return {
        match: { ...started.match, players },
        bets: [],
        owner: "red",
        personality,
        variant: "european",
        now: 0,
      };
    }),
  );
}

for (const [name, mode] of MODES) {
  test(`NPC が決める賭け金は5の倍数になる(ROULETTE の ${name})`, () => {
    const settings = selectGameMode(undefined, mode);
    const random = seededRandom(11);
    for (const input of decisions(mode)) {
      for (let turn = 0; turn < 4; turn++) {
        const plan = SERVER_GAME_MODES[settings.mode].chooseNpcPlan(input, random, 42, () => true);
        assert.ok(plan, "賭け方が決まる");
        const amounts = plan.best.wagers.map(({ amount }) => amount);
        assert.deepEqual(
          amounts.filter((amount) => amount % 5 !== 0),
          [],
          `資産 ${input.match.players.red!.assets} ${input.personality}: ${amounts.join(", ")}`,
        );
      }
    }
  });
}

test("NPC が決める賭け金は5の倍数になる(ROULETTE の BLUFF のうそつき役)", () => {
  const random = seededRandom(5);
  for (const input of decisions(BLUFF)) {
    const plan = chooseLiarPlan(input, 1, [], random);
    assert.ok(plan);
    for (const { amount } of plan.best.wagers)
      assert.equal(amount % 5, 0, `${input.match.players.red!.assets}: ${amount}`);
  }
});

test("NPC が決める賭け金は5の倍数になる(SPLENDER)", () => {
  const random = seededRandom(3);
  let placed = 0;
  for (const personality of PERSONALITIES) {
    for (const coins of ASSETS) {
      const match = createSplender(
        "game",
        defaultSplenderSettings(),
        [
          { id: "red", name: "赤", connected: true },
          { id: "blue", name: "青", connected: true, npc: personality },
        ],
        1000,
        random,
        splenderNpc,
      );
      const player = match.players[1]!;
      player.balance.coin = purseFromTotal(coins);
      for (let turn = 0; turn < 20; turn++) {
        const choice = splenderNpc.bet(match, player, random);
        if (!choice) continue;
        placed++;
        assert.equal(choice.asset, "coin");
        assert.equal(choice.amount % 5, 0, `${personality} ${coins}: ${choice.amount}`);
      }
    }
  }
  assert.ok(placed > 0, "NPC が1回以上賭ける");
});

test("GRAND SEVEN の自動BETと NPC の追加BETは5の倍数になる", () => {
  const match = createMatch("game", DEFAULT_GRAND_SEVEN_SETTINGS, [
    { id: "red", name: "赤" },
    { id: "blue", name: "青" },
    { id: "green", name: "緑" },
  ]);
  const balances = [4_995, 5_135, 12_345];
  match.players.forEach((player, index) => (player.balance = balances[index]!));
  for (const { owner, amount } of startRound(match, seededRandom(1))) {
    assert.equal(amount % 5, 0, `${owner} の自動BET ${amount}`);
    assert.ok(amount >= 250);
  }
  match.players.forEach((player, index) => {
    assert.equal(player.balance + player.bet, balances[index], "合計は変わらない");
  });

  for (const personality of PERSONALITIES) {
    for (const balance of [4_995, 5_135, 12_345]) {
      const seat = (id: string, own: number) => ({
        id,
        npc: { number: 1, personality },
        balance: own,
        bet: 500,
        multiplier: 0,
        numbers: [],
        secondChance: null,
      });
      const view = {
        me: "red",
        round: 1,
        settings: DEFAULT_GRAND_SEVEN_SETTINGS,
        players: [seat("red", balance), seat("blue", balance)],
        dealer: { total: 10 },
        mine: { canBet: true, canCashOut: false },
      } as unknown as GrandSevenPublicState;
      const { addBet } = decideGrandSeven(view, []);
      assert.ok(addBet >= 250, `${personality} ${balance}`);
      assert.equal(addBet % 5, 0, `${personality} ${balance}: 追加BET ${addBet}`);
    }
  }
});

test("最低BET額に届かないNPCは、端数のある資産の全額を賭ける", () => {
  for (const [name, mode] of MODES.slice(1)) {
    const settings = selectGameMode(undefined, mode);
    const random = seededRandom(13);
    for (const input of decisions(mode)) {
      const red = input.match.players.red!;
      const match = {
        ...input.match,
        minimumBet: 250,
        players: { ...input.match.players, red: { ...red, assets: 102.5 } },
      };
      const plan = SERVER_GAME_MODES[settings.mode].chooseNpcPlan(
        { ...input, match },
        random,
        42,
        () => true,
      );
      assert.ok(plan, `${name} ${input.personality}: 賭け方が決まる`);
      const amounts = plan.best.wagers.map(({ amount }) => amount);
      assert.equal(
        amounts.reduce((sum, amount) => sum + amount, 0),
        102.5,
        `${name} ${input.personality}: ${amounts.join(", ")}`,
      );
      assert.ok(
        amounts.every((amount) => amount % 2.5 === 0),
        `${name} ${input.personality}: ${amounts.join(", ")}`,
      );
    }
  }
});

test("SPLENDER の NPC が賭ける宝石の個数は、5の倍数にしない", () => {
  const random = seededRandom(3);
  let placed = 0;
  for (const personality of PERSONALITIES) {
    const match = createSplender(
      "game",
      defaultSplenderSettings(),
      [
        { id: "red", name: "赤", connected: true },
        { id: "blue", name: "青", connected: true, npc: personality },
      ],
      1000,
      random,
      splenderNpc,
    );
    const player = match.players[1]!;
    Object.assign(player.balance, {
      coin: purseFromTotal(0),
      ruby: 4,
      sapphire: 4,
      emerald: 4,
      diamond: 4,
      onyx: 4,
      wild: 4,
    });
    for (let turn = 0; turn < 40; turn++) {
      const choice = splenderNpc.bet(match, player, random);
      if (!choice) continue;
      placed++;
      assert.notEqual(choice.asset, "coin");
      assert.ok(
        Number.isInteger(choice.amount) && choice.amount >= 1 && choice.amount <= 4,
        `${personality} ${choice.asset}: ${choice.amount}`,
      );
    }
  }
  assert.ok(placed > 0, "持っている4個以下の宝石を賭ける");
});
