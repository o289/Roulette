import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  type SplenderPublicPlayer,
  type SplenderPublicState,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import {
  splenderHud,
  splenderPlayerCards,
  splenderUiDensity,
} from "../../src/games/splender-roulette/splender-ui-model.ts";

const player: SplenderPublicPlayer = {
  id: "red",
  name: "アーサー",
  balance: {
    coin: { 2.5: 0, 5: 0, 10: 0, 25: 0, 100: 0, 500: 0, 1000: 0 },
    ruby: 0,
    sapphire: 0,
    emerald: 0,
    diamond: 0,
    onyx: 0,
    wild: 0,
  },
  owned: [],
  reserved: [],
  discountStage: 2,
  points: 6,
  totalBet: 0,
  ready: true,
  connected: true,
};
const match: SplenderPublicState = {
  gameId: "demo",
  revision: 0,
  round: 7,
  phase: "betting",
  deadline: 12000,
  serverTime: 2000,
  pocket: null,
  host: "red",
  me: "red",
  settings: { ...defaultSplenderSettings(), betSeconds: 30 },
  players: [player, { ...player, id: "blue", name: "ルカ", ready: false }],
  market: [],
  nobles: [],
  active: null,
  bets: [],
  settlements: [],
  ranks: null,
  mine: { rescueStreak: 0, rescues: [{ round: 4, coins: 100 }], nobleChoices: [] },
};

test("BETの未確定人数・残り10秒・進捗を公開状態から表示する", () => {
  const hud = splenderHud(match);
  assert.equal(hud.round, "07");
  assert.equal(hud.detail, "あと1名が未確定");
  assert.deepEqual(hud.timer, { remaining: "0:10", total: "0:30", progress: 1 / 3, low: true });
  assert.equal(splenderHud(match, 13000).timer?.remaining, "0:00");
  assert.equal(splenderHud({ ...match, phase: "result" }).timer?.progress, null);
  assert.equal(splenderHud({ ...match, deadline: 12001 }).timer?.low, false);
});

test("配当中は、残り時間を表示しない", () => {
  assert.equal(splenderHud({ ...match, phase: "payout" }).timer, null);
});

test("人間の手番では時間、NPCの手番では性格と考え中を表示する", () => {
  const choosing: SplenderPublicState = { ...match, phase: "choosing", active: "red" };
  assert.equal(splenderHud(choosing).detail, "あなたの手番");
  assert.equal(splenderPlayerCards(choosing)[0]?.status, "操作中");
  const npc: SplenderPublicState = {
    ...choosing,
    active: "blue",
    players: [player, { ...player, id: "blue", name: "ルカ", npc: "strategic" }],
  };
  assert.equal(splenderHud(npc).detail, "ルカの手番");
  assert.equal(splenderHud(npc).timer, null);
  assert.equal(splenderPlayerCards(npc)[1]?.status, "考え中…");
  assert.equal(splenderPlayerCards(npc)[1]?.personality, "戦略型");
});

test("切断・割引・救済を表示し他人の残高をモデルに含めない", () => {
  const [own, guest] = splenderPlayerCards({
    ...match,
    players: [player, { ...player, id: "blue", connected: false }],
  });
  assert.equal(own?.rescues, 1);
  assert.equal(own?.discount, 2);
  assert.equal(guest?.status, "切断中");
  assert.equal(guest?.rescues, null);
  assert.equal(Object.hasOwn(guest!, "balance"), false);
  assert.equal(Object.hasOwn(guest!, "totalBet"), false);
});

test("ステージの高さ900pxで通常表示へ切り替える", () => {
  assert.equal(splenderUiDensity(899), "compact");
  assert.equal(splenderUiDensity(900), "regular");
});
