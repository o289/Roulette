import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createGrandSevenGameRoom } from "../../server/core/games/grand-seven/engine.ts";
import * as npc from "../../server/core/games/grand-seven/npc.ts";
import type { NpcPersonality } from "../../shared/games/common/npc.ts";
import type { GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import { seededRandom, startTable, type Table } from "./helpers/grand-seven.ts";

const PERSONALITIES: NpcPersonality[] = [
  "cautious",
  "balanced",
  "strategic",
  "aggressive",
  "gambler",
];

/**
 * NPC が最初の配布の FLIP THREE で引く札。3枚ずつで、中の three は次の3枚になる。
 * これで、NPC が何も選ばないうちに、決めた手札で NPC の番が始まる。
 */
const HANDS = {
  two: ["n02", "n03", "plus02"],
  threeLow: ["n02", "n03", "n04"],
  fourMid: ["n05", "n06", "three", "n07", "n08", "plus02"],
  fiveLow: ["n02", "n03", "three", "n04", "n05", "n06"],
  fiveHigh: ["n12", "n11", "three", "n10", "n09", "n08"],
  sixMid: ["n08", "n07", "three", "n06", "n05", "three", "n04", "n03", "plus02"],
} satisfies Record<string, GrandSevenFace[]>;

type Scene = {
  personality: NpcPersonality;
  chain: readonly GrandSevenFace[];
  next?: GrandSevenFace[];
  dealer?: GrandSevenFace[];
  rounds?: 5 | 10;
  /** 開始の時と、NPC が選ぶ直前に、状態を書き換える。 */
  setup?: (table: Table) => void;
  before?: (table: Table) => void;
};

/** 人1人(red)と NPC 1人(blue)の卓で、NPC の番の最初の選択まで進める。 */
function npcScene({ personality, chain, next = [], dealer, rounds = 10, setup, before }: Scene) {
  const table = startTable({ humans: 1, npcs: [personality], settings: { rounds } });
  setup?.(table);
  table.deal({ red: "n09", blue: "three" }, [...chain, ...next], dealer ?? ["n10", "n07"]);
  table.until((state) => state.phase === "turn");
  if (table.state().active === "red") {
    table.turn("red");
    table.ok("red", { type: "cashOut" });
  }
  before?.(table);
  for (let count = 0; ; count++) {
    const step = table.steps.find(
      ({ event }) =>
        (event.type === "cashOut" && event.owner === "blue") ||
        (event.type === "draw" && event.to === "blue" && event.source === "turn"),
    );
    if (step) {
      const action: string = step.event.type === "cashOut" ? "cashOut" : "draw";
      return { table, step, action, addBet: (step.event.addBet ?? 0) as number };
    }
    assert.ok(count < 100, "NPCが選ばない");
    table.run();
  }
}

const decision = (scene: Scene) => {
  const { action, addBet } = npcScene(scene);
  return `${action}:${addBet}`;
};

test("NPCは、公開された出現履歴と参加人数から残りの構成を計算し、重複する確率を出す", () => {
  const chance = (playerCount: number, held: GrandSevenFace[], seen: GrandSevenFace[]) =>
    (npc as any).duplicateChance({ playerCount, held, seen }) as number;
  const close = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
  close(chance(2, ["n12"], ["n12"]), 11 / 90);
  close(chance(4, ["n13"], ["n13"]), 12 / 106);
  close(chance(2, ["n12", "n03"], ["n12", "n12", "n03", "plus02"]), 12 / 87);
  close(chance(2, ["n00"], ["n00"]), 0);
});

test("山札の並びと他人の未確定BETを変えても、NPCの判断は変わらない", () => {
  for (const personality of PERSONALITIES) {
    for (const chain of [HANDS.threeLow, HANDS.fiveHigh, HANDS.sixMid]) {
      const plain = decision({ personality, chain, next: ["n12"], dealer: ["n10", "n00"] });
      const changed = decision({
        personality,
        chain,
        next: ["plus10"],
        dealer: ["n10", "n12"],
        before(table) {
          table.match().players.find((entry: any) => entry.id === "red").pendingBet = 1_000;
        },
      });
      assert.equal(changed, plain, `${personality} ${chain.join()}`);
    }
  }
});

test("同じ場面で、堅実型は確定し、ギャンブラー型は引く", () => {
  const chain = HANDS.fiveHigh;
  assert.equal(npcScene({ personality: "cautious", chain }).action, "cashOut");
  assert.equal(npcScene({ personality: "gambler", chain }).action, "draw");
});

test("攻撃型は数字6種類で追加BETし、堅実型はしない", () => {
  const chain = HANDS.sixMid;
  const aggressive = npcScene({ personality: "aggressive", chain });
  assert.equal(aggressive.action, "draw");
  assert.ok(aggressive.addBet >= 250);
  assert.equal(npcScene({ personality: "cautious", chain }).addBet, 0);
});

test("戦略型は、ディーラーの表のカード、残りラウンド、ほかの人の所持で判断を変える", () => {
  const chains = [HANDS.two, HANDS.threeLow, HANDS.fourMid, HANDS.fiveLow, HANDS.sixMid];
  const base = (chain: readonly GrandSevenFace[]): Scene => ({
    personality: "strategic",
    chain,
    dealer: ["n00", "n07"],
    rounds: 10,
  });
  const variants: Record<string, Partial<Scene>> = {
    ディーラーの表のカード: { dealer: ["n12", "n07"] },
    残りラウンド: {
      rounds: 5,
      setup: (table) => {
        table.match().round = 5;
      },
    },
    ほかの人の所持: {
      setup: (table) => {
        table.match().players.find((entry: any) => entry.id === "red").balance = 1_000_000;
      },
    },
  };
  for (const [label, change] of Object.entries(variants)) {
    assert.ok(
      chains.some((chain) => decision(base(chain)) !== decision({ ...base(chain), ...change })),
      `${label}で判断が変わる場面がない`,
    );
  }
});

test("NPCは条件を満たさない時に追加BETも確定もせず、無効な額を指定しない", () => {
  // FREEZE と SECOND CHANCE を持つ数字6種類では、追加BETしない。
  for (const special of ["freeze", "second"] as const) {
    const chain = [...HANDS.sixMid.slice(0, -1), special] as GrandSevenFace[];
    assert.equal(npcScene({ personality: "aggressive", chain }).addBet, 0, special);
  }
  for (let seed = 1; seed <= 5; seed++) {
    const table = startTable({
      humans: 1,
      npcs: PERSONALITIES,
      settings: { rounds: 10 },
      random: seededRandom(seed),
    });
    table.finish();
    table.steps.slice(1).forEach(({ event }, index) => {
      const previous = table.steps[index]!.state;
      if (event.type === "cashOut" && event.owner !== "red") {
        const entry = table.player(event.owner, previous);
        assert.equal(entry.status, "playing");
        assert.ok(entry.numbers.length >= 1);
        assert.equal(entry.bet, entry.autoBet);
      }
      if (event.type === "draw" && event.addBet !== undefined && event.addBet !== 0) {
        const entry = table.player(event.to, previous);
        assert.ok(Number.isInteger(event.addBet));
        assert.ok(event.addBet >= 250 && event.addBet <= entry.balance);
        assert.equal(entry.numbers.length, 6);
        assert.equal(entry.secondChance, null);
        assert.equal(entry.frozen, false);
      }
    });
  }
});

test("FLIP THREEの受付で、NPCは追加BETを決めて始める", () => {
  // 5種類(低い数字)から n07 を引いて6種類になり、次に three を引く。
  const made = npcScene({
    personality: "aggressive",
    chain: ["n00", "n01", "three", "n02", "n03", "n04"],
    next: ["n05", "three", "plus02", "plus04", "plus06"],
  });
  const { table } = made;
  const forced = () =>
    table.steps.filter(
      ({ seq, event }) =>
        seq > made.step.seq && event.type === "draw" && event.source === "flipThree",
    );
  const window = table.until((state) => state.phase === "flipThreeBet");
  assert.equal(window.active, "blue");
  const balance = table.player("blue", window).balance;
  table.until(() => forced().length > 0);
  assert.ok(forced()[0]!.startedAt < window.deadline!, "時間切れを待たずに始める");
  const addBet = forced()[0]!.event.addBet as number;
  assert.ok(addBet >= 250 && addBet <= balance);
  assert.equal(table.player("blue").balance, balance - addBet);
});

test("同じ性格のNPCを複数参加でき、ランダムは開始の時に決まって再戦でも変わらない", async () => {
  const seeds: any[] = [];
  const game = createGrandSevenGameRoom({
    start: (seed) => void seeds.push(seed),
    canReturn: () => true,
    reset() {},
  });
  await game.start({
    host: "red",
    members: [{ owner: "red", token: "red-token" }],
    npcs: {
      blue: { number: 1, preference: "gambler" },
      green: { number: 2, preference: "gambler" },
      black: { number: 3, preference: "random" },
    },
    settings: undefined,
    replay: false,
  });
  const chosen = seeds[0].npcs;
  assert.equal(chosen.blue.personality, "gambler");
  assert.equal(chosen.green.personality, "gambler");
  assert.ok(PERSONALITIES.includes(chosen.black.personality));

  const table = startTable({
    humans: 1,
    npcs: ["gambler", "gambler", chosen.black.personality],
    settings: { rounds: 5 },
  });
  const personalities = () =>
    table
      .state()
      .players.filter((entry) => entry.npc)
      .map((entry) => [entry.id, entry.npc!.personality]);
  const before = personalities();
  table.finish();
  table.ok("red", { type: "rematch" });
  assert.deepEqual(personalities(), before);
});
